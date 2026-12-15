import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";
import { _electron } from "playwright-core";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const scratch = join(cwd, ".local");
mkdirSync(scratch, { recursive: true });
const temp = mkdtempSync(join(scratch, "html-preview-118-"));
const launcher = join(temp, "main.cjs");
writeFileSync(launcher, `
  const { app, BrowserWindow } = require("electron");
  app.whenReady().then(() => {
    const win = new BrowserWindow({width:900,height:700,show:false,webPreferences:{
      sandbox:true, nodeIntegration:false, contextIsolation:true
    }});
    win.loadURL(app.commandLine.getSwitchValue("preview-url"));
  });
`);

const attempted = [];
const allowed = new Map([
  ["/", ["text/html", "<!doctype html><html><head><title>Daily HTML fixture</title></head><body></body></html>"]],
  ["/public/html-preview.js", ["text/javascript", readFileSync(join(cwd, "public/html-preview.js"))]],
  ["/public/document-target.js", ["text/javascript", readFileSync(join(cwd, "public/document-target.js"))]],
]);
const server = http.createServer((request, response) => {
  if (request.url === "/favicon.ico") return response.writeHead(204).end();
  const asset = allowed.get(request.url);
  if (!asset) {
    attempted.push(request.url);
    return response.writeHead(404).end();
  }
  response.writeHead(200, { "content-type": asset[0] });
  response.end(asset[1]);
});

