import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import https from "node:https";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { fixtureTLS, host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const root = resolve(fileURLToPath(new URL("../", import.meta.url)));
const local = join(root, ".local"), shots = process.env.DAILY_WEB71_SHOTS;
mkdirSync(local, { recursive: true });
if (shots) mkdirSync(shots, { recursive: true });
const temp = mkdtempSync(join(local, "web71-ui-"));
const tls = await fixtureTLS(temp);
const pages = {
  "/alpha": ["科学的春天 · 甲组观察", "甲组在窗边发现第一株嫩芽。"],
  "/beta": ["科学的春天 · 乙组观察", "乙组观察到叶片比昨天多一片。"],
  "/account": ["课堂登录", "请输入密码继续"],
  "/private": ["需要本人核对", "token: synthetic-test-only"],
};
const writes = [];
const web = https.createServer({ key: readFileSync(tls.key), cert: readFileSync(tls.cert) }, (req, res) => {
  if (req.method !== "GET") writes.push(req.method);
  const [title, text] = pages[req.url] || pages["/alpha"];
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><meta charset="utf-8"><title>${title}</title>
    <style>body{margin:0;padding:18px;font:18px/1.5 sans-serif;background:#edf5ed}h1{font-size:26px}</style>
    <article><h1>${title}</h1><p>${text}</p><p hidden>hidden-fixture</p>
    <button>button-fixture</button>${req.url === "/account" ? '<form><input type="password" value="password-fixture"></form>' : ""}
    <div style="height:1200px"></div><p>offscreen-fixture</p></article>`);
});
let h, app, page, stage = "start";
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const shot = name => shots ? page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" }) : undefined;

try {
  web.listen(tls.port, "127.0.0.1");
  await once(web, "listening");
  const site = "https://127.0.0.1:" + web.address().port;
  h = await host("web71", "127.0.0.1", binary && resolve(binary, "../resources/app/host.mjs"));
  const workspace = await h.snapshot();
  const channel = workspace.channels.find(row => !row.assistantId && !row.team).id;
  const threadId = await h.command("message.post", { channel, text: "科学的春天 · 原话题" });
  const otherId = await h.command("message.post", { channel, text: "另一话题" });
  const commands = [];
  app = await _electron.launch({ executablePath: binary || process.env.DAILY_TEST_SOURCE_ELECTRON, args: [...(binary ? [] : [root]),
    "--user-data-dir=" + join(temp, "desktop"), "--disable-gpu"], cwd: root,
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  await app.evaluate(({ app }, { site, certificate }) => {
    const { X509Certificate } = process.getBuiltinModule("node:crypto");
    const expected = new X509Certificate(certificate).fingerprint256;
    app.on("certificate-error", (event, _contents, url, _error, peer, accept) => {
      if (new URL(url).origin !== site || new X509Certificate(peer.data).fingerprint256 !== expected) return;
      event.preventDefault();
      accept(true);
    });
  }, { site, certificate: readFileSync(tls.cert, "utf8") });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(12000);
  await page.route("**/api/command", route => {
    commands.push(route.request().postDataJSON().op);
    return route.continue();
  });
  // Observe the actual draft receiver without replacing it.
  await page.addInitScript(() => {
    window.web71Events = [];
    window.web71State = null;
    window.dailyDesktopKeys?.onBrowser(value => { window.web71State = value; });
    window.addEventListener("daily:web-sources", event => {
      window.web71Events.push(event.detail);
    });
  });
  await page.reload();
  const win = await app.browserWindow(page);
  await win.evaluate(window => { window.setSize(1440, 880); window.show(); });
  const native = () => win.evaluate(window => window.contentView.children
    .filter(view => view.webContents && view.webContents !== window.webContents)
    .map(view => ({ visible: view.getVisible(), url: view.webContents.getURL(), title: view.webContents.getTitle() })));
  const active = path => until(native, rows => rows.some(row => row.visible && row.url === site + path && row.title === pages[path][0]));
  const topic = id => page.locator('#msg-' + id + ' [data-act="thread"]').first();
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator('#side [data-id="' + channel + '"]').first().click();
  await topic(threadId).click();
  await page.locator("#threadReply").fill("保留原话题草稿");
  await page.locator('#toolrail [data-id="browser"]').click();
  const pane = page.locator("#dailyWebPane"), address = pane.getByRole("textbox", { name: "网页地址" });
  const open = async path => {
    await address.fill(site + path);
    await address.press("Enter");
    await active(path);
    await page.waitForFunction(url => window.web71State?.url === url && !window.web71State.loading && !window.web71State.error,
      site + path);
  };
  const task = (action, data) => page.evaluate(([action, data]) => window.dailyDesktopKeys.browse("readTask", { action, ...data }), [action, data]);
  const review = page.getByRole("dialog", { name: "批准网页读取", exact: true });
  const events = () => page.evaluate(() => web71Events);
  const begin = async () => {
    await button(pane, "批准读取两页").click();
    await button(review, "核对授权范围").click();
    await button(review, "批准并读取").waitFor();
  };
  const hidden = () => until(native, rows => rows.length > 0 && rows.every(row => !row.visible));
  const sending = () => commands.filter(op => !["mailbox.read", "mailbox.unread"].includes(op));

  stage = "source, explicit approval and delivery";
  await open("/alpha");
  await button(pane, "新建网页标签").click();
  await open("/beta");
  await begin();
  await hidden();
  assert.match(await review.innerText(), /只读两页的可见文字/);
  assert.match(await review.innerText(), /授权到期时间/);
  const offer = await task("status");
  assert.equal(offer.threadId, threadId);
  assert.deepEqual(offer.targets.map(row => row.url), [site + "/beta", site + "/alpha"]);
  await assert.rejects(task("run", { id: offer.id }), /先批准/);
  assert.deepEqual(await events(), []);
  await shot("01-two-pages-approval");
  await button(review, "批准并读取").click();
  await page.locator("[data-web-review]").waitFor();
  const bounds = await page.evaluate(() => {
    const panel = document.querySelector("[data-web-review]").getBoundingClientRect();
    const web = document.querySelector("#webSlot").getBoundingClientRect();
    return panel.right <= web.left || panel.left >= web.right || panel.bottom <= web.top || panel.top >= web.bottom;
  });
  if (!bounds) await hidden();
  assert.equal(await page.locator("[data-web-review] input:checked").count(), 2);
  const [result] = await events();
  assert.equal(result.threadId, threadId);
  assert.deepEqual(result.sources.map(row => [row.title, row.url, row.kind]), ["/beta", "/alpha"].map(path =>
    [pages[path][0], site + path, "selection"]));
  for (const [index, path] of ["/beta", "/alpha"].entries()) {
    const source = result.sources[index];
    assert.ok(source.text.includes(pages[path][1]));
    assert.doesNotMatch(source.text, /hidden-fixture|button-fixture|offscreen-fixture/);
    assert.equal(new Date(source.capturedAt).toISOString(), source.capturedAt);
    assert.equal(Object.hasOwn(source, "dataUrl"), false);
  }
  assert.deepEqual(sending(), []);
  assert.deepEqual(writes, []);
  await shot("02-two-sources-awaiting-draft-review");
  await button(page.locator("[data-web-review]"), "取消").click();

  await page.locator("#threadReply").waitFor();
  assert.equal(await page.locator("#threadReply").inputValue(), "保留原话题草稿");
  if (!await address.isVisible()) await page.locator('#toolrail [data-id="browser"]').click();
  stage = "login handoff and native view restore";
  await open("/account");
  await begin();
  await button(review, "批准并读取").click();
  await pane.getByText(/检测到登录页面/).waitFor();
  await active("/account");
  assert.equal((await task("status")).state, "handoff");
  assert.equal((await events()).length, 1);
  await shot("03-login-handoff");

  stage = "visible credential-like text is withheld";
  await open("/private");
  await begin();
  await button(review, "批准并读取").click();
  await review.getByText(/可见文字可能含凭据/).waitFor();
  assert.equal((await task("status")).state, "failed");
  assert.doesNotMatch(await review.innerText(), /synthetic-test-only/);
  assert.equal((await events()).length, 1);
  await button(review, "关闭").click();

  stage = "stop during native read";
  await open("/beta");
  await begin();
  await win.evaluate(window => {
    const contents = window.contentView.children.find(view => view.webContents.getTitle() === "科学的春天 · 乙组观察").webContents;
    const original = contents.executeJavaScriptInIsolatedWorld;
    contents.executeJavaScriptInIsolatedWorld = async (...args) => {
      contents.executeJavaScriptInIsolatedWorld = original;
      const result = await original.apply(contents, args);
      return new Promise(resolve => { globalThis.releaseWeb71 = () => resolve(result); });
    };
  });
  await button(review, "批准并读取").click();
  await until(() => app.evaluate(() => typeof globalThis.releaseWeb71), type => type === "function");
  await button(review, "停止").click();
  await until(() => task("status"), state => state.state === "stopped");
  await app.evaluate(() => globalThis.releaseWeb71());
  assert.equal((await events()).length, 1);
  await active("/beta");

  stage = "native tab change revokes consent";
  await begin();
  const switched = await task("status");
  await page.evaluate(id => window.dailyDesktopKeys.browse("switch", id), switched.targets[1].id);
  await until(() => task("status"), state => state.state === "revoked");
  await review.waitFor({ state: "hidden" });
  await active("/alpha");
  await assert.rejects(task("approve", { id: switched.id }), /已结束/);

  stage = "cancel consent and restore original topic draft";
  await begin();
  const pending = await task("status");
  await page.keyboard.press("Escape");
  await until(() => task("status"), state => state.state === "revoked");
  await topic(otherId).click();
  await assert.rejects(task("approve", { id: pending.id }), /已结束/);
  await topic(threadId).click();
  assert.equal(await page.locator("#threadReply").inputValue(), "保留原话题草稿");
  assert.equal((await events()).length, 1);
  assert.deepEqual(sending(), []);
  assert.deepEqual(writes, []);
  console.log(JSON.stringify({ threadId, sources: result.sources, webWrites: writes.length,
    workbenchSends: sending().length, loginHandoff: true, stopRevokedDelivery: true,
    privateTextWithheld: true, tabSwitchRevokes: true, shots: shots || null }));
} catch (error) {
  if (page) await shot("failed")?.catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await app?.close(); } finally {
    try { await h?.close(); } finally {
      web.closeAllConnections();
      if (web.listening) await new Promise(resolve => web.close(resolve));
      rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
    }
  }
}
