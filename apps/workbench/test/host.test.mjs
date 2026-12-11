import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { initial, runCommand } from "../model.mjs";
import { interviewBody, sampleBody, baseline, corrected, rationale, reviewQuestions } from "./response-time-case.mjs";
import { readDelivery } from "../deliveries.mjs";
import { checkout, checkpoint, importRepository } from "../worktrees.mjs";
const root = new URL("../", import.meta.url);
const hostFile = new URL("./host-fixture.mjs", import.meta.url);
import { fileURLToPath } from "node:url";

async function start(data) {
  const child = spawn(process.execPath, [fileURLToPath(hostFile), "--regression-license"], {
    cwd: root,
    env: {
      ...process.env,
      DAILY_WORKBENCH_DATA: data,
      DAILY_WORKBENCH_PORT: "0",
      MIRADESK_DATA: join(data, "legacy"),
      MIRADESK_PORT: "invalid",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let err = "";
  child.stderr.on("data", (b) => (err += b));
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("host startup timeout " + err));
    }, 12000);
    child.once("exit", () => {
      clearTimeout(timer);
      reject(new Error(err));
    });
    child.stdout.on("data", (b) => {
      const m = String(b).match(/http:\/\/127.0.0.1:\d+/);
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    });
  });
  return {
    base,
    stop: async () => {
      if (child.exitCode !== null || child.signalCode) return;
      const done = once(child, "exit");
      child.kill();
      await done;
    },
  };
}
test("二进制附件按内容去重，支持范围读取、原文件下载和宿主重启", async () => {
  const dir = mkdtempSync(join(tmpdir(), "miradesk-media-"));
  let host = await start(dir);
  try {
    const health = await fetch(host.base + "/api/health");
    assert.equal(health.status, 200);
    assert.equal((await health.json()).app, "daily-workbench");
    const page = await fetch(host.base + "/");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>Daily<\/title>/);
    const state = await (await fetch(host.base + "/api/state")).json();
    const query = new URLSearchParams({
      space: state.spaces[0].id,
      name: "像素.png",
    });
    const png = Buffer.from("89504e470d0a1a0a00000000", "hex");
    const upload = () =>
      fetch(host.base + "/api/upload?" + query, {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: png,
      });
    const first = await upload();
    assert.equal(first.status, 201);
    const { id } = await first.json();
    assert.equal((await upload()).status, 201);
    assert.equal(readdirSync(join(dir, "blobs")).length, 1);
    await host.stop();
    host = await start(dir);
    const part = await fetch(host.base + "/media/" + id, {
      headers: { range: "bytes=1-3" },
    });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), "bytes 1-3/12");
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), png.subarray(1, 4));
    assert.equal(
      (
        await fetch(host.base + "/media/" + id, {
          headers: { range: "bytes=99-" },
        })
      ).status,
      416,
    );
    const full = await fetch(host.base + "/media/" + id + "?download");
    assert.equal(full.headers.get("content-type"), "image/png");
    assert.match(full.headers.get("content-disposition"), /^attachment/);
    assert.deepEqual(Buffer.from(await full.arrayBuffer()), png);
  } finally {
    await host.stop();
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 200,
    });
  }
});
test("派单、回传、返工、归档、定时、版本派生、重启与请求去重", async () => {
  const data = mkdtempSync(join(tmpdir(), "miradesk-test-"));
  let host = await start(data);
  const state = async () => (await fetch(host.base + "/api/state")).json();
  const raw = (op, params, requestId = randomUUID()) =>
    fetch(host.base + "/api/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op, params, requestId }),
    });
  const cmd = async (op, p) => {
    const r = await raw(op, p);
    const j = await r.json();
    assert.ok(r.ok, j.error);
    return j.id;
  };
  try {
    const s = (await state()).spaces[0],
      space = s.id,
      channel = s.channels[0].id,
      assistant = s.assistants.find((a) => a.engine === "local").id;
    const params = { space, channel, text: "请整理两份资料" },
      key = randomUUID();
    const responses = await Promise.all([
      raw("message.send", params, key),
      raw("message.send", params, key),
    ]);
    const [a, b] = await Promise.all(responses.map((r) => r.json()));
    assert.equal(a.id, b.id);
    assert.equal(
      (await raw("message.send", { ...params, text: "其他内容" }, key)).status,
      400,
    );
    const doc = await cmd("doc.save", {
      space,
      title: "材料",
      body: "成本有两项，测试与交付。",
    });
    const tid = await cmd("task.create", {
      space,
      channel,
      assistant,
      origin: a.id,
      docs: [doc],
    });
    async function waitFor(id, status, versions = 0) {
      for (let i = 0; i < 120; i++) {
        const s = (await state()).spaces[0],
          t = s.tasks.find((t) => t.id === id);
        if (t?.status === "failed") assert.fail(t.events.at(-1).body);
        if (t?.status === status && t.versions.length >= versions)
          return { s, t };
        await sleep(100);
      }
      assert.fail("task wait timed out");
    }
    let result = await waitFor(tid, "review", 1);
    const first = result.t.versions[0],
      draft = result.s.docs.find((d) => d.id === first);
    assert.match(draft.body, /测试与交付/);
    assert.match(draft.commit, /^[0-9a-f]{40,64}$/);
    assert.ok(
      result.s.channels[0].messages.some(
        (m) => m.reply === a.id && m.artifact === first,
      ),
    );
    await cmd("task.revise", { space, id: tid, text: "补充验收时间" });
    result = await waitFor(tid, "review", 2);
    const latest = result.t.versions[1];
    await cmd("doc.finalize", { space, id: latest, revision: 2, expectedFinal: null });
    const output = await fetch(host.base + "/files/" + latest);
    assert.match(await output.text(), /补充验收时间/);
    const zip = await fetch(host.base + "/bundles/" + latest);
    assert.equal(zip.status, 200);
    assert.equal(Buffer.from(await zip.arrayBuffer()).readUInt16LE(), 0x4b50);
    const pub = await cmd("publish.create", { space, id: latest });
    assert.equal((await fetch(host.base + "/p/" + pub)).status, 200);
    await cmd("publish.revoke", { space, id: pub });
    assert.equal((await fetch(host.base + "/p/" + pub)).status, 404);
    const fork = await cmd("task.fork", {
      space,
      id: tid,
      version: first,
      text: "新分支整理",
    });
    const forked = await waitFor(fork, "review", 1);
    assert.equal(forked.t.baseCommit, draft.commit);
    await cmd("task.accept", { space, id: tid });
    await cmd("task.archive", { space, id: tid });
    await cmd("task.restore", {
      space,
      id: tid,
      version: first,
      expectedVersion: latest,
    });
    result = await waitFor(tid, "review", 3);
    assert.equal(
      result.s.docs.find((d) => d.id === result.t.versions.at(-1)).body,
      draft.body,
    );
    assert.equal(
      (await raw("task.accept", { space, id: tid, expectedVersion: latest }))
        .status,
      400,
    );
    await cmd("task.accept", { space, id: tid });
    await cmd("task.archive", { space, id: tid });
    await cmd("schedule.create", {
      space,
      channel,
      assistant,
      prompt: "定期简报",
      minutes: 0,
      at: new Date(Date.now() + 250).toISOString(),
    });
    for (
      let i = 0;
      i < 55 && !(await state()).spaces[0].schedules[0].lastTask;
      i++
    )
      await sleep(100);
    const job = (await state()).spaces[0].schedules[0];
    assert.ok(job.lastTask);
    assert.equal(job.active, false);
    await waitFor(job.lastTask, "review");
    const other = await cmd("space.create", { name: "另一个空间" });
    assert.equal(
      (await raw("task.accept", { space: other, id: tid })).status,
      400,
    );
    const listed = JSON.parse(
      execFileSync(process.execPath, ["cli.mjs", "tasks", space], {
        cwd: root,
        env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(host.base).port },
        encoding: "utf8",
      }),
    );
    assert.ok(listed.find((t) => t.id === tid && t.status === "archived"));
    const ctrl = new AbortController();
    const events = await fetch(host.base + "/api/events", {
      signal: ctrl.signal,
    });
    assert.match(
      new TextDecoder().decode((await events.body.getReader().read()).value),
      /data: \d+/,
    );
    ctrl.abort();
    assert.equal(
      (
        await fetch(host.base + "/api/state", {
          headers: { Origin: "https://unrelated.invalid" },
        })
      ).status,
      403,
    );
    const bad = await fetch(host.base + "/api/command", {
      method: "POST",
      body: "hi",
    });
    assert.equal(bad.status, 400);
    await host.stop();
    host = await start(data);
    assert.ok(
      (await state()).spaces[0].tasks.some(
        (t) => t.id === tid && t.status === "archived",
      ),
    );
    const reopened = (await state()).spaces[0];
    assert.deepEqual(reopened.docs.filter((d) => d.libraryFinal).map((d) => [d.id, d.libraryFinal.revision]), [[latest, 2]]);
    assert.equal(reopened.tasks.find((t) => t.id === tid).versions.length, 3);
    assert.ok(
      JSON.parse(readFileSync(join(data, "workspace.json"))).revision > 5,
    );
  } finally {
    await host.stop();
    rmSync(data, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 250,
    });
  }
});
test("多文件交付保存在 Git 中并拒绝冲突路径", () => {
  const data = mkdtempSync(join(tmpdir(), "miradesk-files-")),
    tid = randomUUID();
  try {
    const cwd = checkout(data, randomUUID(), { id: tid });
    const bundle = (files) =>
      readDelivery(
        JSON.stringify({
          delivery: "交付两份文件",
          files: files.map((path) => ({ path, text: "验收内容" })),
        }),
      );
    const result = bundle(["src/main.js", "README.md"]);
    const commit = checkpoint(cwd, tid, 1, result.body, result.files);
    assert.equal(
      execFileSync(
        "git",
        ["-C", cwd, "show", commit + ":" + tid + "-v1/src/main.js"],
        { encoding: "utf8" },
      ),
      "验收内容",
    );
    const repo = importRepository(data, cwd),
      copy = checkout(data, randomUUID(), {
        id: randomUUID(),
        repository: repo,
      });
    assert.equal(
      readFileSync(join(copy, tid + "-v1", "README.md"), "utf8"),
      "验收内容",
    );
    assert.equal(repo.head, commit);
    for (const paths of [
      ["../out.txt"],
      [".git/config"],
      ["C:/x"],
      ["a", "A/b"],
      ["aux.txt"],
    ])
      assert.throws(() => bundle(paths));
  } finally {
    rmSync(data, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 150,
    });
  }
});
test("本机委派在等待与重启后复查授权，一次开工并回到原消息", async () => {
  const data = mkdtempSync(join(tmpdir(), "daily-delegations-"));
  let host = await start(data);
  const space = async () => (await (await fetch(host.base + "/api/state")).json()).spaces[0];
  try {
    const s = await space(), channel = s.channels[0].id;
    const assistant = s.assistants.find((a) => a.engine === "local").id;
    async function cmd(op, params, requestId = randomUUID()) {
      const res = await fetch(host.base + "/api/command", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ op, requestId, params: { ...params, space: s.id } }) });
      const out = await res.json();
      assert.ok(res.ok, out.error);
      return out.id;
    }
    async function wait(check) {
      for (let i = 0; i < 120; i++) {
        const current = await space();
        if (check(current)) return current;
        await sleep(100);
      }
      assert.fail("委派状态未按时到达");
    }
    const doc = await cmd("doc.save", { title: "抽检样本", body: "合成证据：工单首次响应耗时两小时。" });
    const after = await cmd("item.create", { channel, title: "待负责人核对" });
    const cases = [];
    for (const title of ["立即执行", "解阻后执行", "解阻时缺少授权"]) {
      const message = await cmd("message.send", { channel, text: title });
      const id = await cmd("item.create", { channel, message, title });
      const params = { id, assistant, docs: [doc], after: cases.length ? after : "" };
      const request = randomUUID();
      await Promise.all([cmd("item.delegate", params, request), cmd("item.delegate", params, request)]);
      cases.push({ id, message, params, request });
    }
    const [first, second, blocked] = cases;
    await wait((s) => s.tasks.some((t) => t.origin === first.message && t.status === "review"));
    await cmd("item.revokeEvidence", { id: blocked.id, doc });
    assert.equal((await space()).tasks.length, 1);
    await host.stop();
    host = await start(data);
    await cmd("item.resolve", { id: after });
    const ready = await wait((s) => s.tasks.some((t) => t.origin === second.message && t.status === "review"));
    for (const c of [first, second]) {
      const [t] = ready.tasks.filter((t) => t.origin === c.message);
      assert.deepEqual(t.inputs.map((i) => i.id), [doc]);
      assert.equal(t.versions.length, 1);
      assert.ok(ready.channels[0].messages.some((m) => m.reply === c.message && m.artifact === t.versions[0]));
      assert.equal(t.id, ready.items.find((i) => i.id === c.id).task);
    }
    assert.equal(ready.items.find((i) => i.id === blocked.id).task, null);
    assert.equal(ready.channels[0].messages.filter((m) => m.reply === blocked.message && m.body.includes("授权已撤回")).length, 1);
    await host.stop();
    host = await start(data);
    for (const c of cases) assert.equal(await cmd("item.delegate", c.params, c.request), c.id);
    const again = await space();
    assert.equal(again.tasks.length, 2);
    assert.ok(again.tasks.every((t) => t.versions.length === 1 && t.epoch === 1));
    assert.equal(again.channels[0].messages.filter((m) => m.reply === blocked.message && m.body.includes("授权已撤回")).length, 1);
  } finally {
    await host.stop();
    rmSync(data, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
  }
});

