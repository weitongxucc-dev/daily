import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, readdirSync, statSync } from "node:fs";
import { lstat, open, opendir } from "node:fs/promises";
import { homedir } from "node:os";
import { stripVTControlCharacters } from "node:util";
import {
  basename,
  dirname,
  isAbsolute,
  delimiter,
  join,
  resolve,
  win32,
} from "node:path";
import { check, find, log, makeTask, runCommand } from "./model.mjs";
import defaults from "./local-defaults.cjs";

const engines = {
  claude: { names: ["claude"], npm: ["@anthropic-ai/claude-code", "cli.js"] },
  codex: { names: ["codex"], npm: ["@openai/codex", "bin/codex.js"] },
  kimi: { names: ["kimi"], npm: ["@moonshot-ai/kimi-code", "dist/main.mjs"] },
  rea: { names: ["rea", "rea-agents"], npm: ["rea-agents", "scripts/rea.mjs"] },
};

function platformOptions({
  env = process.env,
  home = homedir(),
  platform = process.platform,
} = {}) {
  const windows = platform === "win32";
  const path = windows
    ? win32
    : { basename, dirname, isAbsolute, delimiter, join, resolve };
  return { env, home, windows, path };
}

function nvmBins(root) {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && /^v\d+\.\d+\.\d+$/.test(entry.name),
      )
      .map((entry) => entry.name)
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
  } catch {
    return [];
  }
}

