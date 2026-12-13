// Windows portable UI test. The host is real; its provider protocol is exercised with fixtures.
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { rename } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { _electron, chromium } from "playwright-core";
import { initial, runCommand } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { openMessageSource, workbenchWindow } from "./main-window.mjs";
import { fixtureTLS, until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
assert.ok(binary && process.platform === "win32", "请指定 Windows 便携版 Daily.exe");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "daily-model-picker-"));
const folder = join(root, "host");
const shots = process.env.DAILY_MODEL_PICKER_SHOTS;
const onlyScience = process.env.DAILY_MODEL_SCIENCE_ONLY === "1";
mkdirSync(folder);
if (shots) mkdirSync(shots, { recursive: true });
const state = initial(), space = state.spaces[0], [research, writer] = space.assistants;
synchronizePrivacy(space);
const privateWriter = space.channels.find(r => r.assistantId === writer.id).id;
const privateResearch = space.channels.find(r => r.assistantId === research.id).id;
for (let number = 1; number <= 22; number++)
  runCommand(state, "message.send", { space: space.id, channel: privateWriter, text: "滚动回归 · " + number });
writeFileSync(join(folder, "workspace.json"), JSON.stringify(state));
const atlasA = { providerId: "example-a", providerName: "示例甲", engine: "openai", modelId: "atlas-a",
  displayName: "Atlas", efforts: ["high"], sources: ["provider"] };
const atlasB = { providerId: "example-b", providerName: "示例乙", engine: "openai", modelId: "atlas-b",
  displayName: "Atlas", efforts: [], sources: [] };
const rows = [atlasA, atlasB];
const choiceA = { providerId: atlasA.providerId, engine: atlasA.engine, modelId: atlasA.modelId,
  effort: "high", source: "provider" };
const choiceB = { providerId: atlasB.providerId, engine: atlasB.engine, modelId: atlasB.modelId };
let settings = { rows: [], spaceId: space.id };
async function configure(changes) {
  settings = { ...settings, ...changes };
  const scratch = join(folder, "catalog-next.json");
  writeFileSync(scratch, JSON.stringify(settings));
  const path = join(folder, "catalog-fixture.json");
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(scratch, path);
      return;
    } catch (error) {
      if (attempt === 10 || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
      // Windows can briefly hold the file open while the fixture reads it.
      await delay(25);
    }
  }
}
await configure({});
const tls = await fixtureTLS(root);
const reserve = net.createServer();
reserve.listen(0, "127.0.0.1");
await once(reserve, "listening");
const port = reserve.address().port;
await new Promise(resolve => reserve.close(resolve));
const base = "http://127.0.0.1:" + port, paired = "https://127.0.0.1:" + tls.port;
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  !/^(DAILY_WORKBENCH_|MIRADESK_|ANTHROPIC_|CLAUDE_(CONFIG|CODE)|CODEX_|OPENAI_|KIMI_|MOONSHOT_|ELECTRON_RUN_AS_NODE)/i.test(name)));
Object.assign(env, { DAILY_WORKBENCH_DATA: folder, DAILY_WORKBENCH_PORT: String(port),
  DAILY_WORKBENCH_LAN_IP: "127.0.0.1", DAILY_WORKBENCH_LAN_PORT: String(tls.port),
  DAILY_WORKBENCH_TLS_CERT: tls.cert, DAILY_WORKBENCH_TLS_KEY: tls.key });
