import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { proposeGraph } from "../enterprise-graph.mjs";
import { signInvite } from "../license.mjs";
import defaults from "../local-defaults.cjs";
import { initial, runCommand } from "../model.mjs";
import { questionQuickReply, turnIslandState, validQuickAnswer } from "../turn-island-state.mjs";

const iso = (time) => new Date(time).toISOString();

test("收起态按注意、失败或停滞、刚完成、运行、空闲排序，展开态保留活跃项", () => {
  const now = Date.parse("2026-12-09T06:00:00Z");
  const doc = { id: "delivery", body: "# 分析\n\n到了证据核对阶段。", created: iso(now - 5_000) };
  const task = (id, status, extra = {}) => ({
    id, title: id, status, updated: iso(now), assistant: "bot", ...extra,
  });
  const space = {
    id: "workspace", name: "空间", assistants: [{ id: "bot", name: "调研 Bot" }],
    tasks: [
      task("run-a", "running", { events: [{ body: "正在核对资料" }] }),
      task("run-b", "running"),
      task("stalled", "running", { updated: iso(now - 241_000) }),
      task("failure", "failed"),
      task("conclusion", "review", { versions: [doc.id] }),
      task("waiting", "waiting", { question: { id: "q", text: "选哪一版？", options: ["A", "B"] } }),
      task("private", "waiting", { privateOwner: "someone-else", question: { id: "hidden", options: [] } }),
    ],
    docs: [doc],
    loops: [{ id: "loop", stage: "collect", title: "闭环", collectionCards: [
      { id: "card", status: "pending", title: "采集材料", prompt: "上传现场记录" },
      { id: "filled", status: "fulfilled" },
    ] }],
    pendingProposals: [{ id: "proposal", title: "新业务口径", description: "确认后发布到企业图谱", sourceRunId: "conclusion" }],
  };
  const view = () => turnIslandState([space], { now });
  let result = view();
  assert.equal(result.status, "needs_attention");
  assert.equal(result.pendingCount, 3);
  assert.equal(result.primary.id, "proposal");
  assert.ok(result.primary.canQuickReply);
  assert.deepEqual(result.primary.options, ["允许", "拒绝"]);
  assert.equal(result.runningCount, 1);
  assert.deepEqual(result.items.map(({ kind }) => kind),
    ["approval", "question", "collect", "failed", "failed", "done", "running", "running"]);
  assert.deepEqual(result.items.find(({ id }) => id === "q").targetRoute,
    { space: space.id, view: "session", id: "waiting", item: "q" });
  assert.deepEqual(result.items.find(({ id }) => id === "card").targetRoute,
    { space: space.id, view: "loop", id: "loop", item: "card" });

  space.pendingProposals = [];
  space.loops[0].stage = "closed";
  space.tasks.find(({ id }) => id === "waiting").status = "paused";
  assert.equal(view().status, "failed_or_stalled");
  space.tasks.find(({ id }) => id === "failure").status = "paused";
  assert.equal(view().primary.id, "stalled");
  space.tasks.find(({ id }) => id === "stalled").status = "paused";
  result = view();
  assert.equal(result.status, "completed_recent");
  assert.equal(result.primary.summary, "到了证据核对阶段。");
  doc.created = iso(now - 16 * 60_000);
  result = view();
  assert.equal(result.status, "running");
  assert.match(result.label, /1 个 Bot/);
  space.tasks = [];
  assert.equal(view().status, "idle");
});

test("岛上确认只接受四项以内的单选或 280 字以内的单行答复", () => {
  const single = (options) => ({ text: "请确认", options });
  assert.equal(questionQuickReply(single(["A", "B", "C", "D"])), true);
  assert.equal(questionQuickReply(single(["A", "B", "C", "D", "E"])), false);
  assert.equal(questionQuickReply({ ...single([]), kind: "handoff" }), false);
  assert.equal(questionQuickReply({ ...single(["A"]), multiple: true }), false);
  assert.equal(questionQuickReply({ ...single([]), multiline: true }), false);
  assert.ok(validQuickAnswer(single(["A", "B"]), "A"));
  assert.ok(!validQuickAnswer(single(["A", "B"]), "C"));
  assert.ok(validQuickAnswer(single([]), "请按第一版继续"));
  assert.ok(!validQuickAnswer(single([]), "跨\n行"));
  assert.ok(!validQuickAnswer(single([]), "字".repeat(281)));
});

