import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { fixtureTLS, until } from "./network-fixture.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const local = join(root, ".local");
mkdirSync(local, { recursive: true });
const temp = mkdtempSync(join(local, "web94-native-"));
const tls = await fixtureTLS(temp);
const screenshot = process.env.DAILY_WEB94_SCREENSHOT;
const bounds = { x: 310, y: 82, width: 410, height: 260 };
const leaked = "fixture-auth-private";
const routes = [];
let app, address;

const host = http.createServer((req, res) => {
  if (req.url === "/forbidden") routes.push(req.url);
  if (req.url === "/fixture.js") {
    res.writeHead(200, { "content-type": "text/javascript" });
    res.end("window.webState=null;window.webStates=[];window.dailyDesktopKeys.onBrowser(value=>{window.webState=value;window.webStates.push(value)});");
    return;
  }
  res.writeHead(200, { "content-type": "text/html" });
  res.end('<!doctype html><meta charset="utf-8"><title>Daily 合成工作台</title><script src="/fixture.js"></script>');
});
const web = https.createServer({ key: readFileSync(tls.key), cert: readFileSync(tls.cert) }, (req, res) => {
  const url = new URL(req.url, "https://localhost");
  if (url.pathname === "/redirect") {
    res.writeHead(302, { Location: address + "/forbidden" });
    res.end();
    return;
  }
  if (url.pathname === "/failed") return res.destroy();
  if (url.pathname === "/first") res.setHeader("Set-Cookie", "daily-web-fixture=one; Secure; SameSite=Strict");
  const title = url.pathname === "/first" ? "科学的春天 · 观察" :
    url.pathname === "/second" ? "科学的春天 · 复核" :
    url.pathname === "/credential" ? leaked :
    url.pathname === "/title" ? "https://fixture-user:" + leaked + "@example.test/" : "再读一页";
  res.writeHead(200, { "content-type": "text/html" });
  res.end(`<!doctype html><meta charset="utf-8"><title>${title}</title>
    <body style="margin:0;background:#eef6ef;color:#16391f;font:20px sans-serif">
      <section style="padding:16px;height:2400px">
        <h1>科学的春天</h1><p id="excerpt">记录春天第一颗嫩芽。</p>
        <p id="long">${"长".repeat(4001)}</p>
        <a id="read-more" href="/next">再读一页</a>
      </section>
    </body>`);
});

function start(server, port = 0) {
  server.listen(port, "127.0.0.1");
  return once(server, "listening");
}
async function close(server) {
  server.closeAllConnections();
  if (server.listening) await new Promise(resolve => server.close(resolve));
}

