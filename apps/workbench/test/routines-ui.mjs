import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { until } from "./network-fixture.mjs";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const packaged = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const electron = packaged || process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(electron, "设置 MIRADESK_TEST_EXE 或 DAILY_TEST_SOURCE_ELECTRON");
const folder = mkdtempSync(join(tmpdir(), "daily-routine-72-"));
const desktop = join(folder, "desktop");
const shots = process.env.DAILY_ROUTINE_SHOTS;
const checkSources = process.env.DAILY_ACTIVITY_141 === "1";
if (shots) mkdirSync(shots, { recursive: true });
const hostFile = packaged ? join(dirname(packaged), "resources/app/host.mjs") : join(cwd, "host.mjs");
const configPath = join(folder, "catalog-fixture.json");
const callsPath = join(folder, "model-calls.jsonl");
const selection = { providerId: "example-routine", engine: "openai", modelId: "deepseek-flash", source: "provider" };
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
let app, page, child, base, spaceId, config, stage = "隔离启动";

async function start() {
  child = spawn(process.execPath, [join(cwd, "test/chat-model-host-fixture.mjs"), hostFile], {
    cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, DAILY_WORKBENCH_DATA: folder, DAILY_WORKBENCH_PORT: "0" },
  });
  base = await new Promise((accept, reject) => {
    let output = "", errors = "";
    const timer = setTimeout(() => reject(Error("测试宿主启动超时 " + errors)), 15000);
    child.stderr.on("data", chunk => { errors += chunk; });
    child.stdout.on("data", chunk => {
      output += chunk;
      const url = /http:\/\/127\.0\.0\.1:\d+/.exec(output);
      if (url) { clearTimeout(timer); accept(url[0]); }
    });
    child.once("exit", code => { clearTimeout(timer); reject(Error("测试宿主退出 " + code + " " + errors)); });
  });
}

async function stop() {
  if (app) { await app.close(); app = undefined; page = undefined; }
  if (child && child.exitCode === null && child.signalCode === null) {
    const exit = once(child, "exit");
    child.kill();
    await exit;
  }
  child = undefined;
}

async function open() {
  app = await _electron.launch({ executablePath: electron, cwd,
    args: [...(packaged ? [] : ["."]), "--disable-gpu", "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", "--user-data-dir=" + desktop],
    env: { ...process.env, DAILY_WORKBENCH_DATA: folder, DAILY_WORKBENCH_PORT: new URL(base).port },
  });
  page = await workbenchWindow(app, base);
  page.setDefaultTimeout(12000);
  await page.setViewportSize({ width: 1440, height: 920 });
}

const snapshot = async () => {
  const response = await fetch(base + "/api/state");
  assert.ok(response.ok);
  return (await response.json()).spaces[0];
};
const command = async (op, params) => {
  const response = await fetch(base + "/api/command", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, params: { space: spaceId, ...params }, requestId: crypto.randomUUID() }),
  });
  const data = await response.json();
  assert.ok(response.ok, data.error);
  return data.id;
};
const shot = async name => {
  if (shots && page?.isClosed() === false) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
};
const calls = () => existsSync(callsPath) ? readFileSync(callsPath, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];
const nav = async () => page.locator('#rail [data-id="automation"]').click();
const card = prompt => page.locator("#main .dp-job").filter({ hasText: prompt });
const dlg = () => page.getByRole("dialog");
const selectionOf = (action, id) => '[data-act="' + action + '"][data-id="' + id + '"]';
async function sourceOf(task, label) {
  const receipt = page.locator(".routine-source").filter({
    has: page.locator(selectionOf("ops.scheduleReceipt", task)),
    hasText: "自动化回传 · " + label,
  }).last();
  const source = button(receipt, "查看来源计划");
  await source.focus();
  await page.keyboard.press("Enter");
  const current = dlg().locator("[data-current-receipt]");
  await current.getByRole("button", { name: "查看会话", exact: true }).waitFor();
  assert.equal(await current.evaluate(el => el === document.activeElement), true);
  assert.equal(await current.locator('[data-act="task"]').getAttribute("data-id"), task);
  return current;
}
async function natural(text) {
  await button(page.locator("#main"), "新建自动化").click();
  await dlg().getByLabel("按时做什么").fill(text);
  await button(dlg(), "核对执行计划").click();
  await dlg().getByLabel("执行助手").waitFor();
}