async function startHost(folder, publicKey, clock) {
  const issuer = join(folder, "issuer.pem");
  const clockFile = join(folder, "clock");
  writeFileSync(issuer, publicKey.export({ type: "spki", format: "pem" }));
  const setTime = (time) => {
    writeFileSync(clockFile + ".tmp", String(time));
    renameSync(clockFile + ".tmp", clockFile);
  };
  setTime(clock);
  const host = spawn(process.execPath, ["test/host-fixture.mjs", issuer, clockFile], {
    cwd: new URL("../", import.meta.url),
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, DAILY_WORKBENCH_DATA: folder, DAILY_WORKBENCH_PORT: "0",
      DAILY_WORKBENCH_LAN_IP: "", DAILY_WORKBENCH_SITE_PORT: "" },
  });
  const exited = once(host, "exit");
  let output = "", stderr = "";
  host.stderr.on("data", (bytes) => { stderr += bytes; });
  const base = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      host.kill();
      reject(Error("宿主启动超时"));
    }, 8_000);
    host.once("exit", () => {
      clearTimeout(timeout);
      reject(Error(stderr || "宿主退出"));
    });
    host.stdout.on("data", (bytes) => {
      output += bytes;
      const url = /Daily (http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1];
      if (url) {
        clearTimeout(timeout);
        resolve(url);
      }
    });
  });
  return {
    setTime,
    async close() {
      host.kill();
      await exited;
    },
    request: (route, body, headers = {}) => fetch(base + route, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  };
}

