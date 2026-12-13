import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { sourceHtmlFrame } from "./html-reader-test-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const executablePath = binary || process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(executablePath, "请指定 MIRADESK_TEST_EXE 或 DAILY_TEST_SOURCE_ELECTRON");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const sourcePreview = process.env.DAILY_TEST_HTML_PREVIEW || join(cwd, "public/html-preview.js");
const shots = process.env.DAILY_HTML_SELECTION_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const scratch = mkdtempSync(join(tmpdir(), "daily-html-entry-"));
const cli = join(scratch, "node_modules/@anthropic-ai/claude-code/cli.js");
const paths = ["甲组/科学的春天.html", "乙组/科学的春天.html", "乙组/spring.css"];
const paper = { delivery: "两组独立观察稿。", primaryFile: paths[1], files: [
  { path: paths[0], text: '<!doctype html><h1>甲组观察</h1><p>原件来自甲组。</p>' },
  { path: paths[1], text: '<!doctype html><html><head><link rel="stylesheet" href="./spring.css"></head>' +
    '<body><h1>乙组观察</h1><p>原件来自乙组。</p></body></html>' },
  { path: paths[2], text: "h1 { color: rgb(28, 88, 141); }" },
] };
mkdirSync(dirname(cli), { recursive: true });
writeFileSync(cli, 'if (process.argv.includes("--version")) console.log("1.0.0 test"); else ' +
  'console.log(' + JSON.stringify(JSON.stringify({ type: "result", subtype: "success", result: JSON.stringify(paper) })) + ');\n');
process.env.PATH = scratch + delimiter + process.env.PATH;
const h = await host("html-entry", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page, stage = "启动隔离工作台";
const snap = async name => {
  if (shots && page) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
};

try {
  const initial = await h.snapshot();
  const writer = initial.assistants.find(bot => bot.engine === "claude");
  const dm = initial.channels.find(room => room.assistantId === writer.id && room.privateOwner === "owner").id;
  const general = initial.channels.find(room => !room.assistantId && !room.team).id;
  app = await _electron.launch({
    executablePath, cwd, args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(scratch, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port },
  });
  page = await workbenchWindow(app, h.base);
  if (!binary) await sourceHtmlFrame(page, h.base);
  page.setDefaultTimeout(10000);
  if (!binary) {
    await page.route("**/html-preview.js", route => route.fulfill({ path: sourcePreview, contentType: "text/javascript" }));
    await page.route("**/html-reader-selection.js", route =>
      route.fulfill({ path: join(cwd, "public/html-reader-selection.js"), contentType: "text/javascript" }));
  }
  await page.setViewportSize({ width: 1450, height: 900 });
  await page.locator('#rail [data-id="chat"]').click();
  const room = id => page.locator('#side [data-id="' + id + '"]').first().click();
  await room(dm);
  const draft = page.locator("#draft");
  await draft.fill("保留的合成聊天草稿");
  await draft.click();

  stage = "窗口在前台时自动打开乙组 HTML 主稿";
  const taskId = await h.command("task.create", { channel: dm, assistant: writer.id, text: "只交付隔离合成 HTML" });
  const state = await until(h.snapshot, value => value.tasks.find(row => row.id === taskId)?.versions.length === 1);
  const id = state.tasks.find(row => row.id === taskId).versions[0];
  const dock = page.locator("#readerDock");
  const fileChoice = dock.getByLabel("切换文件");
  const view = () => page.frameLocator("#readerDock iframe");
  await view().getByRole("heading", { name: "乙组观察", exact: true }).waitFor();
  assert.equal(await fileChoice.inputValue(), "1");
  assert.equal(state.docs.find(row => row.id === id).primaryFile, paths[1]);
  assert.equal(await draft.inputValue(), "保留的合成聊天草稿");
  assert.equal(await draft.evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator("dialog[open]").count(), 0);
  const betaStyle = await view().getByRole("heading").evaluate(node => node.ownerDocument.defaultView.getComputedStyle(node).color);
  assert.equal(betaStyle, "rgb(28, 88, 141)", "原版应加载乙组相对 CSS");
  await snap("03-html-entry-auto");

  stage = "消息文件行与右栏文件切换保留原下标";
  await dock.getByRole("button", { name: "关闭预览" }).click();
  await page.locator('#main [data-act="doc"][data-id="' + id + '"][data-file-index="0"]').click();
  await view().getByRole("heading", { name: "甲组观察", exact: true }).waitFor();
  await fileChoice.selectOption("1");
  await view().getByRole("heading", { name: "乙组观察", exact: true }).waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.equal(await draft.inputValue(), "保留的合成聊天草稿");
  await room(general);
  await dock.waitFor({ state: "hidden" });
  assert.equal(await dock.locator("iframe").count(), 0);
  console.log(JSON.stringify({ packaged: Boolean(binary), primary: paths[1], betaStyle, focus: "保留", items: (state.items || []).length }));
} catch (error) {
  await snap("failed-entry").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try {
    if (app) await app.close();
    await h.close();
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
  }
}
