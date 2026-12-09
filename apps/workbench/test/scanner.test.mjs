import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { initial, runCommand } from "../model.mjs";
import { execute, promptFor } from "../engines.mjs";
import {
  importExternalSessions,
  resolveLocalAgent,
  scanExternalSessions,
  scanLocalAgents,
} from "../scanner.mjs";

const day = 86_400_000;
const at = (time, daysAgo) => new Date(time - day * daysAgo).toISOString();
const secret = "sk-proj-fake-key-for-test-67890";
const bearer = "testing-bearer-0123456789";
const opaque = "opaque-fixture-value";
const cwd =
  process.platform === "win32" ? "C:\\Projects\\Acme" : "/projects/Acme";

async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), "daily-discovery-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function write(path, bytes, options) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes, options);
}

function jsonl(rows) {
  return (
    rows
      .map((row) => (typeof row === "string" ? row : JSON.stringify(row)))
      .join("\n") + "\n"
  );
}

async function claudeFixture(bin) {
  await write(
    join(bin, "claude"),
    "#!/bin/sh\n" +
      "if [ \"$1\" = --version ]; then echo '2.1.3 (Claude Code)'; exit; fi\n" +
      "{ while IFS= read -r line; do printf '%s\\n' \"$line\"; done; " +
      "[ -z \"$line\" ] || printf '%s' \"$line\"; } > \"$DAILY_TEST_CAPTURE\"\n" +
      'printf \'%s\\n\' \'{"type":"result","subtype":"success","is_error":false,"result":"续聊交付完成"}\'\n',
    { mode: 0o700 },
  );
}

async function histories(root, now = Date.now()) {
  const claudeRoot = join(root, "claude-projects");
  const codexRoot = join(root, "codex-sessions");
  const claude = join(claudeRoot, "project-acme", "claude-1.jsonl");
  const codex = join(codexRoot, "2026", "12", "09", "rollout-fixture.jsonl");
  const claudeMessage = (sessionId, type, content, daysAgo, extra) => ({
    sessionId,
    cwd,
    timestamp: at(now, daysAgo),
    type,
    message: { role: type, content },
    ...extra,
  });
  const claudeBytes = jsonl([
    claudeMessage(
      "claude-1",
      "user",
      [{ type: "text", text: "整理客户资料。API key: " + secret }],
      32,
    ),
    "{malformed",
    claudeMessage(
      "claude-1",
      "assistant",
      [
        {
          type: "tool_use",
          name: "Bash",
          input: { command: "tool-only-private-data" },
        },
      ],
      2,
    ),
    claudeMessage(
      "claude-1",
      "assistant",
      "完成初稿。 Authorization: Bearer " + bearer,
      1,
    ),
    claudeMessage("claude-1", "user", "仍在讨论", 1),
    claudeMessage("claude-1", "assistant", "hidden-sidechain", 0, {
      isSidechain: true,
    }),
    claudeMessage("claude-1", "user", "hidden-meta", 0, { isMeta: true }),
    {
      type: "custom-title",
      customTitle: '客户复盘 "password": "' + opaque + '"',
    },
  ]);
  const codexBytes = jsonl([
    {
      type: "session_meta",
      timestamp: at(now, 2),
      payload: {
        id: "codex-1",
        cwd,
        cli_version: "1.0.0",
        secret: "metadata-only-password",
      },
    },
    {
      type: "response_item",
      timestamp: at(now, 2),
      payload: {
        type: "message",
        role: "developer",
        content: [
          { type: "input_text", text: "hidden-developer-instructions" },
        ],
      },
    },
    {
      type: "event_msg",
      timestamp: at(now, 2),
      payload: { type: "user_message", message: "检查里程碑" },
    },
    {
      type: "response_item",
      timestamp: at(now, 2),
      payload: {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text: "检查里程碑" }],
      },
    },
    {
      type: "response_item",
      timestamp: at(now, 2),
      payload: {
        type: "message",
        role: "assistant",
        content: [
          {
            type: "output_text",
            text: "找到交付记录。\n-----BEGIN PRIVATE KEY-----\nprivate-key-body\n-----END PRIVATE KEY-----",
          },
        ],
      },
    },
    "{incomplete",
  ]);
  await write(claude, claudeBytes);
  await write(codex, codexBytes);
  await write(
    join(claudeRoot, "project-acme", "old.jsonl"),
    jsonl([claudeMessage("claude-old", "user", "已过期", 31)]),
  );
  await write(
    join(claudeRoot, "project-acme", "large.jsonl"),
    Buffer.alloc(18_000, 42),
  );
  await write(join(codexRoot, "only-broken.jsonl"), "null\n{}\n{broken");
  await write(
    join(codexRoot, "injected.jsonl"),
    jsonl([
      {
        type: "session_meta",
        payload: { id: "codex-bad", cwd: "/token=" + opaque },
      },
      {
        type: "event_msg",
        timestamp: at(now, 1),
        payload: { type: "user_message", message: "不应导入带密钥的路径" },
      },
    ]),
  );
  return { claudeRoot, codexRoot, claude, codex, claudeBytes, codexBytes, now };
}

