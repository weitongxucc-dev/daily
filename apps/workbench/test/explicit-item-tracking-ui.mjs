// Run with node test/explicit-item-tracking-ui.mjs on a host with Electron installed.
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const title = "首次响应诊断 I-01 / W-17";
const privateTitle = "私信整理演练资料";
const evidence = "W-17 记录提交 09:00，首次人工响应 09:12。";
const h = await host("explicit-item-tracking");
let app;
let stage = "准备两条已交付的会话";

const action = (root, name, id) => root.locator(`[data-act="${name}"][data-id="${id}"]`);
const button = (root, name) => root.getByRole("button", { name, exact: true });
const rail = (page, id) => page.locator(`#rail [data-id="${id}"]`);

async function itemList(page) {
  await rail(page, "items").click();
  await action(page.locator("#side"), "plans.items", "all").click();
  return page.locator("#main .dp-item");
}

async function openDelivery(page, link, version) {
  const dialog = page.locator("#readerDock");
  await link.click();
  await dialog.locator(".docmeta").getByText(`第 ${version} 稿`, { exact: false }).waitFor();
  await page.locator("#readerDock").locator("#documentPreview").getByText(evidence, { exact: false }).first().waitFor();
  await page.locator("#readerDock").locator('[data-act="reader.close"]').first().click();
  await dialog.waitFor({ state: "hidden" });
}

async function assertNoItems(entry) {
  assert.equal((await h.snapshot()).items.length, 0, `${entry}不应产生正式事项`);
}