try {
  await start(host);
  address = "http://127.0.0.1:" + host.address().port;
  await start(web, tls.port);
  const site = "https://127.0.0.1:" + web.address().port;
  const launcher = join(temp, "main.cjs");
  writeFileSync(launcher, `
    const { app, BrowserWindow, ipcMain } = require("electron");
    const { X509Certificate } = require("node:crypto");
    const { readFileSync } = require("node:fs");
    const { installWebPane } = require(${JSON.stringify(join(root, "web-pane.cjs"))});
    const expected = new X509Certificate(readFileSync(${JSON.stringify(tls.cert)})).fingerprint256;
    app.on("certificate-error", (event, _contents, url, _reason, certificate, callback) => {
      let matches = false;
      try {
        matches = new URL(url).origin === ${JSON.stringify(site)} &&
          new X509Certificate(certificate.data).fingerprint256 === expected;
      } catch {}
      if (matches) event.preventDefault();
      callback(matches);
    });
    app.whenReady().then(() => {
      const win = new BrowserWindow({ width: 790, height: 600, show: false,
        webPreferences: { preload: ${JSON.stringify(join(root, "review-preload.cjs"))},
          sandbox: true, contextIsolation: true, nodeIntegration: false } });
      installWebPane(win, ${JSON.stringify(address)}, ipcMain);
      win.loadURL(${JSON.stringify(address)}).then(() => win.showInactive());
    });
  `);
  app = await _electron.launch({ cwd: root, args: [launcher, "--user-data-dir=" + join(temp, "profile"), "--disable-gpu"] });
  const page = await app.firstWindow();
  await page.waitForFunction(() => Array.isArray(window.webStates));
  const browse = (action, data) => page.evaluate(([action, data]) => window.dailyDesktopKeys.browse(action, data), [action, data]);
  const snapshot = () => page.evaluate(() => window.webState);
  const settle = url => until(snapshot, state => state?.url === url && state.loading === false && !state.error);
  const visibleViews = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children
    .filter(child => child.getVisible()).map(child => child.webContents.getURL()));
  const remote = (script, userGesture = false) => app.evaluate(({ BrowserWindow }, { script, userGesture }) =>
    BrowserWindow.getAllWindows()[0].contentView.children.find(child => child.getVisible())
      .webContents.executeJavaScript(script, userGesture), { script, userGesture });

  // Legacy callers may open a string. A new tab gets a fresh partition and the active layout.
  await browse("layout", bounds);
  await browse("open", site + "/first");
  const first = (await settle(site + "/first")).activeId;
  assert.ok(first);
  await until(snapshot, state => state.tabs[0].title === "科学的春天 · 观察");
  await remote("window.scrollTo(0, 470)");
  assert.ok(await remote("window.scrollY") >= 470);
  assert.match(await remote("document.cookie"), /daily-web-fixture=one/);
  assert.equal(await remote("typeof window.dailyDesktopKeys"), "undefined");
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]
    .contentView.children.find(child => child.getVisible()).webContents.session.isPersistent()), false);
  assert.equal(await remote("window.open('/next') === null", true), true);
  assert.equal(await remote(`new Promise(resolve => {
    const image = new Image();
    image.onerror = () => resolve("blocked");
    image.onload = () => resolve("loaded");
    image.src = ${JSON.stringify(address + "/forbidden")};
  })`), "blocked");

  await browse("open", { url: site + "/second", newTab: true });
  let state = await settle(site + "/second");
  const second = state.activeId;
  assert.notEqual(second, first);
  assert.deepEqual(state.tabs.map(tab => tab.id), [first, second]);
  assert.deepEqual(await visibleViews(), [site + "/second"]);
  assert.equal(await remote("document.cookie"), "");
  assert.equal(await remote("window.scrollY"), 0);
  await browse("switch", first);
  await settle(site + "/first");
  assert.ok(await remote("window.scrollY") >= 470);
  await remote("window.scrollTo(0, 0); getSelection().selectAllChildren(document.getElementById('excerpt'))");
  const capture = kind => browse("capture", { id: first, kind });
  const selection = await capture("selection");
  assert.equal(selection.text, "记录春天第一颗嫩芽。");
  assert.equal(selection.title, "科学的春天 · 观察");
  assert.equal(selection.url, site + "/first");
  assert.equal(new Date(selection.capturedAt).toISOString(), selection.capturedAt);
  assert.equal(Object.hasOwn(selection, "dataUrl"), false);
  assert.equal((await capture("link")).text, "");
  await assert.rejects(browse("capture", { id: second, kind: "link" }), /当前网页标签/);
  await remote("getSelection().selectAllChildren(document.getElementById('long'))");
  await assert.rejects(capture("selection"), /4000/);
  await remote("document.getElementById('long').textContent='上'.repeat(4000); getSelection().selectAllChildren(document.getElementById('long'))");
  assert.equal((await capture("selection")).text.length, 4000);
  await remote("getSelection().removeAllRanges()");
  await assert.rejects(capture("selection"), /选一段文字/);

  const shot = await capture("screenshot");
  assert.equal(shot.text, "");
  assert.match(shot.dataUrl, /^data:image\/png;base64,/);
  const bytes = Buffer.from(shot.dataUrl.split(",")[1], "base64");
  assert.equal(bytes.subarray(1, 4).toString("ascii"), "PNG");
  const size = { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  assert.ok(size.width >= bounds.width && size.height >= bounds.height);
  assert.ok(size.width / size.height > 1.5 && size.height < 800);
  assert.ok(bytes.length < 2 * 1024 * 1024);
  if (screenshot) {
    mkdirSync(dirname(screenshot), { recursive: true });
    writeFileSync(screenshot, bytes);
  }
  await browse("layout", null);
  await assert.rejects(capture("screenshot"), /先显示/);
  assert.deepEqual(await visibleViews(), []);
  await browse("layout", bounds);
  const windowSize = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0], old = win.getContentSize();
    win.setContentSize(350, 220);
    return old;
  });
  await assert.rejects(capture("screenshot"), /先显示/);
  await app.evaluate(({ BrowserWindow }, [width, height]) =>
    BrowserWindow.getAllWindows()[0].setContentSize(width, height), windowSize);

  // The successful case above used Chrome's actual viewport. Supply an oversized
  // native PNG here to check the byte limit independently of the display size.
  await app.evaluate(({ BrowserWindow, nativeImage }) => {
    const contents = BrowserWindow.getAllWindows()[0].contentView.children.find(child => child.getVisible()).webContents;
    const original = contents.capturePage;
    contents.capturePage = async () => {
      contents.capturePage = original;
      const width = 920, height = 920, pixels = Buffer.alloc(width * height * 4);
      let next = 123456789;
      for (let offset = 0; offset < pixels.length; offset += 4) {
        next ^= next << 13;
        next ^= next >>> 17;
        next ^= next << 5;
        pixels[offset] = next & 255;
        pixels[offset + 1] = next >>> 8 & 255;
        pixels[offset + 2] = next >>> 16 & 255;
        pixels[offset + 3] = 255;
      }
      return nativeImage.createFromBitmap(pixels, { width, height });
    };
  });
  await assert.rejects(capture("screenshot"), /超过 2 MiB/);

  async function lockCapture(method) {
    await app.evaluate(({ BrowserWindow }, method) => {
      const view = BrowserWindow.getAllWindows()[0].contentView.children.find(child => child.getVisible());
      const contents = view.webContents, original = contents[method];
      globalThis.fixtureCaptureReady = false;
      contents[method] = async (...args) => {
        contents[method] = original;
        const result = await original.apply(contents, args);
        return new Promise(resolve => {
          globalThis.fixtureRelease = () => resolve(result);
          globalThis.fixtureCaptureReady = true;
        });
      };
    }, method);
  }
  async function beginRace(kind) {
    await page.evaluate(({ id, kind }) => {
      window.pendingCapture = window.dailyDesktopKeys.browse("capture", { id, kind })
        .then(value => ({ value }), error => ({ error: error.message }));
    }, { id: first, kind });
    await until(() => app.evaluate(() => globalThis.fixtureCaptureReady), Boolean);
  }
  async function endRace() {
    await app.evaluate(() => globalThis.fixtureRelease());
    const result = await page.evaluate(() => window.pendingCapture);
    assert.match(result.error, /已切换或导航/);
    assert.equal(Object.hasOwn(result, "value"), false);
  }
  await lockCapture("executeJavaScriptInIsolatedWorld");
  await beginRace("selection");
  await browse("switch", second);
  await browse("switch", first);
  await endRace();

  await lockCapture("capturePage");
  await beginRace("screenshot");
  await remote("history.pushState({}, '', '#changed')");
  await settle(site + "/first#changed");
  await endRace();
  await app.evaluate(async ({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows()[0].contentView.children.find(child => child.getVisible());
    const point = await view.webContents.executeJavaScript(`(() => {
      const link = document.querySelector("#read-more");
      link.scrollIntoView();
      const rect = link.getBoundingClientRect();
      return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
    })()`);
    view.webContents.focus();
    view.webContents.sendInputEvent({ type: "mouseDown", button: "left", clickCount: 1, ...point });
    view.webContents.sendInputEvent({ type: "mouseUp", button: "left", clickCount: 1, ...point });
  });
  assert.equal((await settle(site + "/next")).activeId, first);
  await browse("back");
  await settle(site + "/first#changed");
  await browse("forward");
  await settle(site + "/next");
  await browse("reload");
  await settle(site + "/next");

  await assert.rejects(browse("open", address + "/forbidden"), /HTTPS/);
  await assert.rejects(browse("open", site.replace("//", "//fixture:" + leaked + "@")), /账号密码/);
  await assert.rejects(browse("open", site + "/" + "a".repeat(2048)), /长度/);
  await browse("open", site + "/redirect");
  state = await until(snapshot, snap => snap?.error && !snap.loading);
  assert.equal(state.activeId, first);
  assert.deepEqual(routes, []);
  await browse("open", site + "/credential?access_token=" + leaked + "&article=spring#token=" + leaked);
  await until(snapshot, snap => snap?.url === site && !snap.loading);
  await assert.rejects(capture("link"), /私人授权/);
  await remote("history.replaceState({}, '', '/credential'); undefined");
  await settle(site + "/credential");
  assert.equal((await capture("link")).title, "127.0.0.1");
  await browse("open", site + "/title");
  await settle(site + "/title");
  assert.equal((await capture("link")).title, "127.0.0.1");
  assert.doesNotMatch(JSON.stringify(await page.evaluate(() => window.webStates)), new RegExp(leaked));
  await browse("open", site + "/next?state=spring&lesson=classroom#token");
  await settle(site + "/next?state=spring&lesson=classroom#token");
  assert.equal((await capture("link")).url, site + "/next?state=spring&lesson=classroom#token");

  for (let index = 2; index < 8; index++)
    await browse("open", { url: site + "/next?tab=" + index, newTab: true });
  state = await settle(site + "/next?tab=7");
  assert.equal(state.tabs.length, 8);
  await assert.rejects(browse("open", { url: site + "/next?tab=8", newTab: true }), /8 个/);
  await browse("closeTab", state.activeId);
  assert.equal((await settle(site + "/next?tab=6")).tabs.length, 7);
  await remote("window.addEventListener('beforeunload', event => event.preventDefault()); undefined", true);
  const closing = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children
    .map(child => child.webContents.id));
  await browse("close");
  await until(snapshot, snap => snap?.activeId === "" && snap.tabs.length === 0);
  await until(() => app.evaluate(({ webContents }, ids) =>
    ids.every(id => !webContents.fromId(id)), closing), Boolean);
  assert.deepEqual(await visibleViews(), []);
  await browse("layout", bounds);
  await browse("open", site + "/second");
  const fresh = (await settle(site + "/second")).activeId;
  assert.ok(fresh && fresh !== first && fresh !== second);
  assert.equal(await remote("document.cookie"), "");
  await page.reload();
  await page.waitForFunction(() => Array.isArray(window.webStates));
  assert.deepEqual(await visibleViews(), []);

  console.log(JSON.stringify({ tabs: 8, selection: selection.text, screenshot: screenshot || null, size,
    screenshotBytes: bytes.length, navigationRacesRejected: 2, unsafeHttpRequests: routes.length, retiredOnReload: true }));
} finally {
  try { await app?.close(); }
  finally {
    await Promise.all([close(host), close(web)]);
    rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
}