function noSecret(value) {
  const text = JSON.stringify(value);
  for (const rejected of [
    secret,
    bearer,
    opaque,
    "metadata-only-password",
    "private-key-body",
    "tool-only-private-data",
    "hidden-sidechain",
    "hidden-meta",
    "hidden-developer-instructions",
  ])
    assert.ok(
      !text.includes(rejected),
      "secret, tool payload or internal instruction leaked",
    );
}

test(
  "finds PATH, versioned nvm and npm-global engines without reading credential files",
  { skip: process.platform === "win32" },
  async (t) => {
    const home = await temporary(t);
    const pathBin = join(home, "path-bin");
    const nvmBin = join(home, ".nvm", "versions", "node", "v22.23.2", "bin");
    const olderBin = join(home, ".nvm", "versions", "node", "v9.10.0", "bin");
    const prefix = join(home, "npm-prefix");
    const claude = join(pathBin, "claude");
    const codex = join(nvmBin, "codex");
    const kimi = join(home, ".local", "bin", "kimi");
    const rea = join(prefix, "bin", "rea-agents");
    for (const [file, output] of [
      [claude, "2.1.3 (Claude Code)"],
      [codex, "codex-cli 1.2.3"],
      [join(olderBin, "codex"), "0.1.0"],
      [rea, "rea 6.2.1"],
    ]) {
      await write(
        file,
        "#!/bin/sh\n[ -z \"$OPENAI_API_KEY\" ] || exit 8\nprintf '%s\\n' '" +
          output +
          "'\n",
        { mode: 0o700 },
      );
    }
    await write(kimi, "#!/bin/sh\nexec /bin/sleep 10\n", { mode: 0o700 });
    await write(
      join(home, ".codex", "auth.json"),
      JSON.stringify({ OPENAI_API_KEY: secret }),
    );
    await write(
      join(home, ".claude", "settings.json"),
      JSON.stringify({ secret: opaque }),
    );
    const options = {
      home,
      env: {
        PATH: pathBin + ":relative-untrusted",
        NPM_CONFIG_PREFIX: prefix,
        OPENAI_API_KEY: secret,
      },
      timeoutMs: 1500,
    };
    const before = performance.now();
    const agents = await scanLocalAgents(options);
    assert.ok(
      performance.now() - before < 4000,
      "version timeout was not enforced",
    );
    assert.deepEqual(
      agents.map(({ binaryPath, version, authDetected }) => [
        binaryPath,
        version,
        authDetected,
      ]),
      [
        [claude, "2.1.3", true],
        [codex, "1.2.3", true],
        [kimi, null, false],
        [rea, "6.2.1", false],
      ],
    );
    assert.equal(resolveLocalAgent("codex", options).binaryPath, codex);
    assert.ok(
      resolveLocalAgent("codex", options).searchPath.startsWith(nvmBin + ":"),
    );
    assert.equal(resolveLocalAgent("constructor", options), null);
    noSecret(agents);
  },
);

test("groups recent Claude and Codex history by cwd and tolerates unsafe, oversized or broken inputs", async (t) => {
  const fixture = await histories(await temporary(t));
  if (process.platform !== "win32")
    await symlink(fixture.claudeRoot, join(fixture.claudeRoot, "cycle"));
  // Recorded activity wins even when the file's mtime is outside the window.
  await utimes(
    fixture.claude,
    new Date(at(fixture.now, 60)),
    new Date(at(fixture.now, 60)),
  );
  const projects = await scanExternalSessions({
    ...fixture,
    maxFileBytes: 4096,
  });
  assert.equal(projects.length, 1);
  const [project] = projects;
  assert.equal(project.name, "Acme");
  assert.equal(project.cwd, cwd);
  assert.deepEqual(
    project.sessions.map((s) => [
      s.engine,
      s.externalSessionId,
      s.turns,
      s.lastActiveAt,
    ]),
    [
      ["claude", "claude-1", 2, at(fixture.now, 1)],
      ["codex", "codex-1", 1, at(fixture.now, 2)],
    ],
  );
  assert.match(project.sessions[0].summary, /整理客户资料.*已脱敏/);
  assert.match(project.sessions[0].title, /^客户复盘.*已脱敏/);
  assert.equal(project.sessions[1].preview.length, 2);
  noSecret(projects);
  assert.equal(
    (await scanExternalSessions({ ...fixture, days: 1 }))[0].sessions.length,
    1,
  );
  assert.equal(
    (await scanExternalSessions({ ...fixture, days: 40 }))[0].sessions.length,
    3,
  );
});

