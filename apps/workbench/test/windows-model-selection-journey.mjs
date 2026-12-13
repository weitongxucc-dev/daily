// Independent #100/#101 runtime acceptance with an injected, synthetic provider.
// Run against the Windows package containing the model catalog and send binding.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { _electron } from "playwright-core";
import { teamSignature } from "../public/team-plans.js";
import { workbenchWindow } from "./main-window.mjs";
import { catalog, reference } from "./model-selection-acceptance-fixture.mjs";
import { host, until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
assert.ok(process.platform === "win32" && binary, "请将 MIRADESK_TEST_EXE 指向 #100/#101 的 Windows Daily.exe");
const cwd = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.DAILY_MODEL_ACCEPTANCE_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const root = mkdtempSync(join(tmpdir(), "daily-model-journey-"));
const control = join(root, "control.json"), journal = join(root, "calls.jsonl");
const cliJournal = join(root, "legacy-cli.jsonl");
const config = { disabled: [], revoked: [], blocked: [], quota: [] };
function configure(properties) {
  Object.assign(config, properties);
  const next = control + ".tmp";
  writeFileSync(next, JSON.stringify(config));
  renameSync(next, control);
}
configure({});
writeFileSync(journal, "");
writeFileSync(cliJournal, "");
const calls = () => readFileSync(journal, "utf8").split("\n").filter(Boolean).map(JSON.parse);
const starts = (condition) => calls().filter((row) => row.event === "start" && condition(row));
const provider = new URL("./model-selection-acceptance-fixture.mjs", import.meta.url).href;
const packed = pathToFileURL(join(dirname(binary), "resources/app/host.mjs")).href;
const wrapper = join(root, "start.mjs");
writeFileSync(wrapper, "import {startHost as start} from " + JSON.stringify(packed) + ";\n" +
  "import {modelSelectionFixture} from " + JSON.stringify(provider) + ";\n" +
  "export const startHost = opts => start({...opts, models:modelSelectionFixture(" +
  JSON.stringify(control) + "," + JSON.stringify(journal) + ")});\n");

// If anything falls back to an original CLI, record that attempt without touching a real provider.
for (const modulePath of ["@anthropic-ai/claude-code/cli.js", "@openai/codex/bin/codex.js"]) {
  const cli = join(root, "node_modules", modulePath);
  mkdirSync(dirname(cli), { recursive: true });
  writeFileSync(cli, "if(process.argv.includes('--version'))console.log('1.0.0 isolated');else{" +
    "require('node:fs').appendFileSync(" + JSON.stringify(cliJournal) + ",'fallback\\n');process.exitCode=1;}\n");
}
for (const key of Object.keys(process.env)) {
  if (/^(ANTHROPIC_|CLAUDE_(CODE_|CONFIG_)|CODEX_|OPENAI_|KIMI_|MOONSHOT_|DAILY_LIVE_DEEPSEEK_|DAILY_WORKBENCH_|MIRADESK_)/i.test(key) &&
      !["MIRADESK_TEST_EXE"].includes(key)) delete process.env[key];
}
process.env.USERPROFILE = root;
process.env.APPDATA = join(root, "roaming");
process.env.LOCALAPPDATA = join(root, "local");
process.env.PATH = root + delimiter + process.env.PATH;

let h, app, page, stage = "启动集成候选的独立模型服务";
const [write, research, spare] = catalog.map(reference);
const pauseWriting = "请写一段合成通知，标记 W_FIRST。";
const kept = "W_KEEP：这条排队消息须保留写作源。";
const discarded = "W_DISCARD：撤回后不得执行。";
const delayedGroup = "暂停供撤权验证。";
const byText = (text) => page.locator("#main").getByText(text, { exact: true }).first();
const shot = async (name) => {
  if (shots && page && !page.isClosed()) { await page.bringToFront(); await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled", timeout: 30000 }); }
};
const taskBy = (key) => h.snapshot().then((space) => space.tasks.find((task) => task.id === key));
const fromPrompt = (text) => h.snapshot().then((space) => space.tasks.find((task) => task.prompt === text));
const waitTask = (id, accept) => until(() => taskBy(id), (task) => task && accept(task));
const messageBy = (channel, id) => h.snapshot().then((space) =>
  space.channels.find((room) => room.id === channel)?.messages.find((message) => message.id === id));

async function launch() {
  app = await _electron.launch({ cwd, executablePath: binary,
    args: ["--disable-gpu", "--user-data-dir=" + join(root, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(14000);
  await page.locator('#rail [data-id="chat"]').click();
}

async function open(channel) {
  await page.locator('#side [data-id="' + channel + '"]').first().click();
}

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const outbound = (op) => page.waitForRequest((request) => request.url().endsWith("/api/command") &&
  request.postDataJSON()?.op === op);
async function choose(slot, model, { keyboard = false, distinct = false } = {}) {
  await slot.locator(".model-picker-trigger").click();
  const picker = page.getByRole("dialog", { name: "模型选择" });
  const input = picker.getByRole("searchbox", { name: "搜索模型" });
  await input.waitFor();
  if (distinct) {
    await input.fill("课堂模型");
    assert.equal(await picker.getByRole("group", { name: "可选模型" }).locator("button[data-model]").count(), catalog.length);
    const bounds = await picker.boundingBox();
    const viewport = page.viewportSize();
    assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width &&
      bounds.y + bounds.height <= viewport.height, "窄窗中的模型菜单不能被遮挡");
  }
  await input.fill(catalog.find((row) => row.providerId === model.providerId).providerName);
  const option = picker.locator("button[data-model]");
  assert.equal(await option.count(), 1);
  if (keyboard) {
    await input.press("ArrowDown");
    assert.equal(await option.evaluate((node) => node === document.activeElement), true);
    await option.press("Enter");
  } else await option.click();
  await button(picker, "确认选择").click();
  await picker.waitFor({ state: "hidden" });
}

async function send(channel, text, model, options) {
  await open(channel);
  await choose(page.locator("#messageModelPicker"), model, options);
  await page.locator("#draft").fill(text);
  const request = outbound("message.post");
  await page.locator("#draft").press("Enter");
  assert.deepEqual((await request).postDataJSON().params.modelSelection, model);
}

try {
  h = await host("model-selection", "127.0.0.1", wrapper);
  const initial = await h.snapshot();
  assert.ok(Array.isArray(initial.modelCatalog) && initial.modelCatalog.length === catalog.length,
    "候选包尚未接入模型目录或未接入 startHost({ models })。未运行 #101 联验。");
  assert.deepEqual(initial.modelCatalog, catalog);
  const writer = initial.assistants.find((bot) => bot.engine === "claude");
  const scholar = initial.assistants.find((bot) => bot.engine === "codex");
  const dm = (assistant) => initial.channels.find((room) => room.assistantId === assistant && room.privateOwner === "owner").id;
  const writerRoom = dm(writer.id), researchRoom = dm(scholar.id);
  configure({ blocked: [pauseWriting] });
  await launch();
  stage = "两个私信发送使用各自同名模型来源";
  const researchText = "请核对合成材料的研究摘要。";
  await page.setViewportSize({ width: 970, height: 760 });
  await send(writerRoom, pauseWriting, write, { keyboard: true, distinct: true });
  await page.setViewportSize({ width: 1440, height: 940 });
  await send(researchRoom, researchText, research);
  const writing = await until(() => fromPrompt(pauseWriting), (task) => task?.status === "running");
  const reading = await until(() => fromPrompt(researchText), (task) => task?.status === "review");
  assert.deepEqual(writing.modelSelection, write);
  assert.deepEqual(reading.modelSelection, research);
  const readUsage = reading.usage.at(-1);
  assert.equal(readUsage.requestedModel, research.modelId);
  assert.equal(readUsage.reportedModel, "fixture-research-reported-9");
  assert.equal(readUsage.counts, null, "提供方未报告用量，需要保留未知");
  await open(researchRoom);
  await byText(researchText).waitFor();
  await shot("01-research-original-thread");

  stage = "排队配置冻结、撤回与取消重启";
  const keptId = await h.command("session.enqueue", { id: writing.id, text: kept, modelSelection: write });
  const discardedId = await h.command("session.enqueue", { id: writing.id, text: discarded, modelSelection: spare });
  await h.command("session.recall", { id: writing.id, item: discardedId });
  await h.command("assistant.save", { id: writer.id, name: writer.name, role: writer.role, engine: writer.engine, modelSelection: spare });
  assert.deepEqual((await taskBy(writing.id)).followups.map((row) => [row.id, row.modelSelection]), [[keptId, write]]);
  await h.command("task.pause", { id: writing.id });
  await until(calls, (list) => list.some((row) => row.task === writing.id && row.event === "canceled"));
  await app.close();
  app = undefined;
  await h.stop();
  await h.start();
  const paused = await taskBy(writing.id);
  assert.equal(paused.status, "paused");
  assert.deepEqual(paused.followups.map((row) => [row.id, row.modelSelection]), [[keptId, write]]);
  assert.equal((await h.snapshot()).assistants.find((bot) => bot.id === writer.id).modelSelection.providerId, spare.providerId);
  configure({ blocked: [] });
  await launch();
  await h.command("task.resume", { id: writing.id });
  const done = await waitTask(writing.id, (task) => task.status === "review" && task.versions.length === 2);
  assert.equal(starts((row) => row.phase === kept).length, 1);
  assert.equal(starts((row) => row.phase === kept)[0].providerId, write.providerId);
  assert.equal(starts((row) => row.phase === discarded).length, 0);
  assert.equal(calls().filter((row) => row.task === writing.id && row.phase === pauseWriting && row.event === "completed").length, 1);
  const writeUsage = done.usage.at(-1);
  assert.equal(writeUsage.requestedModel, write.modelId);
  assert.equal(writeUsage.reportedModel, "fixture-write-reported-7");
  assert.deepEqual(writeUsage.counts, { input: 37, output: 11 });
  await open(writerRoom);
  await byText(pauseWriting).waitFor();
  await shot("02-resumed-original-thread");

  stage = "停用已排队的来源，禁止换源";
  await h.command("session.holdQueue", { id: writing.id, hold: true });
  const blocked = "W_DISABLED：来源停用后绝不能改用备用源。";
  await h.command("session.enqueue", { id: writing.id, text: blocked, modelSelection: write });
  configure({ disabled: [write.providerId] });
  await h.command("session.holdQueue", { id: writing.id, hold: false });
  const stopped = await waitTask(writing.id, (task) => task.status === "failed");
  assert.equal(stopped.versions.length, 2);
  assert.equal(starts((row) => row.phase === blocked).length, 0);
  assert.equal(stopped.modelSelection.providerId, write.providerId);
  assert.equal((await h.snapshot()).modelCatalog.find((row) => row.providerId === write.providerId).available, false);
  await assert.rejects(h.command("message.post", { channel: writerRoom, text: "停用后新发送", modelSelection: write }), /停用/);
  configure({ disabled: [] });

  const group = await h.command("team.create", { name: "合成双助手选模", assistants: [writer.id, scholar.id], lead: writer.id, members: [] });
  async function plan(first, second, budget) {
    const id = await h.command("message.post", { channel: group, text: "群内验收事项 " + first });
    const live = await h.snapshot();
    const room = live.channels.find((row) => row.id === group);
    const profile = (id) => live.assistants.find((bot) => bot.id === id).profileRevision || 0;
    const params = { channel: group, id, expectedRevision: 0, signature: teamSignature(room), leadRevision: profile(writer.id),
      primary: writer.id, budget, stop: "pause", modelSelections: { [writer.id]: write, [scholar.id]: research },
      steps: [{ assistant: writer.id, instruction: first, docs: [], after: "", profileRevision: profile(writer.id) },
        { assistant: scholar.id, instruction: second, docs: [], after: writer.id, profileRevision: profile(scholar.id) }] };
    return { id, params };
  }
  stage = "群内逐助手冻结来源，额度失败和重试按预算停止";
  const idea = "编写一段简报。", validate = "校对简报依据。";
  configure({ quota: [validate] });
  const budget = await plan(idea, validate, 3);
  await open(group);
  await button(page.locator("#msg-" + budget.id), "分工协作").click();
  const dialog = page.locator("#dialog");
  const writerRow = dialog.locator('[data-participant="' + writer.id + '"]');
  const researchRow = dialog.locator('[data-participant="' + scholar.id + '"]');
  for (const [row, instruction, model] of [[writerRow, idea, write], [researchRow, validate, research]]) {
    await row.locator('[name="join"]').check();
    await row.locator('[name="instruction"]').fill(instruction);
    await choose(row, model);
  }
  await dialog.locator('[name="primary"]').selectOption(writer.id);
  await researchRow.locator("summary").click();
  await researchRow.locator('[name="after"]').selectOption(writer.id);
  await dialog.locator(".team-advanced summary").click();
  await dialog.locator('[name="budget"]').fill("3");
  const request = outbound("team.confirm");
  await shot("03-group-models-before-send");
  await button(dialog, "确认分工").click();
  assert.deepEqual((await request).postDataJSON().params.modelSelections, budget.params.modelSelections);
  const failed = await until(() => messageBy(group, budget.id),
    (row) => row?.teamRun?.steps.some((step) => step.assistant === scholar.id && step.status === "failed"));
  assert.equal(failed.teamRun.used, 2);
  assert.deepEqual(failed.teamRun.steps.slice(0, 2).map((step) => step.modelSelection), [write, research]);
  configure({ quota: [] });
  await h.command("team.retry", { channel: group, id: budget.id, step: scholar.id, expectedAttempts: 1 });
  const exhausted = await until(() => messageBy(group, budget.id), (row) => row?.teamRun?.status === "budget");
  assert.equal(exhausted.teamRun.used, 3);
  assert.deepEqual(starts((row) => row.origin === budget.id).map((row) => row.providerId),
    [write.providerId, research.providerId, research.providerId]);
  await open(group);
  await shot("04-budget-original-thread");

  stage = "撤权打断正在执行的合成协作";
  configure({ blocked: [delayedGroup] });
  const revoked = await plan(delayedGroup, "撤权后不可执行。", 3);
  await h.command("team.confirm", revoked.params);
  await until(calls, (list) => list.some((row) => row.event === "start" && row.origin === revoked.id));
  await h.command("team.revoke", { channel: group, id: revoked.id });
  await until(calls, (list) => list.some((row) => row.event === "canceled" && row.origin === revoked.id));
  assert.equal((await messageBy(group, revoked.id)).teamRun.status, "revoked");
  assert.deepEqual(starts((row) => row.origin === revoked.id).map((row) => row.providerId), [write.providerId]);
  assert.equal(readFileSync(cliJournal, "utf8"), "", "任何回退到默认 CLI 都应失败");
  assert.equal(((await h.snapshot()).items || []).length, 0);
  await shot("05-revoked-original-thread");
  console.log(JSON.stringify({ packaged: true, modelSource: "injected synthetic service", originalThreads: 4,
    queueRecovery: true, quotaAndRevoke: true, automaticFallbacks: 0, items: 0, shots }));
} catch (error) {
  await shot("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  if (app) await app.close();
  if (h) await h.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
