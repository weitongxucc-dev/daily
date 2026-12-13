import assert from "node:assert/strict";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { modelUnavailable } from "../public/agent-turn.js";
import { openMessageSource, workbenchWindow } from "./main-window.mjs";
import { host, seedEvidence } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const liveModel = process.env.DAILY_TEST_MODEL;
const model = liveModel || "fixture-alias";
const name = "现场材料核对员";
const shots = process.env.DAILY_TEST_PROVIDER_SHOTS;
const folder = mkdtempSync(join(tmpdir(), "daily-provider-cli-"));
const cli = process.platform === "win32" ? join(folder, "node_modules/@anthropic-ai/claude-code/cli.js") : join(folder, "claude");
const oldPath = process.env.PATH;
let app, h, taskId;

async function waitTask(status, accept = () => true) {
  const end = Date.now() + 150000;
  while (Date.now() < end) {
    const space = await h.snapshot();
    const task = space.tasks.find(t => !taskId || t.id === taskId);
    if (task?.status === status && accept(task)) return { space, task };
    if (status === "review" && task?.status === "failed")
      throw Error("修正后仍未交付 · " + task.events.at(-1)?.body);
    await delay(175);
  }
  throw Error("等待工单状态超时 · " + status);
}

try {
  mkdirSync(dirname(cli), { recursive: true });
  copyFileSync(new URL("./fixtures/provider-recovery.cjs", import.meta.url), cli);
  chmodSync(cli, 0o755);
  process.env.PATH = folder + delimiter + oldPath;
  h = await host("provider-recovery", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
  const evidence = await seedEvidence(h);
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  app = await _electron.launch({ cwd, executablePath: binary, args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "ui")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  const page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(15000);
  const main = page.locator("#main"), dialog = page.locator("#dialog");
  await page.locator('#rail [data-id="members"]').click();
  await page.getByRole("button", { name: /新建助手/ }).first().click();
  await dialog.getByLabel("名字", { exact: true }).fill(name);
  await dialog.getByLabel("职责", { exact: true }).fill("根据本次获准的原件逐项引用，核对首次响应时间并说明样本范围。");
  await dialog.getByLabel("执行引擎").selectOption("claude");
  await dialog.getByLabel("模型名称", { exact: false }).fill("fixture-unavailable");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator("#side").getByRole("button", { name: new RegExp(name) }).click();
  await main.locator('[data-act="attach"]').click();
  for (const doc of ["I-01.wav", "W-17.xlsx"]) await dialog.getByLabel(doc, { exact: true }).check();
  await dialog.getByRole("button", { name: "确定", exact: true }).click();
  await main.getByRole("textbox", { name: "消息或任务要求" }).fill("请依据所附 I-01 访谈与 W-17 工单核对首次人工响应是否超时，逐项引用主管回忆原话、提交时间、首次回复时间。每项后紧跟该条材料行首的出处标记，不合并标记。说明样本边界。直接交付文字结论。");
  await main.getByRole("button", { name: "发送", exact: true }).click();
  const failure = await waitTask("failed");
  taskId = failure.task.id;
  const { origin, channel } = failure.task;
  assert.equal(failure.task.versions.length, 0);
  const messages = space => space.channels.find(c => c.id === channel).messages.filter(m => m.reply === origin);
  const failureReply = messages(failure.space).find(m => m.body === modelUnavailable && m.relatedTask === taskId);
  assert.ok(failureReply, "可操作的失败说明回到原话题");
  assert.ok(!JSON.stringify(failure.space).includes("daily-private-error-marker"));
  assert.ok(!readFileSync(join(h.folder, "workspace.json"), "utf8").includes("daily-private-error-marker"));
  await openMessageSource(page, main.locator("#msg-" + failureReply.id));
  async function configure(value) {
    await main.getByRole("button", { name: "模型设置" }).click();
    await dialog.getByLabel("模型名称").fill(value);
    await dialog.getByRole("button", { name: "用于后续轮次" }).click();
    await main.getByRole("button", { name: "继续执行" }).click();
  }
  await configure("fixture-stalled");
  await waitTask("running", task => task.events.some(e => e.runEpoch === task.epoch && e.body === "Claude 已建立会话"));
  await main.getByRole("button", { name: "暂停", exact: true }).click();
  const paused = await waitTask("paused", t => t.usage.at(-1)?.status === "interrupted");
  assert.equal(paused.task.versions.length, 0);
  const pauseReply = messages(paused.space).find(m => m.relatedTask === taskId && (m.turnState === "paused" || m.body.includes("本轮已暂停")));
  assert.ok(pauseReply);
  await main.getByRole("button", { name: "回原消息", exact: true }).click();
  await openMessageSource(page, main.locator("#msg-" + pauseReply.id));
  // Resolution is per attempt. Removing the isolated fixture exposes the installed CLI for the live run.
  if (liveModel) rmSync(cli);
  await configure(model);
  const { space, task } = await waitTask("review");
  assert.deepEqual(task.usage.map(run => run.status), ["failed", "interrupted", "completed"]);
  const models = task.trace.filter(row => row.kind === "model");
  assert.deepEqual(models.map(row => row.status), ["failed", "paused", "completed"]);
  assert.equal(models[1].parentId, models[0].id);
  assert.equal(models[2].parentId, models[1].id);
  if (!liveModel) {
    assert.deepEqual(models.map(row => row.responseCount), [undefined, undefined, 2]);
    assert.ok(task.usage.every(row => !Object.hasOwn(row, "responseCount")));
    assert.doesNotMatch(JSON.stringify(task), /private-response-fixture-/);
    assert.doesNotMatch(readFileSync(join(h.folder, "workspace.json"), "utf8"), /private-response-fixture-/);
  }
  assert.equal(task.versions.length, 1);
  const draft = space.docs.find(doc => doc.id === task.versions[0]);
  assert.equal(task.origin, origin);
  assert.match(draft.body, /12\s*分钟|十二分钟/);
  const sources = draft.citations || [];
  assert.ok(sources.some(c => c.doc === evidence.interview.doc && c.stamp === "00:03"));
  for (const cell of ["B2", "C2"]) assert.ok(sources.some(c => c.doc === evidence.workbook.doc && c.sheet === "记录" && c.cell === cell));
  const answers = messages(space).filter(m => m.artifact === draft.id);
  assert.equal(answers.length, 1);
  const run = task.usage.at(-1);
  assert.equal(run.requestedModel, model);
  assert.ok(run.reportedModel);
  if (!liveModel) assert.equal(run.reportedModel, "fixture-served");
  assert.ok(run.counts.input > 0 && run.counts.output > 0);
  await page.locator('#toolrail [data-act="usage.open"]').click();
  const meter = dialog.locator(".usage-list li").filter({ hasText: run.reportedModel });
  await meter.waitFor();
  assert.ok((await meter.textContent()).includes("输入 " + run.counts.input.toLocaleString("zh-CN")));
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await meter.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(shots, "provider-recovery.png") });
  }
  await page.keyboard.press("Escape");
  await main.getByRole("button", { name: "回原消息", exact: true }).click();
  const reply = main.locator("#msg-" + answers[0].id);
  await reply.getByRole("button", { name: "W-17.xlsx · 记录!C2", exact: true }).click();
  assert.equal(await dialog.locator("[data-selected-cell]:focus").innerText(), "09:12");
  console.log(JSON.stringify({ provider: liveModel ? "live" : "fixture", taskId, origin, draft: draft.id,
    requestedModel: run.requestedModel, reportedModel: run.reportedModel, counts: run.counts,
    attempts: task.usage.map(row => row.status), citations: sources.map(c => [c.title, c.cell || c.stamp]) }));
} finally {
  process.env.PATH = oldPath;
  try { if (app) await app.close(); } finally {
    try { if (h) await h.close(); } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); }
  }
}