test("imports selected sessions once, leaves originals byte-identical and creates a real follow-up target", async (t) => {
  const root = await temporary(t);
  const fixture = await histories(root);
  const projects = await scanExternalSessions(fixture);
  const db = initial();
  const [space] = db.spaces;
  space.assistants = space.assistants.filter((a) => a.engine !== "claude");
  const selection = projects[0].sessions.map((s) => s.id);
  const options = { space: space.id, projects };
  const first = importExternalSessions(
    db,
    [...selection, selection[0]],
    options,
  );
  assert.equal(first.imported, 2);
  const again = importExternalSessions(db, [...selection, "missing"], options);
  assert.deepEqual(again, {
    imported: 0,
    skipped: 2,
    unavailable: 1,
    sessionIds: [],
  });
  assert.equal(space.tasks.length, 2);
  const task = space.tasks.find((s) => s.id === first.sessionIds[0]);
  assert.equal(task.status, "ready");
  assert.equal(task.repository, null);
  assert.ok(
    space.assistants.some(
      (a) => a.engine === "claude" && a.id === task.assistant,
    ),
  );
  assert.deepEqual(task.externalSession, projects[0].sessions[0]);
  noSecret(db);
  runCommand(db, "session.enqueue", {
    space: space.id,
    id: task.id,
    text: "继续梳理验收条件",
  });
  assert.equal(task.status, "queued");
  const prompt = promptFor(task, "");
  assert.match(prompt, /整理客户资料/);
  assert.match(prompt, /继续梳理验收条件/);
  assert.ok(!prompt.includes(fixture.claude));
  noSecret(prompt);
  if (process.platform !== "win32") {
    const bin = join(root, "npm-global", "bin");
    const capture = join(root, "continuation.txt");
    await claudeFixture(bin);
    const options = {
      npm_config_prefix: dirname(bin),
      DAILY_TEST_CAPTURE: capture,
    };
    const previous = Object.fromEntries(
      Object.keys(options).map((key) => [key, process.env[key]]),
    );
    const path = process.env.PATH;
    try {
      Object.assign(process.env, options, { PATH: "/usr/bin:/bin" });
      assert.equal(resolveLocalAgent("claude")?.binaryPath, join(bin, "claude"));
      assert.equal(
        await execute(task, "", root, AbortSignal.timeout(5000)),
        "续聊交付完成",
      );
      assert.equal(await readFile(capture, "utf8"), prompt);
    } finally {
      process.env.PATH = path;
      for (const [key, value] of Object.entries(previous))
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
  }
  const item = runCommand(db, "item.create", {
    space: space.id,
    channel: task.channel,
    title: "验收复盘",
    body: "核对交付条件",
  });
  runCommand(db, "item.link", { space: space.id, id: item, task: task.id });
  assert.equal(space.items.find((entry) => entry.id === item).task, task.id);
  assert.deepEqual(
    await readFile(fixture.claude),
    Buffer.from(fixture.claudeBytes),
  );
  assert.deepEqual(
    await readFile(fixture.codex),
    Buffer.from(fixture.codexBytes),
  );
});

const launcher = fileURLToPath(new URL("./host-fixture.mjs", import.meta.url));
async function host(t, data, env, licensed) {
  const child = spawn(
    process.execPath,
    licensed
      ? [launcher, "--regression-license"]
      : [fileURLToPath(new URL("../host.mjs", import.meta.url))],
    {
      env: {
        ...process.env,
        ...env,
        DAILY_WORKBENCH_DATA: data,
        DAILY_WORKBENCH_PORT: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const exit = once(child, "close");
  t.after(async () => {
    child.kill();
    await exit;
  });
  let output = "";
  child.stderr.on("data", (chunk) => {
    output += chunk;
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Host startup timeout: " + output)),
      6000,
    );
    child.stdout.setEncoding("utf8");
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      const url = stdout.match(/Daily (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (url) {
        clearTimeout(timer);
        resolve(url);
      }
    });
    exit.then(([code]) => {
      clearTimeout(timer);
      reject(new Error("Host exited " + code + ": " + output));
    }, reject);
  });
}

test("local discovery HTTP validates selection, preserves the license gate and persists summary-based continuation", async (t) => {
  const root = await temporary(t);
  const fixture = await histories(root);
  const engines = join(root, "cli");
  const data = join(root, "daily");
  const captured = join(root, "prompt.txt");
  let env = {
    DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT: fixture.claudeRoot,
    DAILY_WORKBENCH_CODEX_SESSIONS_ROOT: fixture.codexRoot,
    CODEX_HOME: join(root, "no-credentials"),
  };
  if (process.platform !== "win32") {
    await claudeFixture(engines);
    env = {
      ...env,
      PATH: engines + ":/usr/bin:/bin",
      DAILY_TEST_CAPTURE: captured,
    };
  }
  const locked = await host(t, join(root, "locked"), env, false);
  const url = await host(t, data, env, true);
  async function req(base, path, body) {
    const response = await fetch(
      base + path,
      body === undefined
        ? undefined
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
    );
    return { status: response.status, body: await response.json() };
  }
  const agents = await req(url, "/api/discovery/agents");
  assert.equal(agents.status, 200);
  assert.equal(agents.body.agents.length, 4);
  if (process.platform !== "win32")
    assert.equal(
      agents.body.agents.find((a) => a.id === "claude").version,
      "2.1.3",
    );
  noSecret(agents.body);
  const sessions = await req(url, "/api/discovery/sessions?days=30");
  assert.equal(sessions.status, 200);
  assert.equal(sessions.body.projects[0].sessions.length, 2);
  noSecret(sessions.body);
  assert.equal(
    (await req(url, "/api/discovery/sessions?days=NaN")).status,
    400,
  );

  const getSpace = async (base) =>
    (await req(base, "/api/state")).body.spaces[0];
  const space = await getSpace(url);
  const lockedSpace = await getSpace(locked);
  const key = sessions.body.projects[0].sessions[0].id;
  const selection = { space: space.id, selection: [key] };
  const invalid = await req(url, "/api/discovery/import", {
    ...selection,
    selection: [{ sourceFile: fixture.claude }],
  });
  assert.equal(invalid.status, 400);
  const [a, b] = await Promise.all([
    req(url, "/api/discovery/import", selection),
    req(url, "/api/discovery/import", selection),
  ]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(a.body.imported + b.body.imported, 1);
  assert.equal(a.body.skipped + b.body.skipped, 1);
  const { id, externalSession, status } = (await getSpace(url)).tasks[0];
  assert.equal(status, "ready");
  assert.equal(externalSession.sourceFile, fixture.claude);
  assert.equal(externalSession.cwd, cwd);

  const lockedImport = await req(locked, "/api/discovery/import", {
    ...selection,
    space: lockedSpace.id,
  });
  assert.equal(lockedImport.status, 200);
  function followUp(base, space, id) {
    return req(base, "/api/command", {
      op: "session.enqueue",
      params: { space, id, text: "继续梳理验收条件" },
      requestId: randomUUID(),
    });
  }
  const blocked = await followUp(
    locked,
    lockedSpace.id,
    lockedImport.body.sessionIds[0],
  );
  assert.equal(blocked.status, 402);
  assert.equal((await getSpace(locked)).tasks[0].status, "ready");
  if (process.platform !== "win32") {
    assert.equal((await followUp(url, space.id, id)).status, 200);
    let finished;
    for (let i = 0; i < 60; i++) {
      const current = await getSpace(url);
      finished = current.tasks[0];
      if (["review", "failed"].includes(finished.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(finished.status, "review", JSON.stringify(finished.events));
    const prompt = await readFile(captured, "utf8");
    assert.match(prompt, /整理客户资料/);
    assert.match(prompt, /继续梳理验收条件/);
    assert.ok(!prompt.includes(fixture.claude));
    noSecret(prompt);
  }

  const persisted = JSON.parse(
    await readFile(join(data, "workspace.json"), "utf8"),
  );
  assert.equal(persisted.spaces[0].tasks.length, 1);
  assert.equal(
    persisted.spaces[0].tasks[0].externalSession.externalSessionId,
    "claude-1",
  );
  noSecret(persisted);
  assert.deepEqual(
    await readFile(fixture.claude),
    Buffer.from(fixture.claudeBytes),
  );
  assert.deepEqual(
    await readFile(fixture.codex),
    Buffer.from(fixture.codexBytes),
  );
});