try {
  const state = await h.snapshot();
  const assistant = state.assistants.find((a) => a.engine === "local");
  const direct = state.channels.find((c) => c.assistantId === assistant.id);
  const channel = state.channels.find((c) => !c.assistantId);
  const interview = await h.command("doc.save", { title: "I-01 合成访谈", body: "受访者称响应均超过半小时。" });
  const workbook = await h.command("doc.save", { title: "W-17 合成工单", body: evidence });
  const privateId = await h.command("task.create", { channel: direct.id, assistant: assistant.id, text: privateTitle });
  const origin = await h.command("message.send", {
    channel: channel.id,
    text: `@${assistant.name} ${title}`,
    docs: [interview, workbook],
  });
  const taskId = await h.command("task.create", {
    channel: channel.id, assistant: assistant.id, origin, text: title,
  });
  const currentTask = async () => (await h.snapshot()).tasks.find((task) => task.id === taskId);
  await until(h.snapshot, (s) => [privateId, taskId].every((id) => s.tasks.find((task) => task.id === id)?.versions.length));
  await h.command("session.enqueue", { id: taskId, text: "保留两个可核对的时间戳。" });
  const task = await until(currentTask, (task) => task.versions.length === 2);
  const draft = task.versions[1];
  const viewerId = await h.command("member.save", { name: "交付查看者", role: "viewer" });
  await assertNoItems("已交付的私信和频道会话");

  app = await _electron.launch({
    cwd,
    args: [".", "--disable-gpu", "--user-data-dir=" + join(h.folder, "ui")],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(h.base).port, DAILY_WORKBENCH_DATA: h.folder },
  });
  const owner = await workbenchWindow(app, h.base);
  const errors = [];
  owner.on("pageerror", (err) => errors.push(err.message));
  owner.setDefaultTimeout(12000);
  const main = owner.locator("#main");
  const side = owner.locator("#side");
  const dialog = owner.getByRole("dialog");
  const heading = main.getByRole("heading", { name: title, exact: true, level: 1 });
  const source = owner.locator("#msg-" + origin);

  stage = "从原频道话题阅读第 2 稿";
  await rail(owner, "chat").click();
  await side.getByRole("button", { name: /工作频道/ }).first().click();
  await source.hover();
  await source.getByRole("button",{name:"在话题中回复",exact:true}).click();
  const thread = owner.locator(".threadpane");
  await openDelivery(owner, action(thread, "doc", draft), 2);
  await button(owner, "关闭话题").click();
  await assertNoItems("关闭频道话题中的交付");

  stage = "从会话列表阅读同一稿并回原消息";
  await rail(owner, "tasks").click();
  await action(side, "task", taskId).first().click();
  await heading.waitFor();
  await openDelivery(owner, action(main, "doc", draft).first(), 2);
  await button(main, "回原消息").click();
  await source.waitFor();
  await assertNoItems("从会话列表打开交付并返回");

  stage = "从事项列表打开标记为会话的行，正式事项仍是零";
  let rows = await itemList(owner);
  const sharedRow = rows.filter({ hasText: title });
  const privateRow = rows.filter({ hasText: privateTitle });
  await sharedRow.getByText(/会话/).waitFor();
  await privateRow.getByText(/会话/).waitFor();
  await sharedRow.locator(".dp-itemopen").click();
  await heading.or(dialog).first().waitFor();
  await assertNoItems("点击事项列表中的会话行");
  await heading.waitFor();
  await openDelivery(owner, action(main, "doc", draft).first(), 2);
  await button(main, "回原消息").click();
  await source.waitFor();
  await assertNoItems("从事项列表阅读交付并返回");

  stage = "真实 HTTPS 配对查看者能阅读共享交付，但无转换操作";
  const invitation = await fetch(h.base + "/api/pairing", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ space: state.id, member: viewerId }),
  });
  assert.equal(invitation.status, 200);
  const { code } = await invitation.json();
  const window = app.waitForEvent("window");
  await app.evaluate(({ BrowserWindow, session }, url) => {
    const profile = session.fromPartition("explicit-item-viewer");
    profile.setCertificateVerifyProc((req, callback) => callback(req.hostname === "127.0.0.1" ? 0 : -3));
    const viewer = new BrowserWindow({ width: 1100, height: 800, webPreferences: { session: profile } });
    void viewer.loadURL(url);
  }, h.origin + "/pair");
  const viewer = await window;
  viewer.on("pageerror", (err) => errors.push(err.message));
  viewer.setDefaultTimeout(12000);
  await viewer.getByLabel("本机显示的配对码").fill(code);
  await button(viewer, "连接").click();
  const viewerRows = await itemList(viewer);
  const viewerRow = viewerRows.filter({ hasText: title });
  await viewerRow.getByText(/会话/).waitFor();
  assert.equal(await viewerRows.filter({ hasText: privateTitle }).count(), 0);
  assert.equal(await button(viewerRow, "转为事项").count(), 0);
  await viewerRow.locator(".dp-itemopen").click();
  const viewerMain = viewer.locator("#main");
  await viewerMain.getByRole("heading", { name: title, exact: true, level: 1 }).waitFor();
  await openDelivery(viewer, action(viewerMain, "doc", draft).first(), 2);
  assert.equal(await button(viewerMain, "转为事项").count(), 0);
  await assertNoItems("查看者阅读交付");

  stage = "只有显式确认转为事项才产生 T-1";
  const goal = await h.command("item.goalCreate", { title: "核对响应时间" });
  rows = await itemList(owner);
  await action(side, "plans.items", "goal:" + goal).waitFor();
  await rows.filter({ hasText: title }).waitFor();
  assert.equal(await button(rows, "设置目标").count(), 0, "会话行不能设置目标");
  await assertNoItems("创建目标");
  await button(rows.filter({ hasText: title }), "转为事项").click();
  assert.equal(await dialog.getByLabel("事项标题").inputValue(), title);
  assert.equal(await dialog.getByLabel("负责人").inputValue(), assistant.id);
  await assertNoItems("打开转换表单");
  await button(dialog, "创建事项").click();
  await dialog.getByRole("heading", { name: /T-1.*首次响应诊断/ }).waitFor();
  const items = (await h.snapshot()).items;
  assert.equal(items.length, 1);
  const [item] = items;
  assert.equal(item.seq, 1);
  assert.equal(item.channel, channel.id);
  assert.equal(item.message, origin);
  assert.equal(item.owner, assistant.id);
  assert.equal(item.task, taskId);
  assert.deepEqual(item.sourceSession, { task: taskId, doc: draft, version: 2 });

  stage = "重试复用 T-1，新稿不会替换转换时固定的第 2 稿";
  assert.equal(await h.command("item.trackTask", { task: taskId }), item.id);
  assert.equal((await h.snapshot()).items.length, 1);
  await h.command("session.enqueue", { id: taskId, text: "补记第三稿的复查说明。" });
  await until(currentTask, (task) => task.versions.length === 3);
  assert.deepEqual((await h.snapshot()).items[0].sourceSession, item.sourceSession);
  await openDelivery(owner, button(dialog, "转为事项时的第 2 稿"), 2);
  rows = await itemList(owner);
  const formalRow = rows.filter({ hasText: title });
  await formalRow.getByText(/T-1/).waitFor();
  assert.equal(await formalRow.count(), 1);
  await button(formalRow, "设置目标").click();
  await dialog.locator('select[name="goal"]').selectOption(goal);
  await button(dialog, "保存").click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await h.snapshot()).items[0].goal, goal);

  stage = "正式列表、来源消息和工作会话均链接到同一条 T-1";
  const itemDetail = dialog.locator(`[data-item-detail="${item.id}"]`);
  await formalRow.locator(".dp-itemopen").click();
  await itemDetail.waitFor();
  await button(dialog, "查看来源消息").click();
  await action(source, "plan.detail", item.id).click();
  await itemDetail.waitFor();
  await button(dialog, "查看会话 · " + title).click();
  await heading.waitFor();
  await action(main.locator(".session-items"), "plan.detail", item.id).click();
  await itemDetail.waitFor();
  assert.deepEqual(errors, []);
  console.log("Electron 已验证三处阅读入口零写入、配对查看者、显式转换、锁定稿次、重复转换及正式事项目标。");
} catch (error) {
  throw Error(stage + "：" + error.message, { cause: error });
} finally {
  try {
    await app?.close();
  } finally {
    await h.close();
  }
}
