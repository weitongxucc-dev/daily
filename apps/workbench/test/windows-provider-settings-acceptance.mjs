// #100: Windows Settings and protected storage, with a synthetic loopback upstream.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";
import vaultBridge from "../provider-vault.cjs";
import { modelReferenceFor } from "../public/chat-model-picker.js";

const binary = process.env.MIRADESK_TEST_EXE;
assert.equal(process.platform, "win32", "供应商回归使用 Windows DPAPI");
const shots = process.env.DAILY_PROVIDER_ACCEPTANCE_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const cwd = resolve(fileURLToPath(new URL("..", import.meta.url)));
const synthetic = "fixture-only-" + crypto.randomUUID();
const rotated = "fixture-rotated-" + crypto.randomUUID();
const requested = "model-requested", reported = "model-reported";
const requests = [];
let mode = "ok";
const upstream = createServer(async (req, res) => {
  const send = (status, value = {}) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(value));
  };
  const credential = req.headers.authorization === "Bearer " + synthetic ? "old" :
    req.headers.authorization === "Bearer " + rotated ? "new" : "none";
  const hasSynthetic = credential !== "none";
  requests.push({ path: req.url, hasSynthetic, credential, method: req.method });
  if (req.url === "/v1/models" && !hasSynthetic) return send(401);
  if (!hasSynthetic || mode === "auth") return send(401);
  if (req.url === "/v1/models") return mode === "no-list" ? send(405) : send(200, { data: [{ id: requested }] });
  if (req.url !== "/v1/chat/completions") return send(404);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks));
  if (body.model !== requested || (!body.stream && body.messages?.[0]?.content !== "Reply with READY.")) return send(400);
  if (mode === "quota") return send(429);
  if (mode === "unavailable") return send(503);
  send(200, { model: reported, choices: [{ message: { content: "READY" } }],
    ...(mode !== "unknown-usage" && { usage: { prompt_tokens: 9, completion_tokens: 2 } }) });
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
const endpoint = "http://127.0.0.1:" + upstream.address().port + "/v1";
let h, app, page, stage = "启动 Windows 供应商设置";
const errors = [];
const dialog = () => page.locator("#dialog");
const button = (name) => dialog().getByRole("button", { name, exact: true });
const picker = () => page.locator("#messageModelPicker .model-picker-model");
const choices = () => page.getByRole("dialog", { name: "模型选择" });
const screenshot = async (name) => {
  if (shots && page && !page.isClosed()) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
};
async function launch() {
  app = await _electron.launch({ cwd, executablePath: binary,
    args: [...(binary ? [] : [cwd]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(16000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 940 });
}
async function settings() {
  await page.getByRole("button", { name: "工作空间设置", exact: true }).click();
  await button("模型供应商").click();
}
async function probe() {
  await button("实测模型").click();
  await dialog().getByLabel("具体模型").selectOption(requested);
  await button("发送实测").click();
}
async function openChat(channel) {
  await button("关闭").click();
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator(`#side [data-id="${channel}"]`).first().click();
}
async function selectChatModel(verification) {
  await picker().click();
  const row = choices().locator("[data-model]").filter({ hasText: requested });
  assert.match(await row.innerText(), verification);
  await row.click();
  await choices().getByRole("button", { name: "确认选择", exact: true }).click();
  await choices().waitFor({ state: "hidden" });
}
async function chat(channel, text) {
  const draft = page.locator("#draft");
  await draft.fill(text);
  await draft.press("Enter");
  return (await until(async () => (await h.snapshot()).channels.find(row => row.id === channel)
    ?.messages.find(message => message.body === text && message.authorId === "owner"), Boolean)).id;
}
function sealFixture(value) {
  // Provision only the generated test token into this run's own DPAPI directory, without logging it.
  const script = "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;" +
    "$clear=[Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd());" +
    "try{[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect(" +
    "$clear,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))}finally{[Array]::Clear($clear,0,$clear.Length)}";
  const sealed = spawnSync(join(process.env.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
    { input: value, encoding: "utf8", windowsHide: true });
  assert.ok(sealed.status === 0 && /^[A-Za-z0-9+/]{32,4096}={0,2}$/.test(sealed.stdout), "无法创建合成 DPAPI 凭据");
  return sealed.stdout;
}
async function storeFixtureKey(space, id, value) {
  const bridge = vaultBridge.providerBridgeKey(Buffer.from(readFileSync(join(h.folder, ".island-drop-key"), "utf8"), "hex"));
  const call = async (action, extra = {}) => {
    const response = await fetch(h.base + "/api/provider-settings", { method: "POST",
      headers: { "content-type": "application/json", "x-daily-provider": bridge },
      body: JSON.stringify({ space, id, action, ...extra }) });
    const result = await response.json();
    assert.ok(response.ok, result.error);
    return result.value;
  };
  const { generation } = await call("credential-info");
  await call("credential-store", { generation, cipher: sealFixture(value) });
}
async function checkpoint(lookup) {
  await dialog().getByText(lookup).first().waitFor();
}
try {
  h = await host("provider-settings", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
  const workspace = await h.snapshot();
  assert.ok(Array.isArray((await h.snapshot()).modelCatalog), "候选包尚未接入 #100。未运行供应商设置验收。");
  await launch();
  await settings();
  await button("新增供应商").click();
  await dialog().getByLabel("供应商名称").fill("独立回环供应商");
  await dialog().getByLabel("服务地址").fill(endpoint);
  await dialog().getByLabel("调用授权").selectOption("members");
  await button("保存供应商").click();
  await checkpoint(/未录入凭据/);
  await button("测试连接").click();
  await checkpoint(/连接.*可达.*HTTP 401.*未验证凭据或型号/);
  assert.deepEqual(requests, [{ path: "/v1/models", hasSynthetic: false, credential: "none", method: "GET" }]);
  await screenshot("01-connected-without-credentials");

  stage = "通过隔离宿主的凭据保存入口写入合成 DPAPI 密文";
  const [{ id: providerId }] = JSON.parse(readFileSync(join(h.folder, "workspace.json"), "utf8")).spaces[0].modelProviders;
  await storeFixtureKey(workspace.id, providerId, synthetic);
  await page.reload();
  await settings();
  await button("管理").click();
  await checkpoint(/凭据已保存/);
  await checkpoint(/连接.*未测试/);
  mode = "no-list";
  await button("发现模型").click();
  await checkpoint(/未提供模型列表/);
  await button("手填模型").click();
  await dialog().getByLabel("模型 ID", { exact: true }).fill(requested);
  await button("保存模型").click();
  await checkpoint(requested);
  mode = "ok";
  await button("发现模型").click();
  await checkpoint(/模型枚举.*通过/);
  await checkpoint(/模型实测.*未测试/);
  assert.equal((await h.snapshot()).modelCatalog[0].verification, "untested");
  await probe();
  await checkpoint(/模型实测.*通过.*配置 model-requested.*实际 model-reported.*输入 9.*输出 2/);
  await screenshot("02-requested-reported-usage");

  stage = "区分鉴权、限额、不可用和未知用量";
  for (const [next, receipt] of [["auth", /模型实测.*鉴权失败/], ["quota", /模型实测.*限额/],
    ["unavailable", /模型实测.*不可用/], ["unknown-usage", /模型实测.*输入 未知.*输出 未知/]]) {
    mode = next;
    await probe();
    await checkpoint(receipt);
  }
  await screenshot("03-usage-unknown");
  const viewer = await h.command("member.save", { name: "验收访客", role: "viewer" });
  const member = await h.command("member.save", { name: "验收协作者", role: "member" });
  const memberView = await (await h.paired(member)).snapshot();
  const viewerView = await (await h.paired(viewer)).snapshot();
  assert.equal(memberView.spaces[0].modelCatalog.length, 1);
  assert.equal(viewerView.spaces[0].modelCatalog.length, 0);
  for (const view of [memberView, viewerView, await h.snapshot()])
    assert.ok(!JSON.stringify(view).includes(synthetic) && !JSON.stringify(view).includes(rotated));

  stage = "换 Key 清除检查，旧失败不重试，新选择才用新密钥";
  const channel = workspace.channels.find(room => room.assistantId === workspace.assistants[0].id);
  const oldChoice = modelReferenceFor((await h.snapshot()).modelCatalog[0]);
  await openChat(channel.id);
  await selectChatModel(/上次实测通过/);
  mode = "auth";
  const origin = await chat(channel.id, "请写一段隔离模型验收说明");
  const oldTask = await until(async () => (await h.snapshot()).tasks.find(task => task.origin === origin), task => task?.status === "failed");
  assert.equal(oldTask.modelSelection.sourceRevision, oldChoice.sourceRevision);
  await storeFixtureKey(workspace.id, providerId, rotated);
  await page.reload();
  await settings();
  await button("管理").click();
  for (const title of ["连接", "模型枚举", "模型实测"]) await checkpoint(new RegExp(title + ".*未测试"));
  const afterKey = (await h.snapshot()).modelCatalog[0];
  assert.equal(afterKey.modelId, requested);
  assert.equal(afterKey.verification, "untested");
  assert.notEqual(afterKey.sourceRevision, oldChoice.sourceRevision);
  const before = requests.length;
  await assert.rejects(h.command("task.resume", { id: oldTask.id }), /在新消息中重新选择/);
  await assert.rejects(h.command("message.post", { channel: channel.id, text: "旧选择不得发送", modelSelection: oldChoice }), /重新选择/);
  const requestsUsingStaleChoice = requests.length - before;
  assert.equal(requestsUsingStaleChoice, 0);
  await screenshot("04-key-changed-unverified");
  await openChat(channel.id);
  assert.match(await picker().getAttribute("aria-description"), /凭据已变更.*重新选择/);
  await screenshot("05-chat-choice-stale");
  await selectChatModel(/未实测/);
  mode = "ok";
  const next = await chat(channel.id, "请重新写一段隔离模型验收说明");
  const newTask = await until(async () => (await h.snapshot()).tasks.find(task => task.origin === next),
    task => task?.status === "ready" && task.replyMessage);
  assert.equal(newTask.modelSelection.sourceRevision, afterKey.sourceRevision);
  const reselected = requests.slice(before);
  assert.deepEqual(reselected, [{ path: "/v1/chat/completions", hasSynthetic: true, credential: "new", method: "POST" }]);
  assert.equal((await h.snapshot()).tasks.find(task => task.id === oldTask.id).epoch, oldTask.epoch);

  stage = "停用与更换端点不沿用凭据";
  await settings();
  await button("管理").click();
  await button("停用").click();
  await checkpoint(/已停用/);
  assert.equal((await h.snapshot()).modelCatalog[0].available, false);
  await button("启用").click();
  await checkpoint(/已启用/);
  await button("编辑配置").click();
  await dialog().getByLabel("服务地址").fill(endpoint + "/moved");
  await button("保存供应商").click();
  await checkpoint(/未录入凭据/);
  await button("测试连接").click();
  await checkpoint(/连接.*可达.*HTTP 401/);
  assert.deepEqual((await h.snapshot()).modelCatalog, []);
  assert.equal(await button("实测模型").count(), 0);
  assert.ok(requests.some((call) => call.path === "/v1/moved/models" && !call.hasSynthetic));
  assert.ok(!requests.some((call) => call.path.startsWith("/v1/moved/") && call.hasSynthetic));
  await screenshot("06-endpoint-changed");
  await button("删除供应商").click();
  await button("确认删除").click();
  await checkpoint(/尚未配置供应商/);
  assert.deepEqual((await h.snapshot()).modelCatalog, []);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ packaged: Boolean(binary), upstream: "synthetic loopback HTTP", requests: requests.length,
    credential: "synthetic DPAPI through protected store", endpointReset: true, oldRetryBlocked: oldTask.id, sentAfterReselect: next,
    requestsUsingStaleChoice, requestsAfterReselect: reselected.length, requested, reported, shots }));
} catch (error) {
  await screenshot("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  if (app) await app.close();
  if (h) await h.close();
  await new Promise((resolve) => upstream.close(resolve));
}
