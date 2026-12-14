import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { initial, runCommand, complete, advanceFollowup } from "../model.mjs";
import { modelArgs } from "../engines.mjs";
import { nextSessionPrompt } from "../public/session-study.js";

test("本地续句按现场缺口和交付正文生成，不伪造等待人答复的决定", () => {
  const { t } = fixture();
  const loop = { title: "现场核验", collectionCards: [{ status: "pending", title: "退款样本" }], evidence: [] };
  assert.match(nextSessionPrompt(t, loop).text, /退款样本/);
  loop.collectionCards = [];
  assert.match(nextSessionPrompt(t, loop).source, /尚未登记证据/);
  t.status = "review";
  assert.match(nextSessionPrompt(t, null, { body: "# 摘要\n昨日缺少凭证", version: 3 }).text, /昨日缺少凭证/);
  t.status = "waiting";
  assert.match(nextSessionPrompt(t, loop).source, /等待人工确认/);
  t.status = "archived";
  assert.equal(nextSessionPrompt(t, loop), null);
});

function fixture(engine = "local") {
  const db = initial(),
    space = db.spaces[0];
  const a = space.assistants.find((a) => a.engine === engine);
  const id = runCommand(db, "task.create", {
    space: space.id,
    channel: space.channels[0].id,
    assistant: a.id,
    text: "整理记录",
  });
  const run = (op, params = {}) =>
    runCommand(db, op, { space: space.id, id, ...params });
  return { db, space, t: space.tasks[0], run };
}

test("同题对照沿用同一输入，从首轮起用另一模型执行；原任务不受影响", () => {
  const { space, t, run } = fixture("codex");
  t.inputs.push({ id: "initial", title: "原始样本", body: "现场记录" });
  t.initialInputCount = 1;
  t.inputs.push({ id: "followup", title: "后续补充附件", body: "应排除" });
  t.notes.push("原会话后续补充");
  complete(space, t, "只属于原方案的答案");
  assert.throws(() => run("task.fork", { compareModel: true, engine: "unknown" }), /引擎/);
  assert.equal(space.tasks.length, 1);
  const id = run("task.fork", { compareModel: true, engine: "claude", model: "comparison-model" });
  const fork = space.tasks.find((row) => row.id === id);
  assert.equal(fork.parent, t.id);
  assert.equal(fork.engine, "claude");
  assert.equal(fork.model, "comparison-model");
  assert.equal(fork.prompt, t.prompt);
  assert.deepEqual(fork.inputs, t.inputs.slice(0, 1));
  assert.deepEqual(fork.notes, []);
  assert.equal(t.engine, "codex");
  assert.equal(t.versions.length, 1);
});

test("会话队列按条处理，支持移动、撤回、跳队和保留原任务上下文", () => {
  const { space, t, run } = fixture();
  delete t.followups; // persisted task written by 0.1
  t.status = "running";
  t.epoch = 1;
  const first = run("session.enqueue", { text: "甲" }),
    second = run("session.enqueue", { text: "乙" });
  const third = run("session.enqueue", { text: "丙" });
  assert.deepEqual(t.notes, []);
  assert.equal(t.status, "running");
  assert.equal(t.epoch, 1);
  run("session.move", { item: second, delta: -1 });
  assert.deepEqual(
    t.followups.map((q) => q.id),
    [second, first, third],
  );
  run("session.recall", { item: first });
  assert.throws(() => run("session.recall", { item: first }));
  run("session.jump", { item: third });
  assert.deepEqual(t.notes, []);
  assert.equal(t.epoch, 1);
  t.status = "running";
  complete(space, t, "第一稿");
  advanceFollowup(t);
  assert.deepEqual(t.notes,["丙"]);assert.deepEqual(space.docs[0].notes,[]);
  complete(space,t,"按插话要求补充");
  advanceFollowup(t);
  assert.equal(t.status, "queued");
  assert.deepEqual(t.notes, ["丙", "乙"]);
  assert.deepEqual(space.docs[0].notes, ["丙"]);
  complete(space, t, "第二稿");
  advanceFollowup(t);
  assert.equal(t.status, "review");
  run("session.holdQueue", { hold: true });
  run("session.enqueue", { text: "丁" });
  assert.equal(t.status, "review");
  assert.throws(() => run("task.accept"));
  run("session.holdQueue", { hold: false });
  assert.equal(t.status, "queued");
  assert.equal(t.notes.at(-1), "丁");
});

