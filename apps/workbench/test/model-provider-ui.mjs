import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { teamSignature } from "../public/team-plans.js";
import { modelReferenceFor } from "../public/chat-model-picker.js";

const executablePath = process.env.MIRADESK_TEST_EXE;
assert.ok(executablePath && process.platform === "win32", "需要 Windows 便携版及 MIRADESK_TEST_EXE");
const secret = randomBytes(20).toString("hex");
let condition = "";
const calls = [];
const upstream = http.createServer(async (request, response) => {
  const auth = request.headers.authorization === "Bearer " + secret;
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const payload = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
  calls.push({ path: request.url, auth, model: payload?.model, stream: payload?.stream });
  const status = !auth ? 401 : condition === "auth" ? 403 : condition === "quota" ? 429 :
    condition === "timeout" ? 504 : condition === "offline" ? 503 :
    request.url.endsWith("/models") && condition === "listing" ? 404 : 200;
  const annotation = payload?.messages?.[0]?.content?.startsWith("你只负责这一条文档批注。");
  const answer = annotation ? JSON.stringify({ status: "unchanged", reason: "保留指定事实。", changes: [] }) : "合成供应商回复。";
  const mode = condition;
  if (status === 200 && payload?.stream && /^sse/.test(mode)) {
    const usage = { prompt_tokens: 11, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 2 } };
    response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
    const frame = value => Buffer.from("data: " + JSON.stringify(value) + "\r\n\r\n");
    const delta = content => ({ model: "fixture-reported", choices: [{ index: 0, delta: { content } }] });
    response.write(": compatible heartbeat\r\n\r\n");
    response.write(frame({ model: "fixture-reported", choices: [{ index: 0, delta: { reasoning_content: "隔离的思考内容" } }] }));
    const first = frame(delta(answer.slice(0, 4)));
    const cut = first.indexOf(Buffer.from(answer.slice(0, 1))) + 1;
    response.write(first.subarray(0, cut));
    await new Promise(resolve => setTimeout(resolve, 15));
    response.write(first.subarray(cut));
    if (mode === "sse-hold") return;
    await new Promise(resolve => setTimeout(resolve, mode === "sse-preview" ? 600 : 10));
    if (response.destroyed) return;
    if (mode === "sse-error") {
      response.end(frame({ type: "error", error: { message: secret }, choices: [], usage }));
      return;
    }
    if (mode === "sse-truncated") { response.end(); return; }
    response.write(frame(delta(answer.slice(4))));
    response.write(frame({ model: "fixture-reported", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage }));
    response.end("data: [DONE]\r\n\r\n");
    return;
  }
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(status !== 200 ? { error: "原始服务响应不应进入工作台 " + secret } :
    payload ? { model: "fixture-reported", choices: [{ message: { content: answer } }],
      ...(condition !== "unknown" && { usage: { prompt_tokens: 11, completion_tokens: 3 } }) } :
    { data: [{ id: "fixture-chat", name: "合成聊天模型" }, { id: "fixture-other", name: "备用模型" }] }));
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
const endpoint = "http://127.0.0.1:" + upstream.address().port;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("provider-settings", "127.0.0.1", join(dirname(executablePath), "resources/app/host.mjs"));
let app, page, stage = "打开供应商设置";
const shots = process.env.DAILY_PROVIDER_SHOTS;
const btn = label => page.getByRole("button", { name: label, exact: true });
const dialog = () => page.locator("#dialog");
const seen = value => dialog().getByText(value).waitFor();