// Set DAILY_TEST_REVIEW_ENGINE=codex or claude to exercise two real, synthetic turns.
test("独立审查在原话题交付两次意见，重启重送保留负责人和原稿", async () => {
  const data = mkdtempSync(join(tmpdir(), "daily-reviewer-"));
  let host = await start(data);
  const space = async () => (await (await fetch(host.base + "/api/state")).json()).spaces[0];
  try {
    const s = await space(), channel = s.channels[0].id;
    const engine = process.env.DAILY_TEST_REVIEW_ENGINE || "local";
    assert.ok(["local", "codex", "claude"].includes(engine));
    const cmd = async (op, p, requestId = randomUUID()) => {
      const r = await fetch(host.base + "/api/command", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ op, params: { ...p, space: s.id }, requestId }) });
      const out = await r.json();
      assert.ok(r.ok, out.error);
      return out.id;
    };
    const owner = s.assistants.find((a) => a.engine === "local").id;
    const assistant = await cmd("assistant.save", { name: "工单审查员", role: "用提供的样本核对首次人工响应时限。", engine });
    const message = await cmd("message.send", { channel, text: "工单首次响应是否全部超时？" });
    const id = await cmd("item.create", { title: "核对首次响应", channel, message, owner });
    const primary = await cmd("item.dispatch", { id, assistant: owner });
    const interview = await cmd("doc.save", { title: "访谈记录", body: interviewBody });
    const sample = await cmd("doc.save", { title: "工单摘录", body: sampleBody });
    const rounds = [
      { docs: [interview], text: reviewQuestions[0] },
      { docs: [interview, sample], text: reviewQuestions[1] },
    ];
    const versions = [];
    for (const round of rounds) {
      const request = randomUUID();
      const params = { id, assistant, ...round, revisions: Object.fromEntries(round.docs.map((d) => [d, 1])) };
      const reviewId = await cmd("item.inviteReviewer", params, request);
      assert.equal(await cmd("item.inviteReviewer", params, request), reviewId);
      let result;
      const deadline = Date.now() + (engine === "local" ? 15000 : 100000);
      while (Date.now() < deadline) {
        const current = await space(), t = current.tasks.find((row) => row.reviewId === reviewId);
        if (t && ["waiting", "paused", "failed"].includes(t.status)) assert.fail(t.events.at(-1).body);
        if (t?.status === "review") {
          assert.deepEqual(t.inputs.map((d) => d.id), round.docs);
          assert.equal(t.versions.length, 1);
          result = current.docs.find((d) => d.id === t.versions[0]);
          assert.ok(current.channels[0].messages.some((m) => m.reply === message && m.artifact === result.id && m.relatedTask === t.id));
          break;
        }
        await sleep(160);
      }
      assert.ok(result, "等待审查意见超时");
      assert.match(result.body, /I[-‑–]?01/i);
      if (round.docs.length === 2) {
        assert.match(result.body, /W[-‑–]?17/i);
        if (engine !== "local") assert.match(result.body, /12\s*(?:分|分钟)|十二分钟/);
      }
      if (engine !== "local") console.log("合成审查意见 · " + engine + "\n" + result.body.slice(0, 1400));
      versions.push(result.id);
      await host.stop();
      host = await start(data);
      assert.equal(await cmd("item.inviteReviewer", params, request), reviewId);
    }
    const current = await space(), item = current.items.find((i) => i.id === id);
    assert.deepEqual([item.owner, item.task, item.status], [owner, primary, "doing"]);
    assert.equal(current.channels[0].messages.find((m) => m.id === message).task, primary);
    assert.equal(current.tasks.filter((t) => t.reviewId).length, 2);
    assert.equal(new Set(versions).size, 2);
    const request = randomUUID();
    const decision = { id, reviewId: item.reviews[1].id, draft: versions[1], expectedRevision: item.revision,
      expectedDiagnosisVersion: 0, baseline, summary: corrected, outcome: "adopt", reason: rationale,
      citations: [{ doc: interview, line: 1 }, { doc: sample, line: 2 }] };
    await assert.rejects(cmd("item.decideReview", { ...decision, draft: versions[0] }), /审查/);
    await assert.rejects(cmd("item.decideReview", { ...decision, citations: [{ doc: sample, line: 3 }] }), /原文/);
    const key = await cmd("item.decideReview", decision, request);
    await host.stop();
    host = await start(data);
    assert.equal(await cmd("item.decideReview", decision, request), key);
    await assert.rejects(cmd("item.decideReview", decision), /更新/);
    const persisted = await space(), stored = persisted.items.find((row) => row.id === id);
    assert.equal(stored.decisions.length, 1);
    const [d] = stored.decisions;
    assert.deepEqual([d.actor, d.before, d.after, d.reason, d.draft, d.citations[1].quote], [
      "owner", { version: 1, summary: baseline }, { version: 2, summary: corrected }, rationale, versions[1], sampleBody.split("\n")[1]]);
    assert.deepEqual([stored.owner, stored.task, stored.status], [owner, primary, "doing"]);
    assert.equal(persisted.channels[0].messages.filter((m) => m.reply === message && m.body.includes(rationale)).length, 1);
  } finally {
    await host.stop();
    rmSync(data, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
  }
});

test("运行中插话保留原有轮次，决策卡只接受一次有效回答", () => {
  const db = initial(),
    s = db.spaces[0],
    space = s.id;
  const id = runCommand(db, "task.create", {
    space,
    channel: s.channels[0].id,
    assistant: s.assistants[0].id,
    text: "分析材料",
  });
  const t = s.tasks[0];
  t.status = "running";
  t.epoch = 3;
  runCommand(db, "task.note", { space, id, text: "只保留成本" });
  assert.equal(t.status, "running");
  assert.equal(t.epoch, 3);
  assert.equal(t.followups[0].text,"只保留成本");
  runCommand(db, "task.pause", { space, id });
  assert.equal(t.status, "paused");
  runCommand(db, "task.resume", { space, id });
  t.status = "waiting";
  t.question = { text: "选择版本", options: ["简版", "详版"] };
  assert.throws(() =>
    runCommand(db, "task.answer", { space, id, text: "其他" }),
  );
  runCommand(db, "task.answer", { space, id, text: "简版" });
  assert.equal(t.status, "queued");
  assert.match(t.notes.at(-1), /简版/);
  assert.throws(() =>
    runCommand(db, "task.answer", { space, id, text: "简版" }),
  );
});