const json = async (path, body) => {
  const send = () => fetch(base + path, body && {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  let response;
  try { response = await send(); }
  catch (error) {
    if (error.cause?.code !== "ECONNRESET") throw error;
    // After restarting the isolated host, an idle socket from the prior host can still be in the pool.
    response = await send();
  }
  return { status: response.status, data: await response.json() };
};
const packet = (op, params) => ({ requestId: crypto.randomUUID(), op, params: { space: space.id, ...params } });
async function cmd(op, params) {
  const result = await json("/api/command", packet(op, params));
  assert.equal(result.status, 200, result.data.error);
  return result.data.id;
}
const snapshot = async () => (await json("/api/state")).data.spaces.find(item => item.id === space.id);
const calls = () => {
  const path = join(folder, "model-calls.jsonl");
  return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").map(JSON.parse) : [];
};
let host, app, browser, page;
let stage = "空白配置";
const errors = [];
const byName = (scope, name) => scope.getByRole("button", { name, exact: true });
const popup = () => page.getByRole("dialog", { name: "模型选择" });
const main = () => page.locator("#main");
const dialog = () => page.locator("#dialog");
const draft = () => page.locator("#draft");
const shot = async (name, target = page) => {
  if (shots) await target.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
};
async function start() {
  host = spawn(process.execPath, ["test/chat-model-host-fixture.mjs", join(dirname(binary), "resources/app/host.mjs")],
    { cwd, env, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  host.stderr.on("data", data => process.stderr.write(data));
  await until(async () => {
    try { return (await json("/api/health")).data.app; } catch { return null; }
  }, value => value === "daily-workbench");
}
async function stop() {
  if (host && host.exitCode === null) {
    const done = once(host, "exit");
    host.kill();
    await done;
  }
  host = undefined;
}
async function launch() {
  app = await _electron.launch({ cwd, executablePath: binary, env,
    args: ["--disable-gpu", "--user-data-dir=" + join(root, "desktop")] });
  page = await workbenchWindow(app, base);
  page.setDefaultTimeout(11000);
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1450, height: 920 });
}
async function room(id, target = page) {
  await target.locator('#rail [data-id="chat"]').click();
  await target.locator('#side [data-id="' + id + '"]').first().click();
}
async function select(scope, provider, keyboard = false, bot) {
  await scope.click();
  if (bot) await popup().getByLabel("选择设置模型的助手").selectOption(bot);
  await popup().getByLabel("搜索模型").fill(provider);
  const row = popup().getByRole("button", { name: new RegExp("Atlas.*" + provider) });
  if (keyboard) {
    await page.keyboard.press("ArrowDown");
    assert.equal(await row.evaluate(button => document.activeElement === button), true);
    await page.keyboard.press("Enter");
  } else await row.click();
  if (provider === atlasA.providerName) {
    assert.deepEqual(await popup().getByLabel("推理强度").locator("option").allTextContents(), ["供应商默认", "高"]);
    await popup().getByLabel("推理强度").selectOption("high");
    await popup().getByLabel("费用来源").selectOption({ label: "供应商计费" });
  } else {
    assert.equal(await popup().getByLabel("推理强度").count(), 0);
    assert.equal(await popup().getByLabel("费用来源").count(), 0);
  }
  await byName(popup(), "确认选择").click();
  await popup().waitFor({ state: "hidden" });
}
const composerPicker = () => page.locator("#messageModelPicker .model-picker-model");
const requestFor = op => page.waitForRequest(req => req.url().endsWith("/api/command") && req.postDataJSON()?.op === op);
const ownMessage = async (channel, value) => until(async () =>
  (await snapshot()).channels.find(row => row.id === channel).messages.find(row => row.body === value && row.authorId === "owner"), Boolean);
const taskFor = id => until(async () => (await snapshot()).tasks.find(row => row.origin === id && row.assistant === writer.id), Boolean);
const rowPicker = id => dialog().locator('[data-participant="' + id + '"] .model-picker-trigger');
let member, group, earlier = {}, spaceEvidence;
try {
  if (onlyScience) await configure({ rows });
  await start();
  await launch();
  if (!onlyScience) {
    await room(privateWriter);
    await composerPicker().click();
    await byName(popup(), "打开供应商设置").waitFor();
    await shot("01-no-model");
    await byName(popup(), "打开供应商设置").click();
    await dialog().getByRole("heading", { name: "模型供应商", exact: true }).waitFor();
    await byName(dialog(), "新增供应商").waitFor();
    await page.keyboard.press("Escape");

    stage = "助手默认模型与键盘选择";
    await configure({ rows });
    await page.reload();
    await page.locator('#rail [data-id="members"]').click();
    await page.locator('#side [data-act="market.assistant"][data-id="' + writer.id + '"]').first().click();
    await byName(main(), "编辑助手").click();
    await select(dialog().getByRole("button", { name: "选择助手默认模型" }), atlasA.providerName, true);
    const saved = requestFor("assistant.save");
    await byName(dialog(), "保存").click();
    assert.deepEqual((await saved).postDataJSON().params.modelSelection, choiceA);
    await until(snapshot, s => s.assistants.some(bot => bot.id === writer.id && bot.modelSelection?.providerId === atlasA.providerId));

    stage = "私信临时覆盖、发送和队列";
    await room(privateWriter);
    assert.match(await composerPicker().innerText(), /示例甲/);
    assert.equal(await page.locator("#messageModelPicker button").count(), 3);
    await page.getByRole("button", { name: "推理强度 · 高", exact: true }).click();
    await popup().getByLabel("推理强度").waitFor();
    assert.equal(await popup().locator('[aria-pressed=true] .model-picker-check').textContent(), "✓");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "执行引擎 · 直连 API", exact: true }).click();
    await popup().getByText(/助手默认引擎.*本机/).waitFor();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 720, height: 740 });
    await composerPicker().click();
    await popup().getByLabel("搜索模型").fill("Atlas");
    assert.equal(await popup().getByRole("button", { name: /Atlas.*示例/ }).count(), 2);
    const bounds = await popup().boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 720 && bounds.y >= 0 && bounds.y + bounds.height <= 740);
    await shot("02-narrow-keyboard");
    await page.keyboard.press("Escape");
    await popup().waitFor({ state: "hidden" });
    assert.equal(await composerPicker().evaluate(button => document.activeElement === button), true);
    await page.setViewportSize({ width: 1450, height: 920 });
    await select(composerPicker(), atlasB.providerName);
    await room(privateResearch);
    assert.doesNotMatch(await composerPicker().innerText(), /示例乙/);
    await room(privateWriter);
    assert.match(await composerPicker().innerText(), /示例乙/);
    await configure({ hold: true });
    const initialText = "请写一封测试活动通知。";
    await draft().fill(initialText);
    const posted = requestFor("message.post");
    await draft().press("Enter");
    assert.deepEqual((await posted).postDataJSON().params.modelSelection, choiceB);
    const initialMessage = await ownMessage(privateWriter, initialText);
    const task = await taskFor(initialMessage.id);
    await until(calls, entries => entries.some(entry => entry.task === task.id));
    assert.deepEqual((await taskFor(initialMessage.id)).modelSelection, choiceB);
    await openMessageSource(page, main().locator("#msg-" + initialMessage.id));
    const session = () => page.locator("#sessionModelPicker button");
    await select(session(), atlasA.providerName);
    const queued = requestFor("session.enqueue");
    await main().locator("#note").fill("补充第一条队列内容。");
    await byName(main(), "提交补充").click();
    assert.deepEqual((await queued).postDataJSON().params.modelSelection, choiceA);
    await until(async () => (await taskFor(initialMessage.id)).followups, value => value.length === 1);
    await select(session(), atlasB.providerName);
    assert.deepEqual((await taskFor(initialMessage.id)).followups[0].modelSelection, choiceA);
    await shot("03-frozen-queue");
    await main().locator("#note").fill("应取消的队列内容。");
    await byName(main(), "提交补充").click();
    await until(async () => (await taskFor(initialMessage.id)).followups, value => value.length === 2);
    const recalled = (await taskFor(initialMessage.id)).followups[1];
    await main().locator('[data-act="session-recall"][data-id="' + recalled.id + '"]').click();
    await page.waitForFunction(() => document.querySelector("#note")?.value.includes("应取消"));
    assert.equal((await taskFor(initialMessage.id)).followups.length, 1);

    stage = "重启后的偏好与队列，过期选择拒绝";
    await app.close();
    app = undefined;
    await stop();
    await configure({ hold: false });
    await start();
    await launch();
    await room(privateWriter);
    assert.match(await composerPicker().innerText(), /示例乙/);
    assert.deepEqual((await taskFor(initialMessage.id)).followups[0].modelSelection, choiceA);
    const resumed = requestFor("task.resume");
    await openMessageSource(page, main().locator("#msg-" + initialMessage.id));
    await byName(main(), "继续执行").click();
    await resumed;
    await until(async () => (await taskFor(initialMessage.id)).versions, versions => versions.length === 2);
    const consumed = calls().filter(entry => entry.task === task.id);
    assert.deepEqual(consumed.map(entry => entry.providerId), [atlasB.providerId, atlasB.providerId, atlasA.providerId]);
    assert.equal(consumed.at(-1).source, "provider");
    await cmd("session.holdQueue", { id: task.id, hold: true });
    await page.reload();
    await room(privateWriter);
    await openMessageSource(page, main().locator("#msg-" + initialMessage.id));
    await main().locator("#note").fill("供应商停用前先排队。");
    await byName(main(), "提交补充").click();
    const pendingRevoke = await until(async () => (await taskFor(initialMessage.id)).followups[0], Boolean);
    assert.deepEqual(pendingRevoke.modelSelection, choiceB);
    await configure({ disabled: [atlasB.providerId] });
    await byName(main(), "恢复队列").click();
    await until(() => taskFor(initialMessage.id), entry => entry.status === "failed");
    assert.equal(calls().length, consumed.length);
    await room(privateWriter);
    await page.reload();
    assert.match(await composerPicker().innerText(), /不可用/);
    await composerPicker().click();
    await popup().getByText("测试供应商已停用", { exact: true }).waitFor();
    await shot("04-revoked-choice");
    await page.keyboard.press("Escape");
    const rejectedText = "请写一封已失效模型的通知。";
    await draft().fill(rejectedText);
    const denied = page.waitForResponse(response => response.url().endsWith("/api/command") &&
      response.request().postDataJSON()?.params.text === rejectedText);
    await draft().press("Enter");
    assert.equal((await denied).status(), 403);
    assert.equal(await draft().inputValue(), rejectedText);
    assert.equal(calls().length, consumed.length);
    assert.ok(!(await snapshot()).channels.find(row => row.id === privateWriter).messages.some(row => row.body === rejectedText));
    await composerPicker().click();
    await byName(popup(), "恢复助手默认").click();
    assert.match(await composerPicker().innerText(), /示例甲/);
    await configure({ disabled: [] });

    stage = "同一私信内的两个独立话题";
    const topicA = await cmd("message.send", { channel: privateWriter, text: "话题甲的原消息。" });
    const topicB = await cmd("message.send", { channel: privateWriter, text: "话题乙的原消息。" });
    await page.reload();
    const openTopic = async id => {
      const entry = main().locator("#msg-" + id);
      await entry.hover();
      await entry.getByRole("button", { name: "在话题中回复", exact: true }).click();
      await page.locator("#threadModelPicker .model-picker-model").waitFor();
    };
    const topicPicker = () => page.locator("#threadModelPicker .model-picker-model");
    await openTopic(topicA);
    await select(topicPicker(), atlasB.providerName);
    await openTopic(topicB);
    assert.match(await topicPicker().innerText(), /示例甲/);
    await openTopic(topicA);
    assert.match(await topicPicker().innerText(), /示例乙/);
    assert.match(await composerPicker().innerText(), /示例甲/);
    const topicRequest = requestFor("message.post");
    const topicText = "请为这个话题写一句介绍。";
    await page.locator("#threadReply").fill(topicText);
    await byName(page.locator("#threadForm"), "回复").click();
    assert.deepEqual((await topicRequest).postDataJSON().params.modelSelection, choiceB);
    const topicReply = await ownMessage(privateWriter, topicText);
    assert.equal(topicReply.reply, topicA);
    assert.deepEqual((await taskFor(topicReply.id)).modelSelection, choiceB);

    stage = "另一个工作空间";
    const otherSpaceId = await cmd("space.create", { name: "安装自检" });
    const duplicateSpaceId = await cmd("space.create", { name: "安装自检" });
    await cmd("member.save", { space: otherSpaceId, name: "隔离成员", role: "member" });
    const allSpaces = (await json("/api/state")).data.spaces;
    const otherSpace = allSpaces.find(item => item.id === otherSpaceId);
    const otherWriter = otherSpace.assistants.find(item => item.name === writer.name);
    const otherRoom = otherSpace.channels.find(item => item.assistantId === otherWriter.id).id;
    const spaceAnchor = () => byName(page, "切换工作空间");
    const spaceMenu = () => page.getByRole("dialog", { name: "工作空间", exact: true });
    const spaceRow = id => spaceMenu().locator('.space-menu-results [data-space-id="' + id + '"]').last();
    const selectSpace = async id => {
      await spaceAnchor().click();
      await spaceRow(id).click();
      await spaceMenu().waitFor({ state: "hidden" });
    };
    await page.reload();
    await room(privateWriter);
    await draft().fill("甲空间留下的草稿");
    const timeline = () => main().locator(".timeline");
    await timeline().evaluate(el => el.scrollTop = 120);
    await page.waitForFunction(() => Object.keys(localStorage)
      .some(key => key.startsWith("daily.workspace-view:") && key.includes(":scroll:") && localStorage.getItem(key) === "120"));
    await spaceAnchor().click();
    await spaceMenu().getByText("所有空间（3）", { exact: true }).waitFor();
    assert.equal(await page.locator("dialog[open]").count(), 0);
    await byName(spaceMenu(), "＋ 新建空间").click();
    await dialog().getByRole("heading", { name: "新建空间" }).waitFor();
    await page.keyboard.press("Escape");
    await spaceAnchor().click();
    await spaceMenu().getByLabel("搜索空间").fill("安装自检");
    assert.match(await spaceRow(otherSpaceId).innerText(), /本机宿主.*协作空间/);
    assert.match(await spaceRow(duplicateSpaceId).innerText(), /本机宿主.*本机空间/);
    await shot("09-space-same-name");
    await page.keyboard.press("ArrowDown");
    assert.equal(await spaceRow(otherSpaceId).evaluate(row => document.activeElement === row), true);
    await page.keyboard.press("Enter");
    await spaceMenu().waitFor({state: "hidden"});
    assert.equal(await spaceAnchor().evaluate(btn => document.activeElement === btn), true);
    await room(otherRoom);
    assert.equal(await draft().inputValue(), "");
    await draft().fill("乙空间留下的草稿");
    await app.close();
    app = undefined;
    await launch();
    assert.equal(await draft().inputValue(), "乙空间留下的草稿");
    assert.doesNotMatch(await composerPicker().innerText(), /示例甲|示例乙/);
    await composerPicker().click();
    await byName(popup(), "打开供应商设置").waitFor();
    await page.keyboard.press("Escape");
    await selectSpace(space.id);
    assert.equal(await draft().inputValue(), "甲空间留下的草稿");
    assert.equal(await timeline().evaluate(el => el.scrollTop), 120);
    assert.match(await composerPicker().innerText(), /示例甲/);
    await page.setViewportSize({ width: 680, height: 740 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith("http://")).webContents.setZoomFactor(1.25));
    await spaceAnchor().click();
    const spaceBounds = await spaceMenu().boundingBox();
    assert.ok(spaceBounds.x >= 8 && spaceBounds.x + spaceBounds.width <= 672);
    await shot("10-space-narrow-125");
    await page.keyboard.press("Escape");
    await spaceMenu().waitFor({ state: "hidden" });
    await spaceAnchor().click();
    await page.locator("#main").click({ position: { x: 430, y: 100 } });
    await spaceMenu().waitFor({ state: "hidden" });
    await spaceAnchor().click();
    await byName(spaceMenu(), "版本信息").click();
    await dialog().getByText(/Daily 宿主/).waitFor();
    await page.keyboard.press("Escape");
    spaceEvidence = { original: space.id, collaboration: otherSpaceId, sameName: duplicateSpaceId };
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith("http://")).webContents.setZoomFactor(1));
    await page.setViewportSize({ width: 1450, height: 920 });
    await stop();
    await spaceAnchor().click();
    await spaceMenu().getByText(/连接中断/).first().waitFor();
    await spaceRow(otherSpaceId).click();
    await page.locator("#toast").filter({ hasText: /fetch|宿主连接/i }).waitFor();
    assert.equal(await draft().inputValue(), "甲空间留下的草稿");
    await shot("12-host-offline");
    await page.keyboard.press("Escape");
    await start();
    await spaceAnchor().click();
    await spaceMenu().getByText(/已连接/).first().waitFor();
    await page.keyboard.press("Escape");

    stage = "两个助手分工、部分失败和取消";
    member = await cmd("member.save", { name: "测试成员", role: "member" });
    group = await cmd("team.create", { name: "模型选择协作群", assistants: [writer.id, research.id],
      lead: writer.id, members: [member] });
    await room(group);
    await page.getByLabel("正在为哪位助手选模型").selectOption(research.id);
    assert.match(await composerPicker().getAttribute("aria-label"), new RegExp(research.name));
    await select(composerPicker(), atlasB.providerName, false, research.id);
    await composerPicker().click();
    await popup().getByLabel("选择设置模型的助手").selectOption(research.id);
    await popup().getByText("当前使用 · Atlas · 示例乙", { exact: true }).waitFor();
    await shot("05-group-composer");
    await page.keyboard.press("Escape");
    const teamText = "写活动通知，同时请研究助手核对报名规则，分别给出结果。";
    await draft().fill(teamText);
    await byName(main(), "安排分工").click();
    await dialog().locator('[data-participant="' + writer.id + '"] [name=join]').check();
    await select(rowPicker(writer.id), atlasB.providerName);
    await byName(dialog(), "取消").click();
    assert.ok(!(await snapshot()).channels.find(row => row.id === group).messages.some(row => row.body === teamText));
    await byName(main(), "安排分工").click();
    for (const row of await dialog().locator("[data-participant]").all()) await row.locator("[name=join]").check();
    assert.match(await rowPicker(writer.id).innerText(), /示例甲/);
    assert.match(await rowPicker(research.id).innerText(), /示例乙/);
    await select(rowPicker(writer.id), atlasA.providerName);
    await select(rowPicker(research.id), atlasB.providerName);
    await shot("05-group-models");
    await configure({ fail: [atlasB.providerId] });
    const confirmation = requestFor("team.confirm");
    await byName(dialog(), "发送并开始协作").click();
    assert.deepEqual((await confirmation).postDataJSON().params.modelSelections,
      { [writer.id]: choiceA, [research.id]: choiceB });
    const issued = await ownMessage(group, teamText);
    const progress = () => main().locator("#msg-" + issued.id).getByRole("region", { name: "协作进度" });
    await progress().locator("details > summary").click();
    await progress().getByRole("button", { name: "重试" + research.name }).waitFor();
    const getRun = async () => (await ownMessage(group, teamText)).teamRun;
    const partial = await getRun();
    assert.deepEqual(partial.steps.map(item => item.modelSelection.providerId), [atlasA.providerId, atlasB.providerId]);
    assert.ok(partial.steps.some(item => item.status === "failed"));
    await shot("06-partial-failure");
    await configure({ fail: [] });
    await progress().getByRole("button", { name: "重试" + research.name }).click();
    await until(getRun, run => run.status === "completed");
    assert.deepEqual(calls().filter(entry => entry.origin === issued.id && entry.assistant === research.id)
      .map(entry => entry.providerId), [atlasB.providerId, atlasB.providerId]);
    earlier = { privateTask: task.id, groupMessage: issued.id, queuedProvider: atlasA.providerId, canceled: recalled.id, revoked: 403 };
  } else {
    await cmd("assistant.save", { id: writer.id, name: writer.name, role: writer.role, engine: writer.engine,
      modelSelection: choiceA });
    member = await cmd("member.save", { name: "测试成员", role: "member" });
    group = await cmd("team.create", { name: "《科学的春天》", assistants: [writer.id, research.id],
      lead: writer.id, members: [member] });
    await page.reload();
    await room(group);
    await select(composerPicker(), atlasB.providerName, false, research.id);
  }

  stage = "《科学的春天》按助手流式显示、停止和批注";
  async function writingRun(text) {
    await configure({ streamPhase: 1 });
    await draft().fill(text);
    await byName(main(), "安排分工").click();
    for (const row of await dialog().locator("[data-participant]").all()) await row.locator("[name=join]").check();
    assert.match(await rowPicker(writer.id).innerText(), /示例甲/);
    assert.match(await rowPicker(research.id).innerText(), /示例乙/);
    await dialog().locator(".team-advanced summary").click();
    await dialog().locator("[name=summaryAssistant]").selectOption(writer.id);
    await byName(dialog(), "发送并开始协作").click();
    const origin = await ownMessage(group, text);
    const card = main().locator("#msg-" + origin.id);
    const tasks = await until(async () => (await snapshot()).tasks.filter(task =>
      task.teamOrigin === origin.id && task.teamStep !== "summary" && task.replyMessage),
      rows => rows.some(task => task.assistant === writer.id) && rows.some(task => task.assistant === research.id));
    const reply = assistant => main().locator("#msg-" + tasks.find(task => task.assistant === assistant).replyMessage);
    const writing = reply(writer.id);
    const reviewing = reply(research.id);
    await writing.locator(".answer-stream").getByText("写作助手看见了窗边的嫩叶。", { exact: true }).waitFor();
    await reviewing.locator(".answer-stream").getByText("研究助手核对了原始记录。", { exact: true }).waitFor();
    return { origin, card, writing, reviewing };
  }
  const rehearsal = await writingRun("先试写《科学的春天》，写作与研究各给一段。");
  assert.equal(await byName(rehearsal.card, "停止协作").isVisible(), false);
  await rehearsal.card.locator(".team-status details > summary").click();
  await byName(rehearsal.card, "停止协作").click();
  await byName(dialog(), "确认停止协作").click();
  await rehearsal.card.getByText("已取消", { exact: true }).waitFor();
  for (const reply of [rehearsal.writing, rehearsal.reviewing]) {
    await reply.getByText("已停止", { exact: true }).waitFor();
    assert.equal(await reply.locator(".answer-stream").count(), 0);
  }
  const canceled = await ownMessage(group, rehearsal.origin.body);
  assert.ok(canceled.teamRun.steps.every(step => !step.result));

  const story = await writingRun("完成《科学的春天》，写作助手成文，研究助手核对观察。");
  await story.card.locator(".team-status details > summary").click();
  const trace = story.card.locator('[data-team-step="' + writer.id + '"]');
  const liveTask = (await snapshot()).tasks.find(task => task.teamOrigin === story.origin.id && task.assistant === writer.id);
  await trace.locator('[data-act="trace.open"][data-id="task:' + liveTask.id + ':' + liveTask.epoch + '"]').waitFor();
  await configure({ streamPhase: 2 });
  const writingDelta = story.writing.locator(".answer-stream").getByText("接着记录了一周的变化。", { exact: true });
  const reviewingDelta = story.reviewing.locator(".answer-stream").getByText("再区分观察事实与猜想。", { exact: true });
  await writingDelta.waitFor();
  await reviewingDelta.waitFor();
  await shot("07a-science-process");
  await story.card.locator(".team-status details > summary").click();
  const latest = byName(main(), "回到最新");
  if (await latest.isVisible()) await latest.click();
  for (const delta of [writingDelta, reviewingDelta]) {
    assert.equal(await delta.evaluate(node => {
      const text = node.getBoundingClientRect(), viewport = node.closest(".timeline").getBoundingClientRect();
      return text.top >= viewport.top && text.bottom <= viewport.bottom;
    }), true);
  }
  await shot("07-science-streaming");
  await configure({ streamPhase: 3 });
  const summary = await until(async () => (await snapshot()).channels.find(row => row.id === group)
    .messages.find(row => row.teamSummary && row.reply === story.origin.id), Boolean);
  for (const reply of [story.writing, story.reviewing]) {
    await reply.locator(".team-draft > summary").waitFor();
    assert.equal(await reply.locator(".answer-stream").count(), 0);
  }
  const report = main().locator("#msg-" + summary.id);
  await byName(report, "回原话题").click();
  const topic = page.locator('.threadpane[data-root="' + story.origin.id + '"]');
  await topic.waitFor();
  await topic.locator('[data-act="doc"][data-id="' + summary.artifact + '"][data-file-index]').click();
  const reader = page.locator("#readerDock");
  await reader.locator("#documentPreview").getByText("科学始于留心，春天从窗边的嫩叶开始。", { exact: true }).waitFor();
  await byName(reader, "文档批注").click();
  const notes = reader.getByRole("region", { name: "文档批注" });
  await byName(notes, "添加全文批注").click();
  await notes.getByRole("textbox", { name: "批注意见" }).fill("把观察和猜想分开写。");
  await byName(notes, "保存意见").click();
  await notes.getByText("把观察和猜想分开写。", { exact: true }).waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await shot("08-science-annotation");
  await configure({ streamPhase: undefined });

  stage = "配对降权";
  const invite = await json("/api/pairing", { space: space.id, member });
  assert.equal(invite.status, 200);
  browser = await chromium.launch({ channel: "chrome" });
  const guest = await browser.newPage({ ignoreHTTPSErrors: true });
  await guest.goto(paired + "/pair");
  await guest.locator('[name="code"]').fill(invite.data.code);
  await byName(guest, "连接").click();
  await room(group, guest);
  const guestPicker = guest.locator("#messageModelPicker .model-picker-model");
  const guestPopup = guest.getByRole("dialog", { name: "模型选择" });
  await guestPicker.click();
  await guestPopup.getByLabel("搜索模型").fill(atlasB.providerName);
  await guestPopup.getByRole("button", { name: /Atlas.*示例乙/ }).click();
  await byName(guestPopup, "确认选择").click();
  await guest.reload();
  await guest.waitForFunction(() => document.querySelector("#messageModelPicker .model-picker-model")?.textContent.includes("示例乙"));
  await guestPicker.click();
  await cmd("member.save", { id: member, name: "测试成员", role: "viewer" });
  await guestPopup.waitFor({ state: "hidden" });
  assert.equal(await guest.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("daily.chat-model:")).length), 0);
  await room(group, guest);
  await guest.getByText("当前以访客身份浏览空间。").waitFor();
  await byName(guest, "切换工作空间").click();
  const guestSpaces = guest.getByRole("dialog", { name: "工作空间", exact: true });
  await guestSpaces.getByText(/只读访客/).waitFor();
  await guestSpaces.getByText("所有空间（1）", { exact: true }).waitFor();
  assert.equal(await byName(guestSpaces, "＋ 新建空间").count(), 0);
  await shot("11-space-readonly-paired", guest);
  await guest.keyboard.press("Escape");
  assert.equal(await guest.locator("#messageModelPicker .model-picker-model").count(), 0);
  const peer = await guest.evaluate(async () => (await (await fetch("/api/state")).json()));
  assert.equal(peer.actorRole, "viewer");
  assert.equal(peer.spaces[0].modelCatalog.length, 0);
  const write = await guest.evaluate(async body => (await fetch("/api/command", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  })).status, packet("message.post", { channel: group, text: "不允许的模型发送", modelSelections: { [writer.id]: choiceA } }));
  assert.equal(write, 403);
  assert.equal(((await snapshot()).items || []).length, 0);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ packaged: true, execution: "local model protocol fixture", ...earlier,
    spaces: spaceEvidence, scienceTopic: story.origin.id, scienceDocument: summary.artifact, guestWrite: write,
    calls: calls().length, items: 0, shots }));
} catch (error) {
  if (page && !page.isClosed()) await shot("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await browser?.close(); } finally {
    try { await app?.close(); } finally {
      await stop();
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}