function png(width, color) {
  const i32 = value => {
    const buffer = Buffer.alloc(4);
    buffer.writeUInt32BE(value);
    return buffer;
  };
  const chunk = (name, data) => {
    const kind = Buffer.from(name);
    return Buffer.concat([i32(data.length), kind, data, i32(crc32(Buffer.concat([kind, data])))]);
  };
  const ihdr = Buffer.concat([i32(width), i32(1), Buffer.from([8, 2, 0, 0, 0])]);
  const row = Buffer.from([0, ...Array.from({length: width}, () => color).flat()]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(row)), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

let app;
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const bad = origin + "/unexpected";
  const cssEscapedUrl = "u" + String.fromCharCode(92) + "72l";
  const source = `<!doctype html>
    <!-- 页头注释 --><html class="root-layout" lang="zh" @synthetic="invalid DOM attribute" style="--ink: rgb(8, 22, 74)">
    <head><title>科学的春天</title><link rel="stylesheet" href="./theme.css">
    <link rel="stylesheet" href="${bad}/remote.css"><link rel="preload" href="${bad}/preload" as="image">
    <link rel="stylesheet" href="../../global.css"><link rel="stylesheet" href="%2fglobal.css">
    <base href="${bad}/base/"><meta http-equiv="refresh" content="0; url=${bad}/refresh">
    <meta http-equiv="Content-Security-Policy" content="default-src *">
    <style>
      .figure { background-image: url("./图.png"); }
      .external { background-image: ${cssEscapedUrl}("${bad}/obfuscated"); --inline-asset: "data:image/png;base64,unsupported"; }
      .wrong { background-image: url("%2e%2e/%2e%2e/pixel.png"); }
      .link-extra::after { content: "可读样式"; }
    </style></head>
    <body class="workbench-sheet">
    <main class="lesson" style="padding: 9px" onclick="parent.__unexpected=1">
      <article><h1>科学的春天</h1>
      <p id="first">同一句<script src="${bad}/script" type="module">危险脚本</script>之后</p>
      <p hidden id="hidden">原来隐藏的内容</p>
      <p id="second">同一句</p><custom-card @click="parent.__unexpected=1">自定义标签</custom-card>
      <a id="blocked-link" class="link-extra" href="${bad}/navigate" target="_top" ping="${bad}/ping">查看现场</a>
      <form action="${bad}/submit"><label>表单标题</label><input name="secret" autofocus value="hidden">
        <button formaction="${bad}/submit2">提交文字</button><textarea>保留序号的旧输入框内容</textarea></form>
      <noscript><p>排除文本</p></noscript><template><p>排除模板</p></template>
      <iframe id="blocked-frame" src="${bad}/iframe" srcdoc="<script>top.__unexpected=1</script>">保留序号的旧帧内容</iframe>
      <object data="${bad}/object"><span>保留序号的旧对象内容</span></object>
      </article>
      <aside class="figure">
        <img id="local" src="./%E5%9B%BE.png" srcset="${bad}/responsive 1x" onload="parent.__unexpected=1" alt="插图">
        <img id="remote" alt="校外示意图" src="${bad}/raw-image">
        <img id="escape" src="../../pixel.png">
        <img id="native" src="file:///C:/daily-html-fixture-unreadable.png">
        <svg viewBox="0 0 32 32">
          <style>#shape::after { content: "&lt;img id=foreign-ghost src=${bad}/foreign onload=parent.__unexpected=1>"; }</style>
          <rect id="shape" width="28" height="28" fill="#ef953e"></rect>
          <image id="svg-remote" href="${bad}/svg-image"></image>
          <animate attributeName="href" to="${bad}/animation"></animate>
        </svg>
        <div class="external wrong"></div>
      </aside>
    </main></body></html>`;
  const green = png(2, [20, 170, 50]), red = png(1, [220, 10, 30]);
  const delivery = { id: "same-doc", task: "fixture", version: 1, title: "一份交付", body: "摘要",
    files: [
      { path: "alpha/科学的春天.html", text: source },
      { path: "alpha/theme.css", text: `@import "../styles/base.css";
        .lesson { grid-template-columns: 1fr 2fr; } h1 { color: var(--ink); }
        @font-face { font-family: probe; src: url("${bad}/font"); }` },
      { path: "alpha/图.png", text: red },
      { path: "beta/科学的春天.html", text: source },
      { path: "beta/theme.css", text: '@import "../styles/base.css"; h1 { color: rgb(21, 100, 58); }' },
      { path: "beta/图.png", text: "data:image/png;base64," + green },
      { path: "styles/base.css", text: '.lesson { display:grid; gap:17px; } .figure { border: 3px solid #aaa; }' },
      { path: "global.css", text: "h1 { color: red !important; }" },
      { path: "pixel.png", text: green },
    ],
  };
  app = await _electron.launch({ cwd, args: [launcher, "--preview-url=" + origin,
    "--user-data-dir=" + join(temp, "profile"), "--disable-gpu"] });
  const page = await app.firstWindow();
  await page.goto(origin);
  const unexpectedRequests = [];
  page.on("request", request => {
    if (request.url().startsWith(bad) || request.url().startsWith("file:")) unexpectedRequests.push(request.url());
  });
  await page.evaluate(async () => {
    window.previewSource = (await import("/public/html-preview.js")).htmlPreviewSource;
  });

  async function show(doc, index) {
    await page.evaluate(({ doc, index }) => {
      const frame = document.createElement("iframe");
      frame.id = "html";
      frame.style.cssText = "width:100%;height:580px;border:0";
      frame.setAttribute("sandbox", "allow-same-origin");
      frame.srcdoc = window.previewSource(doc, index);
      document.body.replaceChildren(frame);
    }, { doc, index });
    await page.frameLocator("#html").locator(".lesson").waitFor();
    await page.waitForFunction(() => {
      const image = document.querySelector("#html").contentDocument?.querySelector("#local");
      return image?.complete && image.naturalWidth > 0;
    });
    return page.evaluate(() => {
      const preview = document.querySelector("#html"), doc = preview.contentDocument;
      const style = selector => preview.contentWindow.getComputedStyle(doc.querySelector(selector));
      return {
        heading: style("h1").color, columns: style(".lesson").gridTemplateColumns, gap: style(".lesson").gap,
        inlinePadding: style(".lesson").padding, imageWidth: doc.querySelector("#local").naturalWidth,
        background: style(".figure").backgroundImage,
        rootClass: doc.documentElement.className, bodyClass: doc.body.className,
      };
    });
  }

  const first = await show(delivery, 0);
  assert.equal(first.heading, "rgb(8, 22, 74)");
  assert.equal(first.gap, "17px");
  assert.equal(first.columns.split(" ").length, 2);
  assert.equal(first.inlinePadding, "9px");
  assert.equal(first.rootClass, "root-layout");
  assert.equal(first.bodyClass, "workbench-sheet");
  assert.equal(first.imageWidth, 1);
  assert.ok(first.background.includes(red));
  const second = await show(delivery, 3);
  assert.equal(second.heading, "rgb(21, 100, 58)");
  assert.equal(second.imageWidth, 2);
  assert.ok(second.background.includes(green));
  const revised = { ...delivery, version: 2, files: delivery.files.map((file, index) =>
    index === 4 ? { ...file, text: "h1 { color: rgb(3, 57, 97); }" } : file) };
  assert.equal((await show(revised, 3)).heading, "rgb(3, 57, 97)");
  assert.equal((await show(delivery, 3)).heading, "rgb(21, 100, 58)");

  const result = await page.evaluate(({ source, bad }) => {
    const frame = document.querySelector("#html"), doc = frame.contentDocument;
    const textNodes = document => {
      const nodes = [], walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.nodeValue.trim() || node.parentElement.closest("style,script,template,noscript")) continue;
        nodes.push(node.nodeValue.trim());
      }
      return nodes;
    };
    const comparison = new DOMParser().parseFromString(source.replaceAll(bad, "data:,")
      .replace("file:///C:/daily-html-fixture-unreadable.png", "data:,"), "text/html");
    return {
      old: textNodes(comparison), current: textNodes(doc),
      injected: window.__unexpected, sandbox: frame.getAttribute("sandbox"),
      href: doc.querySelector("#blocked-link").getAttribute("href"),
      omissions: [...doc.querySelectorAll("span[data-daily-image-omitted]")].map(el =>
        [el.id, el.getAttribute("aria-label"), el.getAttribute("aria-hidden")]),
      unsafeImages: ["remote", "escape", "native"].map(name => doc.getElementById(name).getAttribute("src")),
      forbidden: doc.querySelectorAll("script,iframe,form,textarea,input,object,base,animate,#foreign-ghost,[onclick],[onload],[srcset],[autofocus]").length,
      hidden: doc.querySelector("#hidden").getClientRects().length,
      placeholders: doc.querySelectorAll("[data-daily-html-suppressed]").length,
      policy: doc.querySelector("meta[http-equiv]").content,
      inlineAsset: frame.contentWindow.getComputedStyle(doc.querySelector(".external")).getPropertyValue("--inline-asset"),
    };
  }, {source, bad});
  assert.deepEqual(result.current, result.old);
  assert.equal(result.current.filter(text => text === "同一句").length, 2);
  assert.equal(result.forbidden, 0);
  assert.equal(result.href, null);
  assert.equal(result.injected, undefined);
  assert.equal(result.sandbox, "allow-same-origin");
  assert.equal(result.hidden, 0);
  assert.ok(result.placeholders >= 2);
  assert.deepEqual(result.omissions, [
    ["remote", "校外示意图", null], ["escape", null, "true"], ["native", null, "true"],
  ]);
  assert.deepEqual(result.unsafeImages, [null, null, null]);
  assert.match(result.policy, /default-src 'none'.*form-action 'none'/);
  assert.equal(result.inlineAsset, '""');
  await page.frameLocator("#html").locator("#blocked-link").click();
  assert.equal(await page.frameLocator("#html").locator("h1").innerText(), "科学的春天");
  assert.deepEqual(attempted, []);
  assert.deepEqual(unexpectedRequests, []);

  const fallback = await page.evaluate(() => {
    const source = '<html style="display:none"><frameset><frame src="file:///C:/daily-html-fixture-unreadable.png"></frameset>';
    const snapshot = { id: "legacy", title: "legacy.htm", body: source };
    const parse = input => new DOMParser().parseFromString(input, "text/html");
    const unknown = parse(window.previewSource(snapshot, -1));
    const removed = parse(window.previewSource({ ...snapshot, deletedAt: "now" }, -1));
    return {
      unavailable: unknown.documentElement.hasAttribute("data-daily-html-unavailable"),
      safe: unknown.body.textContent === source && !unknown.querySelector("frameset,frame") &&
        !unknown.documentElement.hasAttribute("style"),
      removed: removed.body.textContent,
    };
  });
  assert.deepEqual(fallback, { unavailable: true, safe: true, removed: "" });

  const screenshot = process.env.DAILY_HTML_PREVIEW_SCREENSHOT;
  if (screenshot) {
    mkdirSync(dirname(screenshot), { recursive: true });
    await page.screenshot({ path: screenshot, animations: "disabled" });
  }
  console.log(JSON.stringify({ branch: "A", textNodes: result.current.length, sameNameFiles: [first.heading, second.heading],
    allowedImages: [first.imageWidth, second.imageWidth], unauthorizedRequests: attempted.length, screenshot }));
} finally {
  try { await app?.close(); } finally {
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
}
