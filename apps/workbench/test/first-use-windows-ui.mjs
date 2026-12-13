import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const binary = resolve(process.env.MIRADESK_TEST_EXE || join(root, "release", "Daily-" + version + "-win-x64", "Daily.exe"));
assert.equal(process.platform, "win32");
assert.equal(basename(binary), "Daily.exe");
const packedHost = join(dirname(binary), "resources", "app", "host.mjs");
const fixture = join(root, "test", "host-fixture.mjs");
const folder = mkdtempSync(join(tmpdir(), "daily-first-use-"));
const shots = process.env.MIRADESK_TEST_SCREENSHOTS;
const server = net.createServer().listen(0, "127.0.0.1");
await once(server, "listening");
const port = server.address().port;
await new Promise((done) => server.close(done));
const base = "http://127.0.0.1:" + port;
const profile = join(folder, "profile");
mkdirSync(profile);
if (shots) mkdirSync(shots, { recursive: true });
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(systemroot|windir|path|pathext|comspec|temp|tmp|programfiles(?:\(x86\))?|systemdrive)$/i.test(key))),
  USERPROFILE: profile, APPDATA: profile, LOCALAPPDATA: profile,
  DAILY_WORKBENCH_DATA: join(folder, "data"), DAILY_WORKBENCH_PORT: String(port), DAILY_WORKBENCH_LAN_IP: "",
};
let host, desktop, page;
const pids = [];
const errors = [];
const snapshot = async () => {
  const response = await fetch(base + "/api/state");
  assert.equal(response.status, 200);
  return (await response.json()).spaces;
};
async function open(active) {
  host = spawn(binary, active ? [fixture, "--regression-license", packedHost] : [packedHost], {
    env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, windowsHide: true, stdio: ["ignore", "pipe", "ignore"],
  });
  await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(Error("宿主启动超时")), 15000);
    host.once("error", (error) => { clearTimeout(timer); fail(error); });
    host.once("exit", (code) => { clearTimeout(timer); fail(Error("宿主已退出 " + code)); });
    host.stdout.on("data", (chunk) => {
      if (String(chunk).includes("Daily " + base)) { clearTimeout(timer); ok(); }
    });
  });
  desktop = await _electron.launch({
    cwd: root, executablePath: binary, env, args: ["--disable-gpu", "--user-data-dir=" + join(folder, "ui")],
  });
  pids.push({ host: host.pid, desktop: desktop.process().pid });
  assert.equal(await desktop.evaluate(({ app }) => app.isPackaged), true);
  page = await workbenchWindow(desktop, base);
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.locator("#draft").waitFor();
}
async function close() {
  try { await desktop?.close(); } finally {
    desktop = null;
    if (host && host.exitCode === null && !host.signalCode) {
      const exited = once(host, "exit");
      host.kill();
      await exited;
    }
    host = null;
  }
}
function assertEmpty(space) {
  for (const rows of [space.tasks, space.items, space.docs, space.schedules])
    assert.deepEqual(rows, []);
  assert.ok(space.channels.every((channel) => channel.messages.length === 0));
}
const button = (parent, name) => parent.getByRole("button", { name, exact: true });
const dialog = () => page.getByRole("dialog");
const spaces = () => page.locator('#rail [data-act="spaces"]').click();
const spaceMenu = () => page.getByRole("dialog", { name: "工作空间", exact: true });
async function selectSpace(id) {
  await spaces();
  await spaceMenu().locator('.space-menu-results [data-space-id="' + id + '"]').last().click();
  await spaceMenu().waitFor({ state: "hidden" });
}
const request = "请归档 W-17 首次响应记录";
const file = "W-17.csv";
const csv = "工单,提交,首次响应\nW-17,09:00,09:12";
let stage = "全新未激活的正式工作台";
try {
  await open(false);
  const [initial] = await snapshot();
  assertEmpty(initial);
  await page.getByText(/尚未激活 Daily/).waitFor();
  await button(page, "输入邀请码").click();
  await dialog().getByText("未激活", { exact: true }).waitFor();
  await close();

  stage = "授予隔离回归许可后，在空空间发出第一条私信";
  await open(true);
  assert.equal((await snapshot())[0].id, initial.id);
  await spaces();
  await button(spaceMenu(), "＋ 新建空间").click();
  await dialog().getByLabel("新空间名称").fill("W-17 现场");
  await button(dialog(), "创建空间").click();
  await dialog().waitFor({ state: "hidden" });
  const workspace = (await snapshot()).find((space) => space.name === "W-17 现场");
  assertEmpty(workspace);
  const assistant = workspace.assistants.find((entry) => entry.engine === "local");
  const direct = workspace.channels.find((entry) => entry.assistantId === assistant.id);
  await button(page, "按职责找助手").click();
  await dialog().getByRole("button", { name: new RegExp(assistant.name) }).click();
  await page.getByText("给" + assistant.name + "发条消息", { exact: true }).waitFor();
  const choosing = page.waitForEvent("filechooser");
  await page.locator('#composer [data-act="mailUpload"]').click();
  await (await choosing).setFiles({ name: file, mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.locator("#composer .contextchip").getByText(file, { exact: false }).waitFor();
  await page.locator("#draft").fill(request);
  await button(page.locator("#composer"), "发送").click();
  await page.getByText(request, { exact: true }).first().waitFor();
  await page.waitForFunction(async (sid) => (await (await fetch("/api/state")).json()).spaces
    .find((space) => space.id === sid).tasks.some((row) => row.versions.length > 0), workspace.id);
  const created = (await snapshot()).find((space) => space.id === workspace.id);
  const origin = created.channels.find((row) => row.id === direct.id).messages.find((row) => row.body === request);
  const original = created.docs.find((row) => row.title === file);
  assert.deepEqual(origin.docs, [original.id]);
  assert.equal(original.body, csv);
  const source = () => page.locator("#msg-" + origin.id);
  stage = "从原消息显式创建一条可跟踪事项";
  await source().hover();
  await button(source(), "更多").click();
  const messageMenu = page.locator("#messageMenu");
  await button(messageMenu, "工作操作").click();
  await button(messageMenu, "转为事项").click();
  await button(dialog(), "创建事项").click();
  await dialog().getByRole("heading", { name: /T-1/ }).waitFor();
  await dialog().locator('[data-act="dismiss"]').first().click();
  const [item] = (await snapshot()).find((space) => space.id === workspace.id).items;
  assert.equal(item.message, origin.id);
  assert.equal(item.channel, direct.id);
  stage = "跨空间切回同一私信";
  await selectSpace(initial.id);
  await page.getByText("要请哪位助手帮忙？", { exact: true }).waitFor();
  assert.equal(await source().count(), 0);
  assertEmpty((await snapshot()).find((space) => space.id === initial.id));
  await selectSpace(workspace.id);
  await source().waitFor();
  await close();

  stage = "完全退出后从原目录重启宿主与正式桌面";
  await open(true);
  await source().waitFor();
  assert.equal(new Set(pids.map((row) => row.host)).size, pids.length);
  assert.equal(new Set(pids.map((row) => row.desktop)).size, pids.length);
  stage = "受控读取故障后通过界面重试";
  let release;
  const loading = new Promise((done) => { release = done; });
  await page.route("**/api/state", async (route) => {
    await loading;
    await route.fulfill({ status: 503, body: "" });
  });
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByText("正在连接本地宿主…", { exact: true }).waitFor();
  } finally { release(); }
  await page.getByText(/暂时无法读取工作空间/).waitFor();
  await page.unrouteAll({ behavior: "wait" });
  await button(page, "重新连接").click();
  await source().waitFor();
  stage = "核对原话题、资料正文和关联事项";
  await source().hover();
  await button(source(), "在话题中回复").click();
  await page.locator(".threadpane").getByText(request, { exact: true }).first().waitFor();
  const reply = page.locator("#threadReply");
  await reply.fill("请继续核对提交时间");
  await page.locator('.threadpane [data-act="doc"]').first().click();
  const pane = page.locator("#readerDock");
  await pane.locator("#documentPreview").getByText(/W-17,09:00,09:12/).waitFor();
  assert.equal(await page.locator("dialog[open]").count(),0);
  // Wide windows keep the original topic beside its document.
  assert.equal(await reply.isVisible(), await page.evaluate(() => innerWidth > 760));
  if (await reply.isVisible()) {
    const topic = await reply.boundingBox(), document = await pane.boundingBox();
    assert.ok(topic.x + topic.width <= document.x);
    assert.equal(await reply.inputValue(), "请继续核对提交时间");
  }
  await page.keyboard.press("Escape");
  await reply.waitFor();
  assert.equal(await reply.inputValue(),"请继续核对提交时间");
  await button(page, "关闭话题").click();
  await source().locator('[data-act="doc"]').click();
  await page.locator("#readerDock").locator("#documentPreview").getByText(/W-17,09:00,09:12/).waitFor();
  await page.locator("#readerDock").locator('[data-act="reader.close"]').first().click();
  await source().locator('[data-act="plan.detail"]').click();
  await dialog().locator('[data-item-detail="' + item.id + '"]').waitFor();
  if (shots) await page.screenshot({ path: join(shots, "windows-first-use-reopened.png") });
  const final = (await snapshot()).find((space) => space.id === workspace.id);
  assert.deepEqual(final.items.map((row) => row.id), [item.id]);
  assert.deepEqual(final.tasks.map((row) => row.id), created.tasks.map((row) => row.id));
  assert.deepEqual(final.docs.map((row) => row.id), created.docs.map((row) => row.id));
  assert.equal(final.docs.find((row) => row.id === original.id).body, csv);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ build: version, pids, space: workspace.id, assistant: assistant.name, room: direct.id,
    topic: origin.id, attachment: original.id, item: item.id, temporaryReadFailureRecovered: true }));
} catch (error) {
  throw Error(stage + "：" + error.message, { cause: error });
} finally {
  try { await close(); } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); }
}
