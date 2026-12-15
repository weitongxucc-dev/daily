import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { signInvite } from "../license.mjs";
import { excelWorkbook } from "../public/office-export.js";
import { workbenchWindow } from "./main-window.mjs";
import { until } from "./network-fixture.mjs";

assert.equal(process.platform, "win32");
const root = fileURLToPath(new URL("../", import.meta.url));
const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const packedHost = binary && join(dirname(binary), "resources", "app", "host.mjs");
const shots = process.env.DAILY_FIRST_ROUTINE_SHOTS;
const python = execFileSync("where.exe", ["python.exe"], { encoding: "utf8", windowsHide: true })
  .trim().split(/\r?\n/).find(path => !/\\WindowsApps\\/i.test(path));
assert.ok(python, "Excel 原件验收需要可在 PATH 找到的 Python 3");
const folder = mkdtempSync(join(tmpdir(), "daily-first-routine-"));
const profile = join(folder, "profile");
const cliRoot = join(folder, "cli");
const cli = join(cliRoot, process.platform === "win32" ? "node_modules/@anthropic-ai/claude-code/cli.js" : "claude");
const issuer = join(folder, "issuer.pem"), clock = join(folder, "clock.txt");
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const started = new Date();
const code = signInvite({ codeId: randomUUID(), plan: "regression", tier: "personal",
  durationDays: 30, issuedAt: started.toISOString() }, privateKey);
mkdirSync(profile);
mkdirSync(dirname(cli), { recursive: true });
copyFileSync(new URL("./fixtures/first-routine-claude.cjs", import.meta.url), cli);
chmodSync(cli, 0o755);
writeFileSync(issuer, publicKey.export({ type: "spki", format: "pem" }));
writeFileSync(clock, String(+started));
if (shots) mkdirSync(shots, { recursive: true });