test("灵动岛 HTTP 端点复用授权、审批和续跑，同一答复只执行一次，拖入资料保留来源", { timeout: 20_000 }, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "daily-turn-island-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const time = Date.now();
  const state = initial();
  const space = state.spaces[0], sid = space.id;
  const command = (op, params) => runCommand(state, op, { space: sid, ...params });
  const sourceDocId = command("doc.save", { title: "现有资料", body: "现场原始材料" });
  const loop = command("loop.create", { title: "验证现场问题" });
  const card = command("loop.cardAdd", { id: loop, kind: "document", title: "找资料", prompt: "提交资料", why: "核对依据" });
  const ask = (title, options) => {
    const taskId = command("task.create", {
      channel: space.channels[0].id, assistant: space.assistants.find((a) => a.engine === "local").id, text: title,
    });
    const task = space.tasks.find(({ id }) => id === taskId);
    task.question = { id: randomUUID(), text: title, options };
    task.status = "waiting";
    return { taskId, id: task.question.id };
  };
  const short = ask("收集一句补充", []), choice = ask("选一项", ["A", "B"]);
  const long = ask("选择完整方案", ["A", "B", "C", "D", "E"]);
  const [allow, deny] = proposeGraph(space, ["通过口径", "驳回口径"].map((title) => ({
    kind: "term", title, detail: { definition: "验证定义" }, evidenceRefs: [{ sourceDocId, location: "首行" }],
  })));
  writeFileSync(join(folder, "workspace.json"), JSON.stringify(state));
  const attachment = join(folder, "现场摘记.txt");
  const contents = "周三完成校准\n";
  writeFileSync(attachment, contents);
  const link = join(folder, "快捷方式.txt");
  if (process.platform !== "win32") symlinkSync(attachment, link);

  const host = await startHost(folder, publicKey, time);
  try {
    const get = async (route, body, expected = 200, headers) => {
      const response = await host.request(route, body, headers);
      const result = await response.json();
      assert.equal(response.status, expected, JSON.stringify(result));
      return result;
    };
    const snapshot = async () => (await get("/api/state")).spaces[0];
    const respond = (input, expected) => get("/api/island/respond", { space: sid, ...input }, expected);
    const forQuestion = (q, response) => ({ ...q, kind: "question", response, requestId: randomUUID() });
    const forApproval = (id, response) => ({ id, kind: "approval", response, requestId: randomUUID() });
    const overlay = await get("/api/island");
    assert.equal(overlay.status, "needs_attention");
    assert.equal(overlay.pendingCount, 6);
    assert.equal(overlay.items.find((row) => row.id === long.id).canQuickReply, false);
    assert.equal(overlay.items.find((row) => row.id === card).kind, "collect");
    assert.equal((await host.request("/island.html")).status, 200);
    assert.equal((await host.request("/api/island", undefined, { origin: "https://elsewhere.invalid" })).status, 403);

    const code = signInvite({
      codeId: randomUUID(), plan: "island-test", tier: "personal", durationDays: 30, issuedAt: iso(time),
    }, privateKey);
    const activation = await get("/api/license/activate", { code });
    await respond(forQuestion(long, "A"), 400);
    await respond(forQuestion(short, "第一行\n第二行"), 400);
    await respond(forQuestion(choice, "C"), 400);

    const answer = forQuestion(short, "只整理已核对的资料");
    const receipts = await Promise.all([respond(answer), respond(answer)]);
    assert.deepEqual(receipts.map(({ id }) => id), [short.taskId, short.taskId]);
    await respond({ ...answer, requestId: randomUUID() }, 400);
    let completed;
    for (let attempt = 0; attempt < 60; attempt++) {
      completed = (await snapshot()).tasks.find(({ id }) => id === short.taskId);
      if (completed.status === "review") break;
      await delay(50);
    }
    assert.equal(completed.status, "review");
    assert.equal(completed.versions.length, 1);
    assert.equal(completed.notes.filter((note) => note.includes(answer.response)).length, 1);

    const approve = forApproval(allow, "allow");
    const first = await respond(approve);
    assert.equal((await respond(approve)).id, first.id);
    await respond({ ...approve, response: "deny" }, 400);

    host.setTime(Date.parse(activation.expiresAt));
    const locked = await respond(forQuestion(choice, "A"), 402);
    assert.equal(locked.code, "license_expired");
    assert.equal((await snapshot()).tasks.find(({ id }) => id === choice.taskId).status, "waiting");
    assert.equal((await respond(forApproval(deny, "allow"), 402)).code, "license_expired");
    await respond(forApproval(deny, "deny"));
    const graph = await snapshot();
    assert.deepEqual(graph.enterpriseGraph.nodes.map(({ title, confirmedBy }) => [title, confirmedBy]),
      [["通过口径", "owner"]]);
    assert.equal(graph.pendingProposals.length, 0);

    const drop = (body, expected, headers) => get("/api/island/drop", { space: sid, ...body }, expected, headers);
    await drop({ loop, card, paths: [attachment] }, 403);
    assert.equal((await snapshot()).loops[0].collectionCards[0].status, "pending");
    const headers = { "x-daily-island-drop": readFileSync(join(folder, defaults.islandDropKeyFile), "utf8") };
    await drop({ paths: [attachment, folder] }, 400, headers);
    if (process.platform !== "win32") await drop({ paths: [link] }, 400, headers);
    assert.equal((await snapshot()).docs.some(({ title }) => title === "现场摘记.txt"), false);
    const { docIds: [fileId] } = await drop({ loop, card, paths: [attachment] }, 201, headers);
    const file = await host.request("/media/" + fileId);
    assert.equal(file.status, 200);
    assert.equal(await file.text(), contents);

    const { docIds: [memoId] } = await drop({ loop, text: "访谈补充：明确验收时间" }, 201);
    const saved = await snapshot();
    const storedLoop = saved.loops.find(({ id }) => id === loop);
    assert.equal(storedLoop.collectionCards[0].status, "fulfilled");
    assert.deepEqual(storedLoop.collectionCards[0].attachmentDocIds, [fileId]);
    assert.deepEqual(storedLoop.intakeMessages[0].docIds, [memoId]);
    assert.ok(saved.docs.some(({ id, title }) => id === memoId && title === "访谈补充：明确验收时间"));
    assert.ok(!JSON.stringify(await get("/api/island")).includes(attachment));
  } finally {
    await host.close();
  }
});