async function startUi() {
  app = await _electron.launch({ cwd, executablePath, args: ["--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(14000);
  await page.setViewportSize({ width: 1450, height: 880 });
}
async function settings() {
  await btn("工作空间设置").click();
  await btn("模型供应商").click();
  await dialog().getByRole("heading", { name: "模型供应商", exact: true }).waitFor();
}
async function enterPassword() {
  const script = fileURLToPath(new URL("./set-provider-test-key.ps1", import.meta.url));
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", script],
    { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
  let diagnostic = "";
  child.stderr.on("data", bytes => { diagnostic += bytes; });
  const exited = once(child, "exit");
  child.stdin.end(secret);
  await btn("录入凭据").click();
  assert.equal((await exited)[0], 0, "原生凭据窗口：" + diagnostic + " " + await page.locator("#toast").textContent());
  await seen("凭据已保存");
}

try {
  const space = await h.snapshot();
  const legacy = space.assistants.find(row => row.engine === "codex");
  const direct = space.channels.find(room => room.assistantId === legacy.id);
  const channel = space.channels.find(room => !room.assistantId);
  const command = async (op, params, requestId = randomUUID()) => {
    const res = await fetch(h.base + "/api/command", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ op, requestId, params: { space: space.id, ...params } }) });
    return { status: res.status, ...(await res.json()) };
  };
  const record = async origin => (await h.snapshot()).tasks.find(task => task.origin === origin);
  await startUi();
  await settings();
  await btn("新增供应商").click();
  await dialog().getByLabel("供应商名称").fill("DeepSeek 兼容测试");
  await dialog().getByLabel("服务地址").fill(endpoint);
  await dialog().getByLabel("调用授权").selectOption("members");
  await btn("保存供应商").click();
  await dialog().getByRole("heading", { name: "DeepSeek 兼容测试", exact: true }).waitFor();

  stage = "连通、原生录入、枚举和模型实测";
  await btn("测试连接").click();
  await seen(/连接.*可达.*HTTP 401/);
  await seen(/模型枚举.*未测试/);
  assert.ok(calls.some(call => !call.auth && call.path === "/models"));
  assert.equal(await dialog().locator('input[type="password"]').count(), 0);
  await enterPassword();
  condition = "auth";
  await btn("发现模型").click();
  await seen(/鉴权失败/);
  condition = "listing";
  await btn("发现模型").click();
  await seen(/手动填入模型 ID/);
  await btn("手填模型").click();
  await dialog().getByLabel("模型 ID").fill("fixture-manual");
  await btn("保存模型").click();
  await dialog().getByRole("list", { name: "已配置模型" }).getByText("fixture-manual").waitFor();
  condition = "";
  await btn("发现模型").click();
  await dialog().getByRole("list", { name: "已配置模型" }).getByText(/合成聊天模型/).waitFor();
  await seen(/连接.*未测试/);
  const snapshot = await h.snapshot();
  const row = snapshot.modelCatalog.find(m => m.modelId === "fixture-chat");
  const model = modelReferenceFor(row, undefined, row.sources[0]);
  assert.equal(row.available, true);
  assert.equal(snapshot.modelProviders, undefined);
  const probe = async () => {
    await btn("实测模型").click();
    await dialog().getByLabel("具体模型").selectOption(model.modelId);
    await btn("发送实测").click();
  };
  await probe();
  await seen(/配置 fixture-chat.*实际 fixture-reported.*输入 11.*输出 3/);
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: join(shots, "windows-provider-checks.png"), animations: "disabled" });
  }
  condition = "unknown";
  await probe();
  await seen(/输入 未知.*输出 未知/);
  condition = "";
  assert.ok(!(await dialog().innerText()).includes(secret));
  condition = "timeout";
  await probe();
  await seen(/模型供应商超时/);
  condition = "offline";
  await probe();
  await seen(/供应商或指定模型不可用/);
  condition = "";

  stage = "消息冻结、实际计量、重试去重和失败不回退";
  const post = { channel: direct.id, text: "请写一段合成演练说明", modelSelection: model };
  const refs = randomUUID(), before = calls.length;
  const sent = await command("message.post", post, refs);
  assert.equal(sent.status, 200, sent.error);
  assert.equal((await command("message.post", post, refs)).id, sent.id);
  const done = await until(() => record(sent.id), task => task?.status === "review");
  assert.equal(done.modelSelection.providerId, model.providerId);
  assert.equal(done.usage[0].reportedModel, "fixture-reported");
  assert.deepEqual(done.usage[0].counts, { input: 11, output: 3 });
  assert.equal(calls.slice(before).filter(call => call.path.endsWith("/chat/completions")).length, 1);
  const second = space.assistants.find(row => row.engine === "claude");
  const group = await command("message.post", {
    channel: channel.id, text: "@" + legacy.name + " 请写一份材料核对报告。 @" + second.name + " 请起草短句。",
    modelSelections: { [legacy.id]: model, [second.id]: { ...model, modelId: "fixture-other" } },
  });
  assert.equal(group.status, 200, group.error);
  const withGroup = await until(h.snapshot, s => s.tasks.filter(task => task.origin === group.id && task.status === "review").length === 2);
  const selections = Object.fromEntries(withGroup.tasks.filter(task => task.origin === group.id)
    .map(task => [task.assistant, task.modelSelection.modelId]));
  assert.deepEqual(selections, { [legacy.id]: "fixture-chat", [second.id]: "fixture-other" });
  const groupOrigin = withGroup.channels.find(room => room.id === channel.id).messages.find(row => row.id === group.id);
  assert.equal(groupOrigin.modelSelections[second.id].modelId, "fixture-other");

  stage = "真实 SSE 增量、收尾用量、取消与托管群分工和批注";
  await h.command("assistant.save", { ...legacy, modelSelection: model });
  await h.command("assistant.save", { ...second, modelSelection: { ...model, modelId: "fixture-other" } });
  const live = async () => (await (await fetch(h.base + "/api/live-answers?space=" + space.id)).json());
  condition = "sse-preview";
  const streaming = await command("message.post", { channel: direct.id, text: "请生成真实流式回执文档" });
  assert.equal(streaming.status, 200, streaming.error);
  const activeStream = await until(() => record(streaming.id), task => task?.status === "running");
  const partial = await until(live, rows => rows.some(row => row.id === activeStream.id));
  assert.equal(partial.find(row => row.id === activeStream.id).text, "合成供应");
  const final = await until(() => record(streaming.id), task => task?.status === "review");
  assert.deepEqual(final.usage[0].counts, { input: 11, output: 3, cacheRead: 2 });
  const delivery = (await h.snapshot()).docs.find(doc => doc.id === final.versions[0]);
  assert.equal(delivery.body, "合成供应商回复。");
  for (const fault of ["sse-error", "sse-truncated"]) {
    condition = fault;
    const started = calls.length;
    const interrupted = await command("message.post", { channel: direct.id, text: "核对流中断 " + fault });
    const task = await until(() => record(interrupted.id), task => task?.status === "failed");
    assert.deepEqual(task.versions, []);
    assert.equal(calls.length - started, 1);
    assert.ok(!JSON.stringify(task).includes(secret));
    if (fault === "sse-error") assert.deepEqual(task.usage[0].counts, { input: 11, output: 3, cacheRead: 2 });
  }
  condition = "sse-hold";
  const cancel = await command("message.post", { channel: direct.id, text: "核对主动停止的流" });
  const cancelTask = await until(() => record(cancel.id), task => task?.status === "running");
  await until(live, rows => rows.some(row => row.id === cancelTask.id));
  await h.command("task.pause", { id: cancelTask.id });
  assert.deepEqual((await record(cancel.id)).versions, []);
  assert.ok(!(await live()).some(row => row.id === cancelTask.id));

  condition = "sse";
  const profiles = (await h.snapshot()).assistants;
  const teamChannel = await h.command("team.create", { name: "托管执行协作群", assistants: [legacy.id, second.id], lead: legacy.id, members: [] });
  const team = (await h.snapshot()).channels.find(room => room.id === teamChannel);
  const teamId = await h.command("team.confirm", {
    channel: teamChannel, draft: "分头核对再汇总", docs: [], expectedRevision: 0, signature: teamSignature(team),
    leadRevision: profiles.find(bot => bot.id === legacy.id).profileRevision, primary: legacy.id, budget: 4, stop: "continue",
    steps: [legacy, second].map(bot => ({ assistant: bot.id, instruction: "用获准资料写一段", docs: [],
      profileRevision: profiles.find(row => row.id === bot.id).profileRevision })),
  });
  const completed = await until(h.snapshot, s => s.channels.find(room => room.id === teamChannel)
    .messages.find(entry => entry.id === teamId)?.teamRun.status === "completed");
  const teamTasks = completed.tasks.filter(t => t.teamOrigin === teamId);
  assert.equal(teamTasks.length, 3);
  assert.equal(teamTasks.find(t => t.teamStep === "summary").modelSelection.modelId, model.modelId);
  assert.ok(teamTasks.every(task => task.versions.length === 1 && task.usage[0].engine === "openai"));

  const quote = "观察保留在正文。";
  const title = "合成批注.md";
  const docId = await h.command("doc.save", { title, body: quote });
  const target = { docId, fileIndex: -1, revision: 1, path: title, text: quote };
  const note = await h.command("annotation.add", { target, scope: "whole", quote, note: "保持观察的原意" });
  await h.command("annotation.dispatch", { target, assignments: [{ note, assistant: legacy.id }] });
  const annotated = await until(h.snapshot, s => s.docs.find(doc => doc.id === docId)?.annotationReviews?.[0]?.feedback);
  const annotationRun = annotated.tasks.find(t => t.annotationReview?.note === note);
  assert.equal(annotationRun.modelSelection.modelId, model.modelId);
  assert.equal(annotationRun.usage[0].engine, "openai");
  assert.equal(annotated.docs.find(doc => doc.id === docId).annotationReviews[0].feedback.status, "unchanged");

  condition = "";
  condition = "quota";
  const limited = await command("message.post", { ...post, text: "发出受控限额测试" });
  const failed = await until(() => record(limited.id), task => task?.status === "failed");
  assert.ok(failed.events.some(event => /限额/.test(event.body)));
  assert.deepEqual(failed.versions, []);
  assert.ok(!JSON.stringify(failed).includes(secret));
  condition = "";
  assert.equal((await h.snapshot()).items.length, 0);
  const protectedFiles = readdirSync(join(h.folder, "model-vault"));
  assert.equal(protectedFiles.length, 1);
  assert.ok(!readFileSync(join(h.folder, "model-vault", protectedFiles[0]), "utf8").includes(secret));
  assert.ok(!readFileSync(join(h.folder, "workspace.json"), "utf8").includes(secret));
  assert.equal((await fetch(h.base + "/api/provider-settings", { method: "POST" })).status, 403);

  stage = "跨空间、降权和停用";
  const another = await h.command("space.create", { name: "隔离空间" });
  const otherSpace = (await (await fetch(h.base + "/api/state")).json()).spaces.find(row => row.id === another);
  assert.deepEqual(otherSpace.modelCatalog, []);
  assert.equal((await command("task.create", { space: another, channel: otherSpace.channels[0].id,
    assistant: otherSpace.assistants[0].id, text: "跨空间", modelSelection: model })).status, 409);
  const pairedOwner = await h.paired("owner");
  await assert.rejects(pairedOwner.command("task.revise", { id: done.id, text: "绕过原设备继续" }), /原设备继续/);
  const memberId = await h.command("member.save", { name: "受控成员", role: "member" });
  const paired = await h.paired(memberId);
  assert.equal((await paired.snapshot()).spaces[0].modelCatalog[0].providerId, model.providerId);
  condition = "sse-hold";
  const started = calls.length;
  const active = await paired.command("task.create", { channel: channel.id, assistant: legacy.id, text: "等候撤权", modelSelection: model });
  await until(() => calls.length, count => count > started);
  await until(live, rows => rows.some(row => row.id === active));
  await h.command("member.save", { id: memberId, name: "受控成员", role: "viewer" });
  const stopped = await until(h.snapshot, s => s.tasks.some(task => task.id === active && task.status === "failed"));
  assert.equal(stopped.tasks.find(task => task.id === active).versions.length, 0);
  assert.ok(!(await live()).some(row => row.id === active));
  assert.deepEqual((await paired.snapshot()).spaces[0].modelCatalog, []);
  condition = "";
  await btn("停用").click();
  await seen(/已停用/);
  assert.equal((await command("message.post", post)).status, 409);
  await btn("启用").click();
  await seen(/已启用/);

  stage = "重启、端点隔离和删除";
  await app.close();
  app = null;
  await h.stop();
  await h.start();
  await startUi();
  await settings();
  await btn("管理").click();
  await seen("凭据已保存");
  const afterRestart = await command("message.post", { ...post, text: "请写一份重启后的核对报告" });
  await until(() => record(afterRestart.id), task => task?.status === "review");
  await btn("返回供应商列表").click();
  await btn("新增供应商").click();
  await dialog().getByLabel("供应商名称").fill("重复地址");
  await dialog().getByLabel("服务地址").fill(endpoint + "/");
  await btn("保存供应商").click();
  await seen(/名称或服务地址已存在/);
  await btn("取消").click();
  await settings();
  await btn("管理").click();
  await btn("编辑配置").click();
  await dialog().getByLabel("服务地址").fill(endpoint + "/other");
  await btn("保存供应商").click();
  await seen("未录入凭据");
  assert.equal((await command("message.post", post)).status, 409);
  await btn("测试连接").click();
  await seen(/连接.*可达.*HTTP 401/);
  assert.ok(calls.some(call => call.path === "/other/models" && !call.auth));
  assert.ok(!calls.some(call => call.path.startsWith("/other/") && call.auth));
  await btn("删除供应商").click();
  await btn("确认删除").click();
  await seen("尚未配置供应商");
  assert.deepEqual((await h.snapshot()).modelCatalog, []);
  assert.equal((await h.snapshot()).assistants.find(row => row.id === legacy.id).engine, legacy.engine);
  console.log("Windows 供应商设置、原生录入、实际请求、限额、降权、重启和端点隔离通过（受控兼容服务）");
} catch (error) {
  throw Error(stage + "：" + error.message, { cause: error });
} finally {
  try { await app?.close(); } finally {
    upstream.closeAllConnections();
    await new Promise(resolve => upstream.close(resolve));
    await h.close();
  }
}
