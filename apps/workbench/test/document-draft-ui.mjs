import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, chromium } from "playwright-core";
import { complete, initial, makeTask } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { fixtureTLS, until } from "./network-fixture.mjs";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const binary = process.env.MIRADESK_TEST_EXE;
const shots = process.env.DAILY_DRAFT_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const root = mkdtempSync(join(tmpdir(), "daily-issue92-"));
const data = join(root, "host");
mkdirSync(data);
let child, app, browser, page, sourceId, run, spaceId, channelName;
let stage = "准备原稿";
const errors = [];
const title = "科学的春天";
const path = "文章/科学的春天.md";
const paragraph = "窗台上的嫩叶在晨光里舒展。";
const original = "\uFEFF# 科学的春天\r\n\r\n" + paragraph +
  "\r\n\r\n> 观察比猜测可靠。\r\n\r\n| 季节 | 观察 |\r\n| :--- | ---: |\r\n| 春天 | 嫩叶 |\r\n\r\n" +
  "[观察资料][reference]\r\n\r\n[reference]: https://example.org/observations \"课堂阅读\"\r\n\r\n" +
  "\x60\x60\x60md\r\n保留代码块中的空行。\r\n\r\n示例\r\n\x60\x60\x60\r\n";
const rival = original.replace(paragraph, "另一位助手在傍晚重新观察了嫩叶。");
const mine = original.replace(paragraph, paragraph + " Local draft.");
const norm = text => text.replaceAll("\r\n", "\n");
const btn = (root, name) => root.getByRole("button", { name, exact: true });
const snap = async name => { if (shots) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" }); };
const editor = () => page.locator("#readerEditor");
const area = () => editor().locator("#copySource");
const conflict = () => editor().locator(".draft-conflict");
const dock = () => page.locator("#readerDock");
const bodyEditor = () => editor().locator("#copyEditor");
const file = { path, text: original };
const summary = { path: "交付说明.txt", text: "不是要改的文件。" };
const db = join(data, "workspace.json");
const state = initial(), s = state.spaces[0], room = s.channels[0], assistant = s.assistants[1];
synchronizePrivacy(s);
const task = makeTask(s, room, assistant, "完成《科学的春天》");
complete(s, task, "已交付春天观察记。", [summary, file]);
sourceId = task.versions[0]; run = task.id; spaceId = s.id; channelName = room.name;
const source = s.docs.find(doc => doc.id === sourceId);
source.libraryFinal = { revision: 1, actorId: "owner", author: "我", at: new Date().toISOString() };
writeFileSync(db, JSON.stringify(state));
const tls = await fixtureTLS(root);
const socket = net.createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const base = "http://127.0.0.1:" + port, paired = "https://127.0.0.1:" + tls.port;
const env = { ...process.env, DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: String(port),
  DAILY_WORKBENCH_LAN_IP: "127.0.0.1", DAILY_WORKBENCH_LAN_PORT: String(tls.port),
  DAILY_WORKBENCH_TLS_CERT: tls.cert, DAILY_WORKBENCH_TLS_KEY: tls.key };
delete env.ELECTRON_RUN_AS_NODE;
const api = async (path, body) => {
  const response = await fetch(base + path, body && { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
};
const packet = (op, params) => ({ requestId: crypto.randomUUID(), op, params: { space: spaceId, ...params } });
const command = (op, params) => api("/api/command", packet(op, params));
const snapshot = async () => (await api("/api/state")).data.spaces[0];
async function start() {
  const args = ["test/host-fixture.mjs", "--regression-license",
    ...(binary ? [join(dirname(binary), "resources", "app", "host.mjs")] : [])];
  child = spawn(process.execPath, args, { cwd, env, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  child.stderr.on("data", chunk => process.stderr.write(chunk));
  await until(async () => {
    try { return (await api("/api/health")).data.app; } catch { return null; }
  }, value => value === "daily-workbench");
}
async function stop() {
  if (child && child.exitCode === null) {
    const finished = once(child, "exit");
    child.kill();
    await finished;
  }
  child = null;
}
async function launch() {
  app = await _electron.launch({ cwd, executablePath: binary || process.env.DAILY_TEST_SOURCE_ELECTRON,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(root, "desktop")], env });
  page = await workbenchWindow(app, base);
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.setViewportSize({ width: 1500, height: 900 });
}
async function chat() {
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator("#side").getByRole("button", { name: new RegExp(channelName) }).first().click();
}
async function open(id, index) {
  await page.locator('#main [data-act="doc"][data-id="' + id + '"]').first().click();
  await dock().locator("#documentReaderFile").selectOption(String(index));
  await dock().locator('[data-act="reader.edit"]').click();
}
async function editOpened() {
  await dock().locator('[data-act="reader.edit"]').click();
}
async function raw() {
  if (await area().isHidden()) await editor().locator("#copyMode").click();
}
try {
  await start();
  const deniedSummary = await command("doc.revise", {
    id: sourceId, fileIndex: -1, path: source.title, expectedRevision: 1, title, body: "写入交付摘要",
  });
  assert.equal(deniedSummary.status, 400);
  await launch();
  await chat();
  await open(sourceId, 1);
  const block = bodyEditor().getByRole("textbox").filter({ hasText: paragraph });
  await block.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Local draft.");
  await page.keyboard.press("Control+z");
  assert.ok(!(await block.innerText()).includes("Local draft."));
  await page.keyboard.press("Control+y");
  assert.ok((await block.innerText()).includes("Local draft."));
  await raw();
  assert.equal(await area().inputValue(), norm(mine));
  for (const [tool, inserted] of [["插入链接", "[链接文字](https://example.com)"], ["插入表格", "| 标题 | 内容 |"]]) {
    await area().press("Control+End");
    await btn(editor(), tool).click();
    assert.ok((await area().inputValue()).includes(inserted));
    await area().press("Control+z");
    assert.equal(await area().inputValue(), norm(mine));
  }
  const initialCount = (await snapshot()).docs.length;
  await btn(dock(), "关闭预览").click();
  await page.locator("#draft").fill("聊天输入仍然可用");
  await open(sourceId, 1);
  await editor().getByRole("status").getByText("已恢复本机草稿").waitFor();
  assert.equal(await area().inputValue(), norm(mine));
  assert.equal((await snapshot()).docs.length, initialCount);
  await btn(dock(), "返回阅读").click();
  await editOpened();
  await raw();

  stage = "宿主断开、退出和恢复";
  await stop();
  await btn(dock(), "保存版本").click();
  await editor().getByRole("alert").getByText(/宿主未响应/).waitFor();
  await snap("01-offline-retained");
  await app.close();
  app = undefined;
  // Simulate a second assistant publishing the next delivery while the local device is offline.
  // complete() is the production model transition; the fixture supplies the assistant's text.
  const competing = JSON.parse(readFileSync(db, "utf8"));
  const competingSpace = competing.spaces[0], competingTask = competingSpace.tasks.find(t => t.id === run);
  const writer = competingTask.assistant;
  competingTask.assistant = competingSpace.assistants[0].id;
  complete(competingSpace, competingTask, "另一位助手的第二稿。", [{ path, text: rival }, summary]);
  competingTask.assistant = writer;
  const newer = competingTask.versions[1];
  writeFileSync(db, JSON.stringify(competing));
  await start();
  await launch();
  await chat();
  await open(sourceId, 1);
  await editor().getByRole("status").getByText("已恢复本机草稿").waitFor();
  assert.equal(await area().inputValue(), norm(mine));
  await snap("02-restart-recovered");
  await btn(dock(), "保存版本").click();
  await conflict().getByRole("heading", { name: "正文版本冲突" }).waitFor();
  const localComparison = conflict().locator(".draft-comparison").filter({ has: page.getByRole("heading", { name: "我的草稿", exact: true }) });
  const currentComparison = conflict().locator(".draft-comparison").filter({ has: page.getByRole("heading", { name: "助手新版", exact: true }) });
  assert.match(await localComparison.locator(".draft-removed").innerText(), /Local draft\./);
  assert.match(await currentComparison.locator(".draft-added").innerText(), /另一位助手在傍晚/);
  assert.doesNotMatch(await conflict().innerText(), /@@|原行|新行/);
  assert.ok(await conflict().locator(".patchTable").isHidden());
  assert.ok(await btn(dock(), "保存版本").isDisabled());
  await snap("03-version-conflict");
  const technical = conflict().getByText("查看技术差异", { exact: true });
  await technical.click();
  assert.ok(await conflict().locator(".patchTable").isVisible());
  await technical.click();
  assert.ok(await conflict().locator(".patchTable").isHidden());
  await btn(conflict(), "保留我的草稿").click();
  assert.equal(await area().inputValue(), norm(mine));

  stage = "宿主确认写入后回执丢失，重启重送";
  let firstRequest, firstResult;
  await page.route("**/api/command", async route => {
    const request = route.request().postDataJSON();
    if (request?.op !== "doc.revise" || request.params.id !== newer) return route.continue();
    firstRequest = request.requestId;
    firstResult = await (await route.fetch()).json();
    await route.abort();
  });
  await btn(dock(), "保存版本").click();
  await editor().getByRole("alert").getByText(/宿主未响应/).waitFor();
  let space = await snapshot();
  assert.ok(firstRequest && firstResult.id);
  assert.equal(space.docs.filter(doc => doc.editSource?.docId === newer).length, 1);
  await app.close();
  app = undefined;
  await stop();
  await start();
  await launch();
  await chat();
  await open(sourceId, 1);
  await editor().getByRole("status").getByText("已恢复本机草稿").waitFor();
  assert.equal(await area().inputValue(), norm(mine));
  const retry = page.waitForRequest(request => request.url().endsWith("/api/command") &&
    request.postDataJSON()?.op === "doc.revise");
  await btn(dock(), "保存版本").click();
  assert.equal((await retry).postDataJSON().requestId, firstRequest);
  await dock().locator("#readerTitle").getByText("科学的春天 私人续稿.md").waitFor();
  space = await snapshot();
  const saved = space.docs.find(doc => doc.editSource?.docId === newer);
  assert.equal(saved.id, firstResult.id);
  assert.equal(saved.privateOwner, "owner");
  assert.equal(saved.revision, 1);
  assert.equal(saved.body, mine);
  assert.deepEqual(saved.editSource, { docId: newer, revision: 2, fileIndex: 0, path });
  assert.equal(space.docs.find(doc => doc.id === sourceId).files[1].text, original);
  assert.equal(space.docs.find(doc => doc.id === sourceId).libraryFinal.revision, 1);
  assert.equal(space.docs.find(doc => doc.id === newer).files[0].text, rival);
  assert.equal(space.items.length, 0);
  await snap("04-private-version");

  stage = "私人续稿的下一版和采用助手稿";
  await editOpened();
  await raw();
  await area().fill(norm(mine).replace("| 春天 | 嫩叶 |", "| 春天 | 新叶 |"));
  await btn(dock(), "保存版本").click();
  await dock().locator("#documentPreview").getByText("新叶", { exact: true }).waitFor();
  space = await snapshot();
  assert.equal(space.docs.find(doc => doc.id === saved.id).revision, 2);
  assert.equal(space.docs.find(doc => doc.id === saved.id).body, mine.replace("| 春天 | 嫩叶 |", "| 春天 | 新叶 |"));
  assert.equal(space.docs.filter(doc => doc.editSource?.docId === newer).length, 1);
  const history = await api("/api/library?" + new URLSearchParams({ space: spaceId, id: saved.id, to: "1" }));
  assert.equal(history.status, 200);
  assert.equal(history.data.body, mine);
  await btn(dock(), "关闭预览").click();
  await open(sourceId, 1);
  await raw();
  assert.equal(await area().inputValue(), norm(original));
  await btn(dock(), "保存版本").click();
  await conflict().getByRole("heading", { name: "正文版本冲突" }).waitFor();
  await btn(conflict(), "采用新版").click();
  assert.equal(await area().inputValue(), norm(rival));
  await btn(dock(), "返回阅读").click();
  await editOpened();
  await editor().getByRole("status").getByText("已恢复本机草稿").waitFor();
  assert.equal(await area().inputValue(), norm(rival));
  assert.equal((await snapshot()).docs.length, initialCount + 2);

  stage = "配对访客读稿和宿主拒绝写入";
  const member = (await command("member.save", { name: "只读试用者", role: "viewer" })).data.id;
  const invite = await api("/api/pairing", { space: spaceId, member });
  assert.equal(invite.status, 200);
  browser = await chromium.launch({ channel: "chrome" });
  const guest = await browser.newPage({ ignoreHTTPSErrors: true });
  guest.setDefaultTimeout(10000);
  await guest.goto(paired + "/pair");
  await guest.locator('[name="code"]').fill(invite.data.code);
  await btn(guest, "连接").click();
  await guest.locator('#rail [data-id="chat"]').click();
  await guest.locator("#side").getByRole("button", { name: new RegExp(channelName) }).first().click();
  await guest.locator('#main [data-act="doc"][data-id="' + sourceId + '"][data-file-index="1"]').first().click();
  await guest.locator("#documentPreview").getByText(paragraph).waitFor();
  assert.equal(await guest.locator('#readerDock [data-act="reader.edit"]').count(), 0);
  const guestState = await guest.evaluate(async () => (await (await fetch("/api/state")).json()).spaces[0]);
  assert.ok(!guestState.docs.some(doc => doc.id === saved.id));
  const guestWrite = await guest.evaluate(async data => (await fetch("/api/command", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data),
  })).status, packet("doc.revise", { id: sourceId, fileIndex: 1, path, expectedRevision: 1, title, body: "越权写入" }));
  assert.equal(guestWrite, 403);
  if (shots) await guest.screenshot({ path: join(shots, "05-guest-read-only.png"), animations: "disabled" });
  assert.deepEqual(errors, []);
  assert.equal((await snapshot()).items.length, 0);
  console.log(JSON.stringify({ portable: Boolean(binary), spaceId, run, sourceId, newer, privateDraft: saved.id,
    originalFinal: 1, privateRevisions: [1, 2], replayRequest: firstRequest, sourceIndexChange: [1, 0],
    deniedSummary: 400, guestWrite, items: 0, shots }));
} catch (error) {
  if (page && existsSync(root)) await snap("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await browser?.close(); } finally {
    try { await app?.close(); } finally {
      await stop();
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}
