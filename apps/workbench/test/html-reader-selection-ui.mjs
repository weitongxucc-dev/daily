import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const executablePath = binary || process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(executablePath, "请指定 MIRADESK_TEST_EXE 或 DAILY_TEST_SOURCE_ELECTRON");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const shots = process.env.DAILY_HTML_SELECTION_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const h = await host("html-reader", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
const profile = mkdtempSync(join(tmpdir(), "daily-html-reader-"));
const target = { docId: "synthetic-html", fileIndex: 1, revision: 2, path: "乙组/科学的春天.html" };
const source = '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; form-action \'none\'">' +
  '<body><h1>科学的春天</h1><p id="first">两张卡文字相同</p><p hidden>隔离隐藏文字</p>' +
  '<p id="second">两张卡文字相同</p><table><caption>观察记录</caption>' +
  '<tr><td id="one">第一日</td><td id="two">看到新芽</td></tr></table>' +
  '<a href="#below">只读链接</a><p>向下滚动后核对引文。</p>' +
  '<hr>'.repeat(37) + '<p id="below">底部观察</p></body></html>';
let app, page, stage = "启动隔离工作台";
const snap = async name => {
  if (shots && page) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
};
try {
  app = await _electron.launch({
    executablePath, cwd, args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + profile],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port },
  });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(9000);
  await page.setViewportSize({ width: 1450, height: 900 });
  await page.locator('#rail [data-id="chat"]').click();
  const draft = page.locator("#draft");
  await draft.fill("仍在聊天输入中的合成草稿");
  await page.evaluate(async ({ source, target }) => {
    const { mountHtmlSelection, htmlBodyText } = await import("/html-reader-selection.js");
    const pane = document.getElementById("readerDock");
    pane.innerHTML = '<header><h2>科学的春天.html</h2><button type="button" id="readerHtmlSelect">圈选</button></header>' +
      '<div class="reader-scroll"><div id="documentPreview" data-html></div></div>';
    pane.hidden = false;
    pane.parentElement.dataset.reading = "true";
    window.htmlReviewCalls = [];
    window.htmlSelectionTarget = target;
    window.htmlSelectionAbort = new AbortController();
    window.htmlSelection = mountHtmlSelection({
      preview: pane.querySelector("#documentPreview"), toggle: pane.querySelector("#readerHtmlSelect"),
      source, title: "科学的春天.html", signal: htmlSelectionAbort.signal,
      canSelect: () => true, currentTarget: () => htmlSelectionTarget,
      onChoose: range => htmlReviewCalls.push(range),
      onFailure: () => { throw Error("合成页面预览失败"); },
    });
    window.htmlFallbackText = htmlBodyText('<script>不应显示</script><p>普通安全正文</p>');
  }, { source, target });
  const dock = page.locator("#readerDock");
  const toggle = dock.getByRole("button", { name: "圈选", exact: true });
  const iframe = dock.locator("iframe");
  const frame = page.frameLocator("#readerDock iframe");
  const mask = dock.locator(".reader-html-overlay span");
  const picked = () => page.evaluate(() => htmlReviewCalls.at(-1));
  const count = () => page.evaluate(() => htmlReviewCalls.length);
  assert.equal(await iframe.getAttribute("sandbox"), "allow-same-origin");
  assert.equal(await iframe.getAttribute("referrerpolicy"), "no-referrer");
  assert.equal(await page.evaluate(() => htmlFallbackText), "普通安全正文");
  await frame.getByText("只读链接", { exact: true }).click();
  assert.equal(await frame.locator("body").evaluate(body => body.ownerDocument.location.hash), "");

  stage = "元素圈选按原始序号区别同文，Escape 结束圈选";
  await toggle.click();
  await frame.locator("#second").click();
  const second = await picked();
  assert.deepEqual(second.htmlAnchor.parts, [{ index: 3, text: "两张卡文字相同" }]);
  assert.equal(second.htmlAnchor.kind, "element");
  assert.equal(second.end, second.quote.length);
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  await mask.first().waitFor();
  await snap("01-html-element");
  await toggle.click();
  await frame.locator("body").press("Escape");
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  assert.equal(await toggle.evaluate(node => node === document.activeElement), true);
  assert.equal(await count(), 1);

  stage = "区域圈选只保留框内文字，缩放后定位同一序号";
  await toggle.click();
  const a = await frame.locator("#one").boundingBox();
  const b = await frame.locator("#two").boundingBox();
  // Chromium's CDP drag interception can stall inside a sandboxed frame.
  // Exercise the same ten-step gesture via the focused Electron window.
  await page.bringToFront();
  const win = await app.browserWindow(page);
  const pointer = (type, x, y, held = false) => win.evaluate((window, input) =>
    window.webContents.sendInputEvent(input), {
      type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1,
      modifiers: held ? ["leftButtonDown"] : [],
    });
  const x = a.x + 1, y = a.y + 1, right = b.x + b.width - 2, bottom = b.y + b.height - 2;
  await pointer("mouseMove", x, y);
  await pointer("mouseDown", x, y);
  try {
    for (let i = 1; i <= 10; i++)
      await pointer("mouseMove", x + (right - x) * i / 10, y + (bottom - y) * i / 10, true);
    await mask.first().waitFor();
  } finally {
    await pointer("mouseUp", right, bottom);
  }
  await page.waitForFunction(() => window.htmlReviewCalls.length === 2);
  const area = await picked();
  assert.equal(area.htmlAnchor.kind, "area");
  assert.deepEqual(area.htmlAnchor.parts, [{ index: 5, text: "第一日" }, { index: 6, text: "看到新芽" }]);
  assert.equal(area.quote, "第一日\n看到新芽");
  await snap("02-html-area");
  await page.setViewportSize({ width: 1200, height: 830 });
  await dock.evaluate(node => node.style.setProperty("--reader-zoom", "1.25"));
  assert.notEqual(await frame.locator("body").evaluate(body => body.ownerDocument.defaultView.innerWidth), area.htmlAnchor.width);
  assert.ok(await page.evaluate(({ anchor, target }) => htmlSelection.locate({ ...anchor, target }), { anchor: area, target }));
  await dock.getByText("布局已变化，已标出原批注文字。").waitFor();
  assert.equal(await mask.count(), 2);

  stage = "滚动回查位置稳定，拒绝错稿与权限变化";
  await frame.locator("#below").scrollIntoViewIfNeeded();
  const scrollBefore = await frame.locator("body").evaluate(body => body.ownerDocument.defaultView.scrollY);
  assert.ok(scrollBefore > 0);
  await page.evaluate(({ anchor, target }) => htmlSelection.locate({ ...anchor, target }), { anchor: second, target });
  const scrollAfter = await frame.locator("body").evaluate(body => body.ownerDocument.defaultView.scrollY);
  assert.ok(scrollAfter < scrollBefore);
  const restored = await iframe.evaluate(node => {
    const viewport = node.getBoundingClientRect();
    const local = node.contentDocument.getElementById("second").getBoundingClientRect();
    return { x: viewport.x + local.x * viewport.width / node.offsetWidth,
      y: viewport.y + local.y * viewport.height / node.offsetHeight };
  });
  const highlighted = await mask.first().boundingBox();
  assert.ok(Math.abs(restored.y - highlighted.y) <= 2 && Math.abs(restored.x - highlighted.x) <= 2);
  assert.equal(await page.evaluate(({ anchor, target }) => htmlSelection.locate({ ...anchor, target: { ...target, revision: 3 } }),
    { anchor: second, target }), false);
  await dock.getByText("原位置已失效，请回到对应稿次重新定位。").waitFor();
  await page.evaluate(() => { htmlSelectionTarget = null; htmlSelectionAbort.abort(); });
  await iframe.waitFor({ state: "detached" });
  assert.equal(await toggle.isHidden(), true);
  assert.equal(await draft.inputValue(), "仍在聊天输入中的合成草稿");
  console.log("Windows 隔离 Electron：同文元素、区域、缩放重定位、滚动、Escape 和关闭清理通过。");
} catch (error) {
  await snap("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try {
    if (app) await app.close();
    await h.close();
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
  }
}