test("会话的引擎参数和置顶独立于助手默认设置，派生会话保留可复用的前稿", () => {
  const { space, t, run } = fixture("codex");
  run("session.model", { model: "example-model", effort: "medium" });
  assert.deepEqual(modelArgs(t), [
    "--model",
    "example-model",
    "-c",
    'model_reasoning_effort="medium"',
  ]);
  assert.deepEqual(modelArgs({ ...t, engine: "claude" }), [
    "--model",
    "example-model",
    "--effort",
    "medium",
  ]);
  assert.throws(() => run("session.model", { model: "--invalid" }));
  assert.throws(() => run("session.model", { effort: "giant" }));
  run("session.rename", { title: "新名称" });
  run("session.pin", { pinned: true });
  assert.equal(t.title, "新名称");
  assert.equal(t.pinned, true);
  complete(space, t, "首稿");
  space.docs[0].commit = "old-commit";
  const branch = run("task.fork");
  const child = space.tasks.find((x) => x.id === branch);
  assert.equal(child.model, t.model);
  assert.equal(child.effort, t.effort);
  assert.equal(child.baseCommit, "old-commit");
  assert.equal(child.inputs.at(-1).body, "首稿");
  assert.deepEqual(child.followups, []);
});

test("实际宿主重启后保留未发送队列，继续当前轮次后逐条产生新稿", async () => {
  const { db, space, t, run } = fixture(),
    data = mkdtempSync(join(tmpdir(), "miradesk-followups-"));
  t.status = "running";
  t.epoch = 3;
  const first = run("session.enqueue", { text: "先查编号" });
  run("session.enqueue", { text: "再整理清单" });
  writeFileSync(join(data, "workspace.json"), JSON.stringify(db));
  const child = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license"], {
    cwd: new URL("../", import.meta.url),
    env: { ...process.env, MIRADESK_PORT: "0", MIRADESK_DATA: data },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    const base = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("宿主启动超时")), 10000);
      child.stdout.on("data", (bytes) => {
        const hit = String(bytes).match(/http:\/\/127\.0\.0\.1:\d+/);
        if (hit) {
          clearTimeout(timer);
          resolve(hit[0]);
        }
      });
      child.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("宿主退出"));
      });
    });
    const snapshot = async () =>
      (await (await fetch(base + "/api/state", { headers: { connection: "close" } })).json()).spaces[0];
    let s = await snapshot();
    assert.equal(s.tasks[0].status, "paused");
    assert.equal(s.tasks[0].followups[0].id, first);
    const r = await fetch(base + "/api/command", {
      method: "POST",
      headers: { "content-type": "application/json", connection: "close" },
      body: JSON.stringify({
        requestId: randomUUID(),
        op: "task.resume",
        params: { space: space.id, id: t.id },
      }),
    });
    assert.equal(r.status, 200);
    for (let i = 0; i < 200; i++) {
      s = await snapshot();
      if (s.tasks[0].status === "review" && s.tasks[0].versions.length === 3)
        break;
      assert.notEqual(
        s.tasks[0].status,
        "failed",
        s.tasks[0].events.at(-1).body,
      );
      await delay(100);
    }
    assert.equal(s.tasks[0].status, "review");
    assert.deepEqual(
      s.docs
        .slice()
        .reverse()
        .map((d) => d.notes),
      [[], ["先查编号"], ["先查编号", "再整理清单"]],
    );
    assert.equal(s.tasks[0].followups.length, 0);
  } finally {
    if (child.exitCode === null && !child.signalCode) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    rmSync(data, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 150,
    });
  }
});