function executableFolders({ env, home, windows, path }) {
  const pathValue = env.PATH ?? env.Path;
  const folders = (pathValue || "")
    .split(path.delimiter)
    .map((entry) => entry.trim().replace(/^"|"$/g, ""));
  const under = (base, ...parts) => base && path.join(base, ...parts);
  const prefix = env.npm_config_prefix || env.NPM_CONFIG_PREFIX || env.PREFIX;
  if (windows) {
    const nvm = env.NVM_HOME || under(env.APPDATA, "nvm");
    folders.push(
      under(prefix),
      under(env.APPDATA, "npm"),
      under(env.LOCALAPPDATA, "npm"),
      under(env.LOCALAPPDATA, "Programs", "nodejs"),
      under(env.ProgramFiles, "nodejs"),
      under(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"),
      under(env.LOCALAPPDATA, "Microsoft", "WindowsApps"),
      under(env.LOCALAPPDATA, "Volta", "bin"),
      under(env.VOLTA_HOME, "bin"),
      env.NVM_SYMLINK,
      ...nvmBins(nvm).map((version) => path.join(nvm, version)),
      under(env.SCOOP || path.join(home, "scoop"), "shims"),
      under(env.ProgramData, "chocolatey", "bin"),
      path.join(home, ".local", "bin"),
    );
  } else {
    const nvm = path.join(
      env.NVM_DIR || path.join(home, ".nvm"),
      "versions",
      "node",
    );
    folders.push(
      under(prefix, "bin"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
      path.join(home, ".local", "bin"),
      path.join(home, "bin"),
      path.join(home, ".npm-global", "bin"),
      path.join(home, ".volta", "bin"),
      under(env.VOLTA_HOME, "bin"),
      under(env.PNPM_HOME),
      env.NVM_BIN,
      ...nvmBins(nvm).map((version) => path.join(nvm, version, "bin")),
      "/usr/bin",
      "/bin",
    );
  }
  return [
    ...new Set(folders.filter((folder) => folder && path.isAbsolute(folder))),
  ];
}

function isFile(file, executable = false) {
  try {
    if (!statSync(file).isFile()) return false;
    if (executable) accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findEngine(id, config, folders) {
  const { env, windows, path } = config;
  const { names, npm } = engines[id];
  function target(binaryPath, folder, script = false) {
    return {
      binaryPath,
      command: script ? process.execPath : binaryPath,
      args: script ? [binaryPath] : [],
      searchPath: [...new Set([folder, ...folders])].join(path.delimiter),
    };
  }
  const explicit = id === "kimi" && defaults.readEnv("KIMI_BIN", env);
  if (explicit) {
    const script = /\.m?js$/i.test(explicit);
    if (
      !path.isAbsolute(explicit) ||
      (windows && !script && !/\.exe$/i.test(explicit))
    )
      return null;
    return isFile(explicit, !script && !windows)
      ? target(explicit, path.dirname(explicit), script)
      : null;
  }
  for (const folder of folders) {
    for (const name of names) {
      const binary = path.join(folder, windows ? name + ".exe" : name);
      if (isFile(binary, !windows)) return target(binary, folder);
    }
    if (windows) {
      // Use the installed npm entry point directly, with no cmd.exe or shell interpolation.
      const modules =
        path.basename(folder) === ".bin"
          ? path.dirname(folder)
          : path.join(folder, "node_modules");
      const installed = path.join(modules, ...npm);
      if (id === "claude") {
        const native = path.join(modules, npm[0], "bin", "claude.exe");
        if (isFile(native)) return target(native, folder);
      }
      if (isFile(installed)) return target(installed, folder, true);
    }
  }
  if (windows && id === "kimi" && env.LOCALAPPDATA) {
    const managed = path.join(
      env.LOCALAPPDATA,
      "MiraDesk",
      "engines",
      "kimi-2.9.1",
    );
    const installed = path.join(managed, "node_modules", ...npm);
    if (isFile(installed)) return target(installed, managed, true);
  }
  return null;
}

export function resolveLocalAgent(id, options) {
  if (!Object.hasOwn(engines, id)) return null;
  const config = platformOptions(options);
  return findEngine(id, config, executableFolders(config));
}

function authHintFor(id, { env, home, path }) {
  const claude = env.CLAUDE_CONFIG_DIR || path.join(home, ".claude");
  const codex = env.CODEX_HOME || path.join(home, ".codex");
  const kimi = env.KIMI_SHARE_DIR || path.join(home, ".kimi");
  const kimiCode = env.KIMI_CODE_HOME || path.join(home, ".kimi-code");
  const rea = env.REA_HOME || path.join(home, ".rea");
  const markers = {
    claude: [
      [path.join(claude, ".credentials.json"), "Claude 凭据文件"],
      [path.join(claude, "settings.json"), "Claude 配置文件"],
      [path.join(home, ".claude.json"), "Claude 用户配置"],
    ],
    codex: [
      [path.join(codex, "auth.json"), "Codex 凭据文件"],
      [path.join(codex, "config.toml"), "Codex 配置文件"],
    ],
    kimi: [
      [path.join(kimi, "credentials", "kimi-code.json"), "Kimi 凭据文件"],
      [path.join(kimiCode, "config.toml"), "Kimi Code 配置文件"],
      [path.join(kimi, "config.toml"), "Kimi 配置文件"],
      [path.join(kimi, "config.json"), "Kimi 配置文件"],
    ],
    rea: [[path.join(rea, "config.json"), "REA 配置文件"]],
  };
  return (
    markers[id].find(([file]) => isFile(file))?.[1] ?? "未发现本地配置标记"
  );
}

function probeVersion(target, timeout, { env, home }) {
  // A version check needs launch paths and OS settings only.
  const keys = [
    "SystemRoot",
    "WINDIR",
    "ComSpec",
    "PATHEXT",
    "APPDATA",
    "LOCALAPPDATA",
    "USERPROFILE",
    "TMP",
    "TEMP",
    "TMPDIR",
    "ELECTRON_RUN_AS_NODE",
  ];
  const probeEnv = Object.fromEntries(
    keys.filter((key) => env[key]).map((key) => [key, env[key]]),
  );
  Object.assign(probeEnv, {
    PATH: target.searchPath,
    HOME: home,
    CI: "1",
    NO_COLOR: "1",
    KIMI_CLI_NO_AUTO_UPDATE: "1",
    DISABLE_AUTOUPDATER: "1",
  });
  return new Promise((resolve) => {
    execFile(
      target.command,
      [...target.args, "--version"],
      {
        cwd: home,
        env: probeEnv,
        windowsHide: true,
        timeout,
        killSignal: "SIGKILL",
        maxBuffer: 4096,
      },
      (error, stdout, stderr) => {
        const version =
          /^(?:(?:claude(?: code)?|codex(?:-cli)?|kimi(?: code|, version)?|rea(?:-agents)?(?: cli)?)\s+)?v?(\d{1,5}\.\d{1,5}\.\d{1,5}(?:-(?:alpha|beta|rc|dev|nightly|preview)(?:[.-]?\d{1,6})?)?)(?:\s+\((?:Claude Code|Kimi Code)\))?$/im;
        resolve(
          error
            ? null
            : ([stdout, stderr]
                .map((output) => output.trim().match(version)?.[1])
                .find(Boolean) ?? null),
        );
      },
    );
  });
}

export async function scanLocalAgents(options = {}) {
  const config = platformOptions(options);
  const folders = executableFolders(config);
  const timeout =
    options.timeoutMs > 0 ? Math.min(options.timeoutMs, 5000) : 1500;
  return Promise.all(
    Object.keys(engines).map(async (id) => {
      const target = findEngine(id, config, folders);
      const authHint = authHintFor(id, config);
      const source = target?.binaryPath;
      return {
        id,
        installed: Boolean(target),
        binaryPath: source ? redact(source) : null,
        version: target ? await probeVersion(target, timeout, config) : null,
        authDetected: authHint !== "未发现本地配置标记",
        authHint,
      };
    }),
  );
}

const redacted = "[已脱敏]";
function redact(text) {
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i.test(text)) return redacted;
  return text
    .replace(
      /\b(?:sk-(?:[\w-]{8,})|sk_(?:live|test)_[\w-]{8,}|gh[pousr]_[\w]{8,}|github_pat_[\w]{8,}|xox[a-z]-[\w-]{8,}|(?:hf|gsk)_[\w]{8,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{30,}|eyJ[\w-]+\.[\w-]+\.[\w-]+|npm_[\w]{8,})\b/g,
      redacted,
    )
    .replace(/\b(https?:\/\/)[^\s/@]+@/gi, "$1" + redacted + "@")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 " + redacted)
    .replace(
      /(--(?:api-key|token|secret|password)\s+)(?:"[^"\n]*"|'[^'\n]*'|[^\s]+)/gi,
      "$1" + redacted,
    )
    .replace(
      /\b((?:[\w.-]*[_-])?(?:api[-_ ]?key|(?:access|refresh|auth|session|id)[-_ ]?token|token|secret(?:[-_ ]?key)?|client[-_ ]?secret|private[-_ ]?key|password|passwd|authorization|credentials?))(["'`]?(?:\s*[:=]\s*|\s+is\s+))(?:"(?:\\.|[^"\\\n])*(?:"|$)|'(?:\\.|[^'\\\n])*(?:'|$)|`[^`\n]*(?:`|$)|[^\s,;\]\[{}<>"'`]+)/gi,
      "$1$2" + redacted,
    );
}

function clean(text, limit) {
  return redact(
    stripVTControlCharacters(text.slice(0, 16_000)).replace(
      /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g,
      "",
    ),
  )
    .trim()
    .slice(0, limit);
}

function messageText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter(
      (block) =>
        ["text", "input_text", "output_text"].includes(block?.type) &&
        typeof block.text === "string",
    )
    .map((block) => block.text)
    .join("\n");
}

function parseSession(raw, engine, sourceFile, since) {
  let externalSessionId,
    cwd,
    title = "",
    latest = 0;
  const streams = {
    messages: { turns: 0, tail: [] },
    events: { turns: 0, tail: [] },
  };
  for (const line of raw.split("\n")) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (!record || typeof record !== "object") continue;
    const payload = record.payload;
    if (
      engine === "codex" &&
      record.type === "session_meta" &&
      !externalSessionId
    ) {
      externalSessionId = payload?.id;
      cwd = payload?.cwd;
      if (typeof payload?.title === "string") title = clean(payload.title, 120);
    }
    if (engine === "claude") {
      const named =
        record.customTitle ?? (record.type === "summary" ? record.summary : "");
      if (typeof named === "string" && named) title = clean(named, 120);
      if (
        !externalSessionId &&
        record.sessionId &&
        record.cwd &&
        !record.isSidechain
      ) {
        externalSessionId = record.sessionId;
        cwd = record.cwd;
      }
      if (
        record.isSidechain ||
        record.isMeta ||
        (record.sessionId && record.sessionId !== externalSessionId)
      )
        continue;
    }
    let role,
      content,
      stream = streams.messages;
    if (engine === "claude" && ["user", "assistant"].includes(record.type)) {
      role = record.type;
      content = record.message?.content;
    } else if (
      engine === "codex" &&
      record.type === "response_item" &&
      payload?.type === "message"
    ) {
      role = payload.role;
      content = payload.content;
    } else if (
      engine === "codex" &&
      record.type === "event_msg" &&
      ["user_message", "agent_message"].includes(payload?.type)
    ) {
      stream = streams.events;
      role = payload.type === "user_message" ? "user" : "assistant";
      content = payload.message;
    }
    if (!["user", "assistant"].includes(role)) continue;
    const body = messageText(content);
    if (
      !body.trim() ||
      /^\s*(?:<(?:local-command|command-name|system-reminder|user-prompt-submit-hook|environment_context)|# AGENTS\.md instructions|<INSTRUCTIONS>)/i.test(
        body,
      )
    )
      continue;
    const text = clean(body, 800);
    if (!text) continue;
    const timestamp = record.timestamp ?? payload?.timestamp;
    const at = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
    if (Number.isFinite(at)) latest = Math.max(latest, at);
    if (role === "user") {
      stream.turns++;
      stream.first ||= text;
    }
    if (stream.tail.length === 8) stream.tail.shift();
    stream.tail.push({ role, text });
  }
  // Codex encodes the same turn as both an event and a response item.
  const stream =
    streams.messages.turns >= streams.events.turns
      ? streams.messages
      : streams.events;
  const first = stream.first;
  if (
    !stream.turns ||
    !latest ||
    latest < since ||
    typeof externalSessionId !== "string" ||
    !/^[\w-]{1,128}$/.test(externalSessionId) ||
    redact(externalSessionId) !== externalSessionId ||
    typeof cwd !== "string" ||
    cwd.length > 4096 ||
    !(isAbsolute(cwd) || win32.isAbsolute(cwd)) ||
    /[\x00-\x1f\x7f]/.test(cwd + sourceFile) ||
    redact(cwd) !== cwd ||
    redact(sourceFile) !== sourceFile
  )
    return null;
  return {
    id: createHash("sha256")
      .update(engine + ":" + externalSessionId)
      .digest("hex"),
    externalSessionId,
    engine,
    cwd,
    sourceFile,
    title: title || first.replace(/\s+/g, " ").slice(0, 120),
    summary: first,
    preview: stream.tail,
    turns: stream.turns,
    lastActiveAt: new Date(latest).toISOString(),
  };
}

async function* sessionFiles(root, budget, depth = 0) {
  if (depth > 12 || budget.entries <= 0) return;
  try {
    if (!(await lstat(root)).isDirectory()) return;
    for await (const entry of await opendir(root)) {
      if (budget.entries-- <= 0) break;
      const file = join(root, entry.name);
      if (entry.isDirectory() && !entry.name.startsWith("."))
        yield* sessionFiles(file, budget, depth + 1);
      else if (entry.isFile() && entry.name.endsWith(".jsonl")) yield file;
    }
  } catch {
    // A missing root or an unreadable directory does not prevent other scans.
  }
}

async function boundedRead(file, max, budget) {
  let handle;
  try {
    const before = await lstat(file);
    if (
      !before.isFile() ||
      !before.size ||
      before.size > max ||
      before.size > budget.bytes
    )
      return null;
    handle = await open(
      file,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0),
    );
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      stat.ino !== before.ino ||
      stat.dev !== before.dev ||
      stat.size !== before.size
    )
      return null;
    budget.bytes -= stat.size;
    const buffer = Buffer.alloc(stat.size);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.toString("utf8", 0, bytesRead);
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

export async function scanExternalSessions(options = {}) {
  const {
    home = homedir(),
    env = process.env,
    days = 30,
    now = Date.now(),
    maxFileBytes = 8 * 1024 * 1024,
  } = options;
  const roots = {
    claude:
      options.claudeRoot ??
      env.DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT ??
      join(env.CLAUDE_CONFIG_DIR || join(home, ".claude"), "projects"),
    codex:
      options.codexRoot ??
      env.DAILY_WORKBENCH_CODEX_SESSIONS_ROOT ??
      join(env.CODEX_HOME || join(home, ".codex"), "sessions"),
  };
  const since = Number(now) - days * 86_400_000;
  const sessions = new Map();
  for (const [engine, root] of Object.entries(roots)) {
    const budget = { entries: 20_000, bytes: 128 * 1024 * 1024 };
    const files = [];
    for await (const file of sessionFiles(resolve(root), budget)) {
      const info = await lstat(file).catch(() => null);
      if (info?.isFile() && info.size > 0 && info.size <= maxFileBytes)
        files.push({ file, mtime: info.mtimeMs });
    }
    // Prioritize recently-written files within the work budget. Conversation timestamps decide inclusion.
    files.sort((a, b) => b.mtime - a.mtime);
    for (const { file } of files) {
      if (budget.bytes <= 0) break;
      const raw = await boundedRead(file, maxFileBytes, budget);
      if (!raw) continue;
      const session = parseSession(raw, engine, file, since);
      if (
        session &&
        (!sessions.has(session.id) ||
          session.lastActiveAt > sessions.get(session.id).lastActiveAt)
      )
        sessions.set(session.id, session);
    }
  }
  const projects = new Map();
  for (const session of [...sessions.values()]
    .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))
    .slice(0, 500)) {
    if (!projects.has(session.cwd))
      projects.set(session.cwd, {
        cwd: session.cwd,
        name: basename(win32.basename(session.cwd)) || session.cwd,
        sessions: [],
      });
    projects.get(session.cwd).sessions.push(session);
  }
  return [...projects.values()];
}

// Only pass sessions obtained from the scanner. HTTP request bodies supply selection IDs.
export function importExternalSessions(state, selection, { space, projects }) {
  const destination = find(state.spaces, space);
  const discovered = new Map(
    projects.flatMap((project) =>
      project.sessions.map((session) => [session.id, session]),
    ),
  );
  const known = new Set(
    state.spaces.flatMap((s) =>
      s.tasks.map((t) => t.externalSession?.id).filter(Boolean),
    ),
  );
  const result = { imported: 0, skipped: 0, unavailable: 0, sessionIds: [] };
  for (const key of new Set(selection)) {
    if (known.has(key)) {
      result.skipped++;
      continue;
    }
    const session = discovered.get(key);
    if (!session) {
      result.unavailable++;
      continue;
    }
    const room = destination.channels.find(
      (entry) => !entry.assistantId && !entry.privateOwner,
    );
    check(room, "请选择有工作频道的空间");
    const role = "接续已导入的对话。";
    const assistant =
      destination.assistants.find((entry) => entry.engine === session.engine) ??
      find(
        destination.assistants,
        runCommand(state, "assistant.save", {
          space,
          engine: session.engine,
          role,
          name: session.engine === "claude" ? "Claude Code" : "Codex",
        }),
      );
    const task = makeTask(destination, room, assistant, session.summary);
    Object.assign(task, {
      role,
      memory: "",
      tools: [],
      skills: [],
      model: "",
      effort: "",
    });
    task.title = session.title;
    task.externalSession = structuredClone(session);
    task.repository = null;
    task.status = "ready";
    task.events = [];
    task.created = session.lastActiveAt;
    log(task, "已导入本机对话");
    known.add(key);
    result.imported++;
    result.sessionIds.push(task.id);
  }
  return result;
}