try {
  // Paired catalog and external engines are deliberately fixture-only.
  writeFileSync(configPath, JSON.stringify({ rows: [] }));
  await start();
  const s = await snapshot(), bot = s.assistants[0];
  spaceId = s.id;
  config = { spaceId, rows: [{ ...selection, providerName: "受控模型来源", displayName: "DeepSeek Flash",
    sources: ["provider"], efforts: [] }] };
  writeFileSync(configPath, JSON.stringify(config));
  const assistant = await command("assistant.save", { id: bot.id, name: "合成日程助手",
    role: "只整理本轮给出的合成日程", engine: bot.engine, modelSelection: selection, expectedRevision: bot.profileRevision || 0 });
  assert.equal(assistant, bot.id);
  const dm = (await snapshot()).channels.find(room => room.assistantId === assistant);
  assert.ok(dm);
  const channel = s.channels.find(room => !room.assistantId);
  await open();
  await nav();

  stage = "工作日缺时间，先补时区并预览后取消";
  await natural("每个工作日整理合成日程");
  await dlg().getByText(/时间不够明确/).waitFor();
  assert.equal(await dlg().getByLabel("重复日期").inputValue(), "1-5");
  assert.equal(await dlg().getByLabel("执行时刻").inputValue(), "");
  await shot("01-clarify-workday");
  await dlg().getByLabel("执行时刻").fill("09:00");
  await dlg().getByLabel("时区").fill("America/New_York");
  await dlg().getByLabel("执行助手").selectOption(assistant);
  await dlg().getByLabel("回传频道或私信").selectOption(dm.id);
  await button(dlg(), "核对执行计划").click();
  await dlg().getByText(/America\/New_York/).waitFor();
  await dlg().getByText(/deepseek-flash/).waitFor();
  assert.equal((await snapshot()).schedules.length, 0);
  await shot("02-review-workday-zone");
  await button(dlg(), "取消").click();

  stage = "自然语言一次定时，结果从原私信回看";
  const onceTitle = "整理十二秒后的合成日程";
  await natural("12 秒后，" + onceTitle);
  await dlg().getByLabel("执行助手").selectOption(assistant);
  await dlg().getByLabel("回传频道或私信").selectOption(dm.id);
  await button(dlg(), "核对执行计划").click();
  await dlg().getByText(/本人私信/).waitFor();
  assert.equal((await snapshot()).schedules.length, 0);
  await button(dlg(), "确认授权").click();
  const onceJob = await until(async () => (await snapshot()).schedules.find(job => job.prompt === onceTitle), job => Boolean(job?.lastTask));
  await until(async () => (await snapshot()).tasks.find(row => row.id === onceJob.lastTask), task => task?.status === "ready");
  assert.equal(calls().length, 1);
  assert.equal(calls()[0].modelId, "deepseek-flash");
  assert.equal(calls()[0].assistant, assistant);
  await button(card(onceTitle), "运行记录 (1)").click();
  await button(dlg(), "回到原对话").click();
  await page.getByText("已完成受控测试，本轮模型为 deepseek-flash。", { exact: true }).first().waitFor();
  await shot("03-result-original-dm");
  if (checkSources) {
    const current = await sourceOf(onceJob.lastTask, "定时触发");
    await button(current, "回到原对话").click();
    await page.locator("#msg-" + onceJob.runs[0].origin).waitFor({ state: "attached" });
    await shot("08-source-scheduled");
  }

  stage = "宿主停机错过同一批触发，重启只补跑一次";
  const at = new Date(Date.now() + 10000).toISOString();
  async function reviewed(prompt, extra = {}) {
    const plan = { prompt, assistant, channel: channel.id, at, maxRuns: 3, timeZone: "Asia/Shanghai", ...extra };
    const review = await command("schedule.preview", plan);
    return command("schedule.create", { ...plan, review: review.review });
  }
  const catchup = await reviewed("停机后补跑的合成日程", { minutes: 1 });
  const skip = await reviewed("需跳过的合成日程", { missed: "skip" });
  const pause = await reviewed("暂停后不能运行的合成日程");
  const revoke = await reviewed("撤权后不能运行的合成日程");
  await command("schedule.stop", { id: pause });
  await command("schedule.revoke", { id: revoke });
  await stop();
  await delay(Math.max(0, Date.parse(at) + 6500 - Date.now()));
  await start();
  const recovered = await until(snapshot, space => space.schedules.find(row => row.id === catchup)?.lastTask &&
    space.schedules.find(row => row.id === skip)?.runs[0]?.state === "skipped");
  const jobOf = (space, id) => space.schedules.find(job => job.id === id);
  const catchRun = jobOf(recovered, catchup).runs[0];
  assert.match(catchRun.reason, /只|一次/);
  await until(snapshot, space => space.tasks.find(row => row.id === catchRun.task)?.status === "ready");
  assert.equal(jobOf(recovered, pause).runs.length, 0);
  assert.equal(jobOf(recovered, revoke).runs.length, 0);
  assert.equal(jobOf(recovered, skip).runs[0].task, undefined);
  await stop();
  await start();
  await open();
  await nav();
  await button(card("停机后补跑的合成日程"), "运行记录 (1)").click();
  await dlg().getByText(/已补跑一次/).waitFor();
  await shot("04-recovered-once");
  await button(dlg(), "回到原对话").click();
  await page.getByText("已完成受控测试，本轮模型为 deepseek-flash。", { exact: true }).first().waitFor();
  await shot("05-result-original-channel");
  assert.ok(jobOf(await snapshot(), catchup).active);
  assert.equal(calls().length, 2);
  await command("schedule.stop", { id: catchup });

  stage = "模拟供应商额度不足，原处报告失败并阻止新运行";
  writeFileSync(configPath, JSON.stringify({ ...config, quota: [selection.providerId] }));
  const quota = await reviewed(checkSources ? "停机后补跑的合成日程" : "受控额度不足的合成日程", { at: new Date(Date.now() + 2000).toISOString(), minutes: 1 });
  await until(snapshot, space => jobOf(space, quota)?.blocked && space.tasks.find(row =>
    row.id === jobOf(space, quota).lastTask)?.status === "failed");
  assert.equal(await command("schedule.run", { id: quota }), null);
  assert.equal(calls().length, 3);
  assert.equal((await snapshot()).items.length, 0);
  await nav();
  await page.locator(selectionOf("ops.history", quota)).click();
  const failure = dlg().locator(".op-line").filter({ hasText: "定时触发 · 失败" });
  await button(failure, "回到原对话").click();
  await page.getByText(/限额|额度不足/).first().waitFor();
  await shot("06-provider-quota-original");
  if (checkSources) {
    const state = await snapshot();
    const failedJob = jobOf(state, quota);
    const failed = await sourceOf(failedJob.lastTask, "定时触发");
    await failed.getByText(/限额|额度不足/).first().waitFor();
    await button(failed, "回到原对话").click();
    await page.locator(".threadpane[data-root='" + failedJob.runs.find(run => run.task === failedJob.lastTask).origin + "']").waitFor();
    await nav();
    await page.locator(selectionOf("ops.history", catchup)).click();
    await button(dlg(), "回到原对话").click();
    const recovered = await sourceOf(catchRun.task, "错过后补跑");
    await recovered.getByText("错过后补跑 · 已回复", { exact: true }).waitFor();
    await dlg().getByText("已暂停", { exact: false }).first().waitFor();
    await shot("09-same-name-catchup-record");
    await button(recovered, "回到原对话").click();
    await page.locator(".threadpane[data-root='" + catchRun.origin + "']").waitFor();
    await page.setViewportSize({ width: 720, height: 840 });
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await shot("10-catchup-dark-narrow");
    await page.setViewportSize({ width: 1440, height: 920 });
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  }
  writeFileSync(configPath, JSON.stringify(config));
  if (checkSources) {
    stage = "暂停计划的手动试跑仍回到同一计划，另一条同名计划不受影响";
    const before = jobOf(await snapshot(), catchup);
    await nav();
    await page.locator(selectionOf("ops.run", catchup)).click();
    await button(dlg(), "立即执行").click();
    const state = await until(snapshot, space => jobOf(space, catchup).runs[0]?.manual &&
      space.tasks.find(task => task.id === jobOf(space, catchup).lastTask)?.status === "ready");
    const actual = jobOf(state, catchup), manual = actual.runs[0];
    assert.equal(actual.at, before.at);
    assert.equal(actual.active, false);
    assert.equal(actual.runs.filter(run => !run.manual).length, 1);
    assert.equal(jobOf(state, quota).runs.length, 2);
    await nav();
    await page.locator(selectionOf("ops.history", catchup)).click();
    await button(dlg().locator(".op-line").filter({ hasText: "手动触发 · 已回复" }), "回到原对话").click();
    const current = await sourceOf(manual.task, "手动试跑");
    assert.match(await dlg().locator(".op-summary").innerText(), new RegExp(catchup.slice(-8) + "$"));
    await shot("13-same-name-manual-receipt");
    await button(current, "回到原对话").click();
    await page.locator(".threadpane[data-root='" + manual.origin + "']").waitFor();
  }
  const finalRun = await reviewed("仅剩一次的合成日程", { at: new Date(Date.now() + 3600000).toISOString(), maxRuns: 1 });
  await nav();
  const finalCard = card("仅剩一次的合成日程");
  await button(finalCard, "立即执行").click();
  await dlg().getByText(/最后一次，原计划将停止/).waitFor();
  await shot("07-last-run");
  await page.keyboard.press("Escape");
  assert.equal(jobOf(await snapshot(),finalRun).authorization.used, 0);
  await button(finalCard, "立即执行").click();
  await button(dlg(), "立即执行").click();
  const last = await until(snapshot, space => jobOf(space,finalRun).runs.length === 1);
  assert.equal(jobOf(last,finalRun).authorization.used, 1);
  assert.equal(jobOf(last,finalRun).active, false);
  assert.equal(jobOf(last,finalRun).runs[0].manual, true);
  await nav();
  assert.doesNotMatch(await finalCard.innerText(), /下次/);
  if (checkSources) {
    const manual = jobOf(last, finalRun).runs[0];
    await until(snapshot, space => space.tasks.find(task => task.id === manual.task)?.status === "ready");
    await page.locator(selectionOf("ops.history", finalRun)).click();
    await button(dlg(), "回到原对话").click();
    const current = await sourceOf(manual.task, "手动试跑");
    await current.getByText("手动触发 · 已回复", { exact: true }).waitFor();
    await shot("11-manual-receipt");
  }
  if (checkSources) {
    stage = "短答与阅读锚点，进度播报按阶段去重";
    await page.keyboard.press("Escape");
    await dlg().waitFor({ state: "hidden" });
    await page.locator('[data-act="room"][data-id="' + dm.id + '"]').first().click();
    let lastOldMessage;
    for (let i = 0; i < 9; i++) {
      lastOldMessage = await command("message.send", { channel: dm.id, text: "合成旧段 " + i + "。".repeat(240) });
    }
    await page.locator("#msg-" + lastOldMessage).waitFor();
    const timeline = page.locator("#main .timeline");
    await timeline.evaluate(el => { el.scrollTop = 30; });
    await page.evaluate(() => {
      window.phaseLog = [];
      const region = document.querySelector(".chat-phase-announcer");
      new MutationObserver(() => window.phaseLog.push(region.textContent)).observe(region, {
        childList: true, characterData: true, subtree: true,
      });
    });
    writeFileSync(configPath, JSON.stringify({ ...config, activityPhase: 1 }));
    const origin = await command("message.post", { channel: dm.id, text: "请校对合成阶段样本", modelSelection: selection });
    const activity = await until(async () => (await snapshot()).tasks.find(task =>
      task.origin === origin && task.status === "running"), task => Boolean(task?.replyMessage));
    const answer = page.locator("#msg-" + activity.replyMessage);
    await answer.getByText("正在等待回答", { exact: true }).waitFor();
    writeFileSync(configPath, JSON.stringify({ ...config, activityPhase: 2 }));
    await answer.locator(".answer-stream").getByText("候选记录", { exact: true }).waitFor({ state: "attached" });
    assert.equal(await answer.locator(".answer-stream").getAttribute("aria-live"), "off");
    assert.ok(await timeline.evaluate(el => el.scrollTop < 150 && el.scrollHeight - el.scrollTop > el.clientHeight + 40));
    writeFileSync(configPath, JSON.stringify({ ...config, activityPhase: 3 }));
    await answer.getByText("候选记录只供本轮校对。", { exact: true }).waitFor({ state: "attached" });
    writeFileSync(configPath, JSON.stringify({ ...config, activityPhase: 4 }));
    await answer.locator(".bubble").getByText("候选记录只供本轮校对。", { exact: true }).waitFor({ state: "attached" });
    assert.equal(await answer.locator(".trace-label").count(), 0);
    const phases = await page.evaluate(() => window.phaseLog);
    assert.equal(phases.filter(phase => phase.includes("正在回复")).length, 1);
    assert.equal(phases.filter(phase => phase.includes("回复完成")).length, 1);
    assert.ok(phases.every(phase => !phase.includes("候选记录")));
    await page.locator('#main [data-return-latest]').click();
    await shot("12-short-answer-after-live");
    const trace = button(answer, "查看过程");
    await trace.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "处理过程", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await trace.evaluate(el => el === document.activeElement), true);
  }
  console.log("T07 confirmed last authorization once");
  console.log(JSON.stringify({ packaged: Boolean(packaged), provider: "fixture", model: selection.modelId,
    once: 1, recovered: 1, skipped: 1, pausedRuns: 0, revokedRuns: 0, quotaRequests: 1, items: 0 }));
} catch (error) {
  await shot("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await stop(); }
  finally { rmSync(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 220 }); }
}
