import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { fixtureTLS, host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const executablePath = binary || process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(executablePath, "请指定 MIRADESK_TEST_EXE 或 DAILY_TEST_SOURCE_ELECTRON");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const sourceApp = resolve(process.env.DAILY_TEST_WEB_NATIVE_APP || cwd);
const shots = process.env.DAILY_WEB_TABS_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), "daily-web-tabs-ui-"));
const tls = await fixtureTLS(scratch);
const texts = { alpha: ["春天观察", "窗台上第一天出现了新芽。"], beta: ["整理记录", "第二份材料独立起草。"],
  next: ["观察补页", "复核需要测量日期。"] };
const server = https.createServer({ key: readFileSync(tls.key), cert: readFileSync(tls.cert) }, (req, res) => {
  const [title, body] = texts[req.url.slice(1)] || texts.alpha;
  res.writeHead(200, { "content-type": "text/html;charset=utf-8" });
  res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>' + title + '</title><style>' +
    'body{font:18px/1.7 system-ui;background:#e9f0e8;color:#1c3527}article{padding:24px} h1{font-size:28px}</style>' +
    '<article><h1>' + title + '</h1><a href="/next">补页</a><div style="height:470px"></div>' +
    '<p id="excerpt">' + body + '</p><div style="height:700px"></div></article></html>');
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const site = "https://127.0.0.1:" + server.address().port;
const h = await host("web-tabs", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page, stage = "启动隔离 Windows 工作台";
const shot = async (name) => {
  if (page && shots) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
};
const button = (scope, name) => scope.getByRole("button", { name, exact: true });

try {
  const baseWorkspace = await h.snapshot();
  const base = baseWorkspace.channels.find(row => !row.assistantId && !row.team).id;
  const threadId = await h.command("message.post", { channel: base, text: "观察实验话题：只带回一段材料" });
  const otherRoom = await h.command("channel.create", { name: "另一合成频道" });
  const otherSpace = await h.command("space.create", { name: "另一个网页试验空间" });
  app = await _electron.launch({ executablePath, cwd, args: [...(binary ? [] : [sourceApp]),
    "--disable-gpu", "--ignore-certificate-errors", "--user-data-dir=" + join(scratch, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port },
  });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(13000);
  if (!binary) {
    for (const name of ["desk-shell.js", "web-source-pane.js", "web-source-pane.css", "web-read-task-ui.js"]) {
      await page.route("**/" + name, route => route.fulfill({
        path: join(cwd, "public", name), contentType: name.endsWith(".css") ? "text/css" : "text/javascript",
      }));
    }
    await page.reload();
  }
  const win = await app.browserWindow(page);
  await win.evaluate(window => { window.setSize(1500, 920); window.show(); });
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator('#side [data-id="' + base + '"]').first().click();
  const topicButton = id => page.locator('#msg-' + id + ' [data-act="thread"]').first();
  await topicButton(threadId).click();
  await page.locator("#threadReply").fill("保留这个话题的合成草稿");
  const openDrawer = () => page.locator('#toolrail [data-id="browser"]').click();
  await openDrawer();

  // Exercise the B→C boundary and its overlay without handing data to a real assistant.
  await page.evaluate(() => {
    window.sourceEvents = [];
    window.addEventListener("daily:web-source", event => {
      event.stopImmediatePropagation();
      sourceEvents.push(event.detail);
      const cover = document.createElement("div");
      cover.id = "fixtureWebReview";
      cover.dataset.webReview = "";
      cover.textContent = "核对网页材料（隔离夹具）";
      document.querySelector("#main").prepend(cover);
    }, true);
    window.copiedScreenshotTypes = [];
    Object.defineProperty(navigator.clipboard, "write", { configurable: true, value: async items => {
      copiedScreenshotTypes.push(items[0].types);
    } });
  });
  const pane = page.locator("#dailyWebPane");
  const address = pane.getByRole("textbox", { name: "网页地址" });
  const tabs = pane.getByRole("tablist", { name: "网页标签" });
  const navigate = async path => {
    await address.fill(site + path);
    await address.press("Enter");
  };
  const readNative = () => win.evaluate(window => window.contentView.children
    .filter(view => view.webContents && !view.webContents.isDestroyed() && view.webContents !== window.webContents)
    .map(view => ({ title: view.webContents.getTitle(), visible: view.getVisible(),
      url: view.webContents.getURL(), bounds: view.getBounds() })));
  const active = title => until(readNative, rows => rows.some(row => row.visible && row.title === title));
  const hidden = () => until(readNative, rows => rows.length > 0 && rows.every(row => !row.visible));
  const nativeScript = code => win.evaluate(async (window, source) => {
    const view = window.contentView.children.find(view => view.getVisible() && view.webContents && view.webContents !== window.webContents);
    return await view.webContents.executeJavaScript(source);
  }, code);
  if (shots) await page.bringToFront();
  const eventCount = () => page.evaluate(() => sourceEvents.length);
  const cancelReview = () => page.evaluate(() => document.getElementById("fixtureWebReview")?.remove());

  stage = "拒绝不安全地址，打开两个原生标签并保留滚动";
  await pane.getByText("取材到话题 · 观察实验话题：只带回一段材料").waitFor();
  await address.fill("http://127.0.0.1/blocked");
  await address.press("Enter");
  await pane.getByText("请输入不含账号密码的 HTTPS 网址。").waitFor();
  assert.equal(await tabs.getByRole("tab").count(), 0);
  await navigate("/alpha");
  await active("春天观察");
  const scroll = await nativeScript("window.scrollTo(0, 485); window.scrollY");
  assert.ok(scroll > 400);
  await button(pane, "新建网页标签").click();
  await hidden();
  await navigate("/beta");
  await active("整理记录");
  assert.equal(await tabs.getByRole("tab").count(), 2);
  await tabs.getByRole("tab", { name: "整理记录" }).press("ArrowLeft");
  await active("春天观察");
  assert.ok(Math.abs(await nativeScript("window.scrollY") - scroll) < 1);
  await shot("01-web-tabs-two-pages");
  if (shots) await win.evaluate(async (window, path) => {
    const view = window.contentView.children.find(view => view.getVisible() && view.webContents !== window.webContents);
    const image = await view.webContents.capturePage();
    process.getBuiltinModule("node:fs").writeFileSync(path, image.toPNG());
  }, join(shots, "04-web-native-page.png"));
  await openDrawer();
  await pane.waitFor({ state: "detached" });
  await hidden();
  await openDrawer();
  await active("春天观察");
  assert.ok(Math.abs(await nativeScript("window.scrollY") - scroll) < 1);

  stage = "后退、前进和重新加载，关闭标签";
  await navigate("/next");
  await active("观察补页");
  await button(pane, "后退").click();
  await active("春天观察");
  await button(pane, "前进").click();
  await active("观察补页");
  await button(pane, "重新加载").click();
  await active("观察补页");
  await button(pane, "后退").click();
  await active("春天观察");
  await button(tabs, "关闭标签 整理记录").click();
  assert.equal(await tabs.getByRole("tab").count(), 1);
  await app.evaluate(({ shell }) => { shell.openExternal = async url => { globalThis.testExternalPage = url; }; });
  await button(pane, "在系统浏览器打开").click();
  await until(() => app.evaluate(() => globalThis.testExternalPage), url => url === site + "/alpha");

  stage = "无选区零交接，选文冻结话题且核对期间隐藏网页";
  await nativeScript("window.getSelection().removeAllRanges()");
  await button(pane, "引用选段").click();
  await pane.getByText("请先在网页中选中文字，再引用选段。").waitFor();
  assert.equal(await eventCount(), 0);
  await nativeScript("(function(){ const range = document.createRange(); range.selectNodeContents(document.getElementById('excerpt')); const sel=getSelection(); sel.removeAllRanges(); sel.addRange(range); })()");
  await button(pane, "引用选段").click();
  await page.locator("#fixtureWebReview").waitFor();
  await hidden();
  const [excerpt] = await page.evaluate(() => sourceEvents);
  assert.deepEqual([excerpt.kind, excerpt.title, excerpt.text, excerpt.url, excerpt.threadId],
    ["selection", "春天观察", texts.alpha[1], site + "/alpha", threadId]);
  assert.ok(Number.isFinite(Date.parse(excerpt.capturedAt)));
  await shot("02-web-source-review-hidden");
  await cancelReview();
  await topicButton(threadId).click();
  await page.locator("#threadReply").waitFor();
  await hidden();
  assert.equal(await page.locator("#threadReply").inputValue(), "保留这个话题的合成草稿");
  await openDrawer();
  await active("春天观察");
  assert.equal((await h.snapshot()).tasks.length, 0);

  stage = "只在本机预览截图，明确复制并支持取消";
  await button(pane, "截屏").click();
  await pane.getByRole("heading", { name: "截图预览" }).waitFor();
  await hidden();
  assert.equal(await eventCount(), 1);
  assert.ok(await pane.locator("canvas").evaluate(canvas => canvas.width > 10 && canvas.height > 10));
  await shot("03-web-shot-preview");
  await button(pane, "复制截图").click();
  await pane.getByText("已复制截图。").waitFor();
  assert.deepEqual(await page.evaluate(() => copiedScreenshotTypes), [["image/png"]]);
  await button(pane, "取消截图").click();
  await active("春天观察");

  stage = "回到话题草稿，换频道清除根，跨空间清空原生标签";
  await openDrawer();
  await topicButton(threadId).click();
  assert.equal(await page.locator("#threadReply").inputValue(), "保留这个话题的合成草稿");
  await button(page, "关闭话题").click();
  if (!await pane.isVisible()) await openDrawer();
  await pane.getByText("取材到对话 · " + baseWorkspace.channels.find(row => row.id === base).name, { exact: true }).waitFor();
  await page.locator('#side [data-id="' + otherRoom + '"]').first().click();
  await pane.getByText("取材到对话 · 另一合成频道", { exact: true }).waitFor();
  await pane.getByText("外网页面 · 127.0.0.1", { exact: true }).waitFor();
  await button(pane, "引用链接").click();
  await page.locator("#fixtureWebReview").waitFor();
  assert.equal(await page.evaluate(() => sourceEvents.at(-1).threadId), undefined);
  await cancelReview();
  await page.evaluate(url => window.dispatchEvent(new CustomEvent("daily:web-reopen", { detail: { url } })), site + "/beta");
  await active("整理记录");
  assert.equal(await tabs.getByRole("tab").count(), 2);
  await button(page, "切换工作空间").click();
  const menu = page.getByRole("dialog", { name: "工作空间", exact: true });
  await menu.waitFor();
  await hidden();
  await menu.locator('.space-menu-results [data-space-id="' + otherSpace + '"]').last().click();
  await menu.waitFor({ state: "hidden" });
  await until(readNative, rows => rows.length === 0);
  if (!await pane.count()) await openDrawer();
  assert.equal(await tabs.getByRole("tab").count(), 0);
  assert.equal(await address.inputValue(), "");
  console.log(JSON.stringify({ packaged: Boolean(binary), tabs: 2, threadId, screenshotEventsSent: 0,
    clipboardMime: "image/png (isolated receiver)", activeWorkspaceNativeViews: 0, models: 0 }));
} catch (error) {
  await shot("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await app?.close(); } finally {
    try { await h.close(); } finally {
      server.closeAllConnections();
      await new Promise(resolveClose => server.close(resolveClose));
      rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
    }
  }
}
