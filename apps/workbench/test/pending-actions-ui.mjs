import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { proposeGraph } from "../enterprise-graph.mjs";
import { makeTask, runCommand } from "../model.mjs";
import { pendingActions } from "../public/pending-actions.js";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const baseline = process.env.DAILY_PENDING_BASELINE === "1";
const cwd = fileURLToPath(new URL("../", import.meta.url));
const shots = process.env.DAILY_UX_B_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const h = await host("ux-pending", "127.0.0.1", binary && join(dirname(binary), "resources", "app", "host.mjs"));
const store = join(h.folder, "workspace.json");
function request(path, options) {
  return fetch(h.base + path, { ...options, headers: { connection: "close", ...options?.headers } });
}
const actionList = async () => (await (await request("/api/island")).json()).items;
const snapshot = async () => (await (await request("/api/state")).json()).spaces[0];
async function command(op, params) {
  const response = await request("/api/command", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, params, requestId: randomUUID() }) });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result.id;
}
const b = (scope, name) => scope.getByRole("button", { name, exact: true });
let app, page, stage = "准备隔离档案";

async function open() {
  app = await _electron.launch({ cwd, executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  if (binary) assert.equal(await app.evaluate(({ app }) => app.isPackaged), true);
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(15000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.locator("#draft").waitFor();
}
const screenshot = async name => { if (shots) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" }); };

try {
  await h.stop();
  const state = JSON.parse(readFileSync(store, "utf8"));
  const space = state.spaces[0], room = space.channels[0];
  const local = space.assistants.find(bot => bot.engine === "local");
  const codex = space.assistants.find(bot => bot.engine === "codex");
  const question = makeTask(space, room, local, "落叶观察 · 选择原件");
  question.status = "waiting";
  question.question = { id: randomUUID(), text: "用哪一组观察记录？", options: ["甲组", "乙组"], assignee: "owner" };
  const approvedTask = makeTask(space, room, local, "枫叶分组 · 核对术语");
  approvedTask.status = "review";
  const sourceDocId = runCommand(state, "doc.save", { space: space.id, title: "课堂观察", body: "甲组、乙组分别记录。" });
  const [approval] = proposeGraph(space, [{
    kind: "term", title: "枫叶归档口径", detail: { definition: "按甲组或乙组逐日记录" },
    evidenceRefs: [{ sourceDocId, location: "首行" }],
  }], { sourceRunId: approvedTask.id });
  const interrupted = makeTask(space, room, codex, "风向记录 · 核对引导");
  const followup = randomUUID();
  interrupted.status = "running";
  interrupted.epoch = 4;
  interrupted.followups.push({ id: followup, text: "等记录员确认再写。", at: new Date().toISOString(), sendingEpoch: 4 });
  const second = runCommand(state, "space.create", { name: "隔离的备课空间" });
  writeFileSync(store, JSON.stringify(state));
  await h.start();
  await open();

  stage = "已读与待处理独立";
  const inbox = async () => b(page.locator("#main"), "收件箱").click();
  const pending = () => page.locator('#main [data-act="mail.inboxFilter"][data-id="pending"]');
  const list = () => page.locator("#main .pending-action");
  const inboxTitle = () => page.getByRole("heading", { name: "收件箱", exact: true });
  await inbox();
  await inboxTitle().waitFor();
  if (baseline) {
    assert.equal(await pending().count(), 0);
    await screenshot("before-inbox");
  } else {
    await b(page.locator("#main"), "全部已读").click();
    await pending().click();
    await list().getByText("落叶观察 · 选择原件", { exact: true }).waitFor();
    assert.equal(await list().count(), 3);
    await screenshot("after-pending");
  }
  const switchSpace = async spaceId => {
    await b(page, "切换工作空间").click();
    const menu = page.getByRole("dialog", { name: "工作空间", exact: true });
    await menu.locator('[data-space-id="' + spaceId + '"]').first().click();
    await menu.waitFor({ state: "hidden" });
  };
  if (!baseline) {
    await switchSpace(second);
    await inbox();
    await pending().click();
    assert.equal(await list().count(), 3);
    await app.close();
    app = null;
    await h.stop();
    await h.start();
    await open();
    await inbox();
    await pending().click();
    assert.equal(await list().count(), 3);
  }

  stage = "从提示回到原话题";
  if (baseline) {
    await page.locator('#side [data-id="' + room.id + '"]').first().click();
    await b(page.locator("#msg-" + interrupted.origin), "查看会话").click();
    await page.locator(".session-queue").getByText(/接收情况未知/).waitFor();
    await screenshot("before-receipt");
  } else {
    const mainIsland = await until(async () => app.windows(), windows => windows.some(win => win.url().endsWith("/island.html")));
    const island = mainIsland.find(win => win.url().endsWith("/island.html"));
    await island.locator("#pending").getByText("3", { exact: true }).waitFor();
    await app.evaluate(({ BrowserWindow }) => {
      const overlay = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith("/island.html"));
      const [width] = overlay.getSize();
      overlay.setSize(width, 660);
      overlay.webContents.send("island:expanded", true);
    });
    const receipt = island.locator('[data-kind="receipt"]');
    await b(receipt, "回原话题").waitFor();
    if (shots) await island.screenshot({ path: join(shots, "after-island.png"), animations: "disabled" });
    await b(receipt, "回原话题").click({ force: true });
    const topic = page.locator('.threadpane[data-root="' + interrupted.origin + '"]');
    await b(topic, "待核对引导回执").click();
    const feedback = page.getByRole("dialog");
    await feedback.getByText(/引擎可能已接收此引导/).waitFor();
    await screenshot("after-receipt");
    assert.equal((await snapshot()).tasks.find(task => task.id === interrupted.id).versions.length, 0);
    await b(feedback, "撤回至输入框").click();
    await page.waitForFunction(() => document.querySelector("#note")?.value.includes("等记录员确认再写"));
    assert.match(await page.locator("#note").inputValue(), /等记录员确认再写/);
    await until(actionList, rows => !rows.some(row => row.id === followup));
    assert.equal((await snapshot()).tasks.find(task => task.id === interrupted.id).status, "paused");

    stage = "原问询、审批处理以及权限撤回";
    await page.locator('#rail [data-id="chat"]').click();
    await inbox();
    await pending().click();
    await b(list().filter({ hasText: "落叶观察 · 选择原件" }), "回原话题").click();
    await b(page.locator(".threadpane"), "待答复").click();
    await page.getByRole("dialog").getByLabel("用哪一组观察记录？").selectOption("乙组");
    await b(page.getByRole("dialog"), "答复并继续").click();
    await until(actionList, rows => !rows.some(row => row.id === question.question.id));

    await b(page.locator("#main"), "返回待我处理").click();
    await b(list().filter({ hasText: "枫叶归档口径" }), "回原话题").click();
    await b(page.locator(".threadpane"), "待审批").waitFor();
    await command("message.withdraw", { space: space.id, channel: room.id, id: approvedTask.origin });
    await b(page.locator(".threadpane"), "待审批").waitFor({ state: "hidden" });
    await until(actionList, rows => !rows.some(row => row.id === approval));
    const blocked = await request("/api/island/respond", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ space: space.id, kind: "approval", id: approval, response: "allow", requestId: randomUUID() }) });
    assert.equal(blocked.status, 400);
    assert.ok(!(await snapshot()).pendingProposals.some(row => row.id === approval), "撤权后图谱列表也不可回查");
    await assert.rejects(command("graph.confirm", { space: space.id, id: approval }), /不再可访问/);
    assert.deepEqual(pendingActions(await snapshot(), { id: "viewer", role: "viewer" }), []);
  }
  console.log("通过 Windows " + (baseline ? "旧版对照" : "待处理、重启、岛点击回原话题、未知撤回、问询处理及撤权"));
} catch (error) {
  if (page && shots) await screenshot("pending-error").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