const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(systemroot|windir|comspec|pathext|programfiles(?:\(x86\))?|systemdrive)$/i.test(name))),
  PATH: [cliRoot, dirname(process.execPath), dirname(python), process.env.SystemRoot && join(process.env.SystemRoot, "System32"),
    "C:/Program Files/Git/cmd"].filter(Boolean).join(delimiter),
  USERPROFILE: profile, APPDATA: profile, LOCALAPPDATA: profile,
  TEMP: folder, TMP: folder,
  DAILY_WORKBENCH_DATA: join(folder, "data"), DAILY_WORKBENCH_PORT: "0", DAILY_WORKBENCH_LAN_IP: "",
};
const timings = {};
const baseline = performance.now();
let child, app, page, base, spaceId;
let stage = "全新隔离档案";
const errors = [];
const snap = async () => (await (await fetch(base + "/api/state")).json()).spaces[0];
const b = (scope, name) => scope.getByRole("button", { name, exact: true });
async function cmd(op, params) {
  const response = await fetch(base + "/api/command", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, requestId: randomUUID(), params: { space: spaceId, ...params } }) });
  const result = await response.json();
  assert.ok(response.ok, result.error);
  return result.id;
}
async function upload(name, bytes) {
  const response = await fetch(base + "/api/upload?" + new URLSearchParams({ space: spaceId, name }),
    { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes });
  assert.equal(response.status, 201, name);
  return (await response.json()).id;
}
const shot = async name => { if (shots) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" }); };

try {
  child = spawn(process.execPath, ["test/host-fixture.mjs", issuer, clock, ...(packedHost ? [packedHost] : [])],
    { cwd: root, env, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
  base = await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(Error("隔离宿主启动超时")), 15000);
    child.stdout.on("data", chunk => {
      const match = /Daily (http:\/\/127\.0\.0\.1:\d+)/.exec(String(chunk));
      if (match) { clearTimeout(timer); ok(match[1]); }
    });
    child.once("exit", (status) => { clearTimeout(timer); fail(Error("隔离宿主已退出 " + status)); });
    child.once("error", error => { clearTimeout(timer); fail(error); });
  });
  const initial = await snap();
  spaceId = initial.id;
  for (const list of [initial.docs, initial.tasks, initial.items]) assert.deepEqual(list, []);
  assert.ok(initial.channels.every(channel => !channel.messages.length));
  app = await _electron.launch({ cwd: root, executablePath: binary,
    env: { ...env, DAILY_WORKBENCH_PORT: new URL(base).port },
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(folder, "electron")] });
  if (binary) {
    assert.equal(await app.evaluate(({ app }) => app.isPackaged), true);
    assert.equal(resolve(await app.evaluate(() => process.execPath)).toLowerCase(), binary.toLowerCase());
  }
  page = await workbenchWindow(app, base);
  page.setDefaultTimeout(18000);
  await page.setViewportSize({ width: 1460, height: 920 });
  page.on("pageerror", error => errors.push(error.message));
  const main = page.locator("#main"), dialog = page.locator("#dialog"), reader = page.locator("#readerDock");
  const room = name => page.locator("#side").getByRole("button", { name: new RegExp(name) }).first();
  const send = async text => {
    await main.locator("#draft").fill(text);
    await b(main.locator("#composer"), "发送").click();
  };
  const chooseFiles = async (...names) => {
    await b(main, "引用资料").click();
    for (const name of names) await dialog.getByLabel(name, { exact: true }).check();
    await b(dialog, "确定").click();
  };
  const closeReader = () => reader.locator('[data-act="reader.close"]').first().click();
  const locate = id => page.locator("#msg-" + id);
  const waitForTask = async (id, status) => {
    await until(async () => (await snap()).tasks.map(t => ({ id: t.id, status: t.status })),
      tasks => tasks.some(t => (!id || t.id === id) && t.status === status));
    return snap();
  };

  stage = "输入合成邀请码并选择第一位助手";
  await page.getByText(/尚未激活 Daily/).waitFor();
  const desktopSize = page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>document.documentElement.style.fontSize="125%");
  await shot("unactivated-small");
  const editorBox = await main.locator("#draft").boundingBox();
  assert.ok(editorBox?.height > 20 && editorBox.y+editorBox.height <= 844);
  await page.evaluate(()=>document.documentElement.style.fontSize="100%");
  await page.setViewportSize(desktopSize || {width:1360,height:900});
  await b(page, "输入邀请码").click();
  await dialog.getByLabel("邀请码", { exact: true }).fill(code);
  await b(dialog, "兑换邀请码").click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await (await fetch(base + "/api/license")).json()).state, "active");
  await shot("activated");
  timings.activationMs = Math.round(performance.now() - baseline);
  const assistant = initial.assistants.find(bot => bot.engine === "claude");
  const direct = initial.channels.find(channel => channel.assistantId === assistant.id && channel.privateOwner === "owner");
  await b(main, "按职责找助手").click();
  await dialog.getByRole("button", { name: new RegExp(assistant.name + ".*发私信") }).click();
  await main.getByText(/已检测到本机引擎.*登录与模型/).waitFor();
  await shot("first-model");

  stage = "私信附表格和录音，原消息内修复模型";
  const tableName = "周末集市时间表.xlsx", audioName = "未转录的摊主补充.wav";
  const workbook = await excelWorkbook({ cols: ["地点", "时间"], rows: [["图书角", "10:30"]] }).arrayBuffer();
  const excel = await upload(tableName, workbook);
  const audio = await upload(audioName, readFileSync(new URL("./fixtures/i01-local-asr.wav", import.meta.url)));
  await chooseFiles(tableName, audioName);
  await send("请写一份周末跳蚤市场通知草稿，根据表格核对地点和时间，说明哪些材料没有读到。");
  const failing = await waitForTask(null, "failed");
  const run = failing.tasks[0];
  const failure = locate(run.replyMessage);
  await b(failure, "更换本轮模型").waitFor();
  timings.failureHelpMs = Math.round(performance.now() - baseline);
  await shot("model-failure");
  await b(failure, "更换本轮模型").click();
  await dialog.getByLabel("模型名称").fill("routine-fixture");
  await b(dialog, "用于后续轮次").click();
  await b(main, "继续执行").click();
  const completed = await waitForTask(run.id, "review");
  const original = completed.tasks.find(task => task.id === run.id);
  const origin = completed.channels.find(row => row.id === direct.id).messages.find(row => row.id === original.origin);
  assert.deepEqual(new Set(origin.docs), new Set([excel, audio]));
  assert.equal(original.versions.length, 1);
  assert.equal(completed.items.length, 0);
  await b(main, "回原消息").click();
  const draft = locate(original.replyMessage);
  await draft.getByText("有 1 份原件未读取", { exact: true }).waitFor();
  await draft.getByText(audioName + " · 未读取录音，缺少时间戳转录", { exact: true }).waitFor();
  await draft.getByText(/周六集市通知.*10:30.*图书角/).waitFor();
  timings.firstUsableMs = Math.round(performance.now() - baseline);
  await shot("unread-original");
  await draft.getByRole("button", { name: new RegExp(tableName + ".*B2") }).click();
  assert.equal(await dialog.locator("[data-selected-cell]").innerText(), "10:30");
  await page.keyboard.press("Escape");

  stage = "从原话题追问并找回第一稿";
  await b(locate(origin.id), "在话题中回复").click();
  const topic = page.locator(".threadpane");
  await page.locator("#threadReply").fill("请修订这份通知，提醒带可重复使用的袋子。");
  await b(page.locator("#threadForm"), "回复").click();
  await topic.getByText("修订通知：周六 10:30 在图书角集合。请带可重复使用的袋子。", { exact: false }).waitFor();
  await b(page, "关闭话题").click();
  await b(main, "搜索当前对话").click();
  await dialog.getByLabel("搜索内容").fill(tableName);
  await dialog.locator("#mailHits .searchresult").filter({ hasText: "请写一份周末跳蚤市场通知草稿" }).click();
  await b(draft, "打开本轮稿件 · 第 1 稿").click();
  await reader.locator("#documentPreview").getByText(/欢迎自带交换物品/).waitFor();
  assert.equal(await reader.getByText(/可重复使用的袋子/).count(), 0);
  await closeReader();
  assert.equal((await snap()).items.length, 0);

  stage = "群聊分工、复核和取回交付";
  const lead = initial.assistants.find(bot => bot.engine === "local").id;
  const reviewer = await cmd("assistant.save", { name: "集市核对助手", role: "核对集市通知", engine: "local" });
  const group = await cmd("team.create", { name: "周末活动筹备群", assistants: [lead, reviewer], lead, members: [] });
  const groupSource = await cmd("doc.save", { channel: group, title: "摊位安排.txt",
    body: "图书角集市有六个摊位。雨天转到阅览厅。" });
  await room("周末活动筹备群").click();
  await chooseFiles("摊位安排.txt");
  await send("请整理周末活动安排，并复核雨天方案。");
  await b(main, "分工协作").click();
  await dialog.getByLabel("交稿人").selectOption(lead);
  const leadOptions = dialog.locator('[data-participant="' + lead + '"]');
  const reviewerOptions = dialog.locator('[data-participant="' + reviewer + '"]');
  await leadOptions.locator("[name=grant]").check();
  await reviewerOptions.locator("summary").click();
  await reviewerOptions.locator("[name=after]").selectOption(lead);
  await reviewerOptions.locator("textarea").fill("复核雨天方案并明确集合地点。");
  await dialog.locator(".team-advanced summary").click();
  await dialog.locator("[name=summaryAssistant]").selectOption(lead);
  await dialog.locator("[name=budget]").fill("3");
  await b(dialog, "确认分工").click();
  await main.getByRole("region", { name: "协作进度" }).getByText("已汇总", { exact: true }).waitFor();
  const groupDone = await snap();
  const groupMessages = groupDone.channels.find(channel => channel.id === group).messages;
  const groupOrigin = groupMessages.find(message => message.teamRun);
  const summary = groupMessages.find(message => message.teamSummary);
  assert.equal(summary.reply, groupOrigin.id);
  assert.equal(groupOrigin.teamRun.steps.length, 3);
  assert.deepEqual(groupOrigin.docs, [groupSource]);
  const leadStep = groupOrigin.teamRun.steps.find(step => step.assistant === lead && step.key !== "summary");
  const reviewerStep = groupOrigin.teamRun.steps.find(step => step.assistant === reviewer);
  assert.equal(groupOrigin.teamRun.primary, leadStep.key);
  assert.equal(groupDone.tasks.find(task => task.id === leadStep.task).inputs[0].id, groupSource);
  assert.equal(groupDone.tasks.find(task => task.id === reviewerStep.task).inputs[0].id, leadStep.result);
  assert.equal(groupDone.items.length, 0);
  await b(locate(summary.id), "打开本轮稿件 · 第 1 稿").click();
  await reader.locator("#documentPreview").getByText(/雨天转到阅览厅/).first().waitFor();
  await shot("group-result");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ evidence: "automation", result: "passed", packaged: Boolean(binary), scenarioDenominator: 1,
    formalItems: 0, ...timings }));
} catch (error) {
  if (page && shots) await shot("failure").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await app?.close(); } finally {
    if (child && child.exitCode === null && !child.signalCode) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
}
