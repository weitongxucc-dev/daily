// Real renderer and host. This drives the selection contract without the independent HTML preview module.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";

const root = mkdtempSync(join(tmpdir(), "daily-html-annotation-panel-"));
const fixture = new URL("./annotation-provider-fixture.mjs", import.meta.url).href;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const shots = process.env.DAILY_HTML_ANNOTATION_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const pathBefore = process.env.PATH;
let h, app;
try {
  for (const [engine, entry] of [["claude", "@anthropic-ai/claude-code/cli.js"], ["codex", "@openai/codex/bin/codex.js"]]) {
    const cli = process.platform === "win32" ? join(root, "node_modules", entry) : join(root, engine);
    mkdirSync(dirname(cli), { recursive: true });
    writeFileSync(cli, "#!/usr/bin/env node\nimport(" + JSON.stringify(fixture) + ").then(({run})=>run(" +
      [engine, root, null].map(value => JSON.stringify(value)).join(",") + "));\n");
    chmodSync(cli, 0o755);
  }
  process.env.PATH = root + delimiter + pathBefore;
  h = await host("html-annotation-panel");
  const html = '<article><style>p{color:#264}</style><h1>科学的春天</h1><table><tbody><tr><td>窗边嫩芽</td>' +
    '<td>实测日记</td></tr></tbody></table><p>不分发的第三条材料</p></article>';
  const id = await h.command("doc.save", { title: "科学的春天.html", body: html });
  const space = await h.snapshot();
  const [research, writer] = ["codex", "claude"].map(engine => space.assistants.find(bot => bot.engine === engine));
  app = await _electron.launch({ cwd, args: [".", "--disable-gpu", "--user-data-dir=" + join(root, "profile")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  const page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(15000);
  await page.locator("#rail button").first().waitFor();
  await page.evaluate(async ({ doc, space: snapshot, bots }) => {
    const { attachDocumentAnnotations, documentAnnotationTarget } = await import("/document-annotations.js");
    const pane = document.createElement("main");
    pane.id = "html-annotation-test";
    pane.style.cssText = "position:fixed;inset:16px 16px 16px auto;width: min(64vw,650px);overflow:auto;background:var(--paper,#fff);z-index:10000;padding:16px";
    pane.innerHTML = '<div id="documentReaderActions"></div><article id="documentPreview"></article>';
    document.body.append(pane);
    let state = snapshot;
    async function refresh() {
      const next = await (await fetch("/api/state")).json();
      state = next.spaces.find(row => row.id === snapshot.id);
    }
    const controller = attachDocumentAnnotations(documentAnnotationTarget(doc), {
      pane, html: true, bots, liveDoc: () => state.docs.find(row => row.id === doc.id),
      task: id => state.tasks.find(row => row.id === id),
      locate: row => { pane.dataset.located = row.htmlAnchor.kind; },
      openDoc: (id, options) => { pane.dataset.open = id; pane.dataset.fileIndex = options.fileIndex; },
      cmd: async (op, params) => {
        const response = await fetch("/api/command", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ requestId: crypto.randomUUID(), op, params: { space: snapshot.id, ...params } }) });
        const value = await response.json();
        if (!response.ok) throw Error(value.error);
        await refresh();
        return value.id;
      },
    });
    window.htmlReview = { choose: range => controller.chooseHtml(range),
      refresh: async () => { await refresh(); controller.refresh(); } };
  }, { doc: space.docs.find(doc => doc.id === id), space, bots: [research, writer] });

  const pane = page.locator("#html-annotation-test");
  const btn = (scope, name) => scope.getByRole("button", { name, exact: true });
  const row = note => pane.locator(".annotation-card").filter({ has: page.getByText(note, { exact: true }) });
  async function add(kind, parts, note) {
    const quote = parts.map(part => part.text).join("\n");
    const range = { start: 0, end: quote.length, quote, htmlAnchor: { kind, rect: [5, 5, 310, 30], width: 520, parts } };
    assert.equal(await page.evaluate(range => window.htmlReview.choose(range), range), true);
    await pane.getByRole("textbox", { name: "批注意见" }).fill(note);
    await btn(pane, "保存意见").click();
    await row(note).waitFor();
  }
  await add("element", [{ index: 0, text: "科学的春天" }], "调整标题");
  await add("area", [{ index: 1, text: "窗边嫩芽" }, { index: 2, text: "实测日记" }], "核对两格");
  await add("element", [{ index: 3, text: "不分发的第三条材料" }], "暂留第三条");
  assert.equal(await btn(pane, "添加全文批注").count(), 0);
  await btn(row("核对两格"), "定位原文").click();
  assert.equal(await pane.getAttribute("data-located"), "area");
  for (const [note, bot] of [["调整标题", writer], ["核对两格", research], ["暂留第三条", writer]])
    await row(note).getByLabel("收件助手").selectOption(bot.id);
  for (const note of ["调整标题", "核对两格"]) await row(note).getByRole("checkbox").check();
  await btn(pane, "核对收件人与引文").click();
  const confirmation = pane.locator(".annotation-confirmation");
  assert.equal(await confirmation.getByText("暂留第三条").count(), 0);
  if (shots) await confirmation.screenshot({ path: join(shots, "confirm-two-notes.png") });
  await btn(confirmation, "返回批注").click();
  assert.equal((await h.snapshot()).tasks.length, 0);
  await btn(pane, "核对收件人与引文").click();
  await btn(confirmation, "确认分发").click();
  const processed = await until(h.snapshot, snap => snap.tasks.length === 2 && snap.tasks.every(task => task.status === "accepted"));
  assert.equal(processed.docs.find(doc => doc.id === id).annotationReviews[2].assignment, undefined);
  const prompts = readFileSync(join(root, "prompt.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(prompts.length, 2);
  assert.ok(prompts.every(({ input }) => Object.keys(input).join() === "note,parts"));
  assert.doesNotMatch(JSON.stringify(prompts), /<table>|不分发的第三条材料|style/);
  await page.evaluate(() => window.htmlReview.refresh());
  await btn(row("调整标题"), "接受").click();
  await row("调整标题").getByText("已接受", { exact: true }).waitFor();
  await btn(row("核对两格"), "拒绝").click();
  await row("核对两格").getByText("已拒绝", { exact: true }).waitFor();
  if (shots) await pane.screenshot({ path: join(shots, "review-accept-reject.png") });
  await btn(pane, "用已接受修改保存修订稿").click();
  const saved = await until(h.snapshot, snap => snap.docs.some(doc => doc.annotationDraft?.doc === id));
  const next = saved.docs.find(doc => doc.annotationDraft?.doc === id);
  assert.equal(next.body, html.replace("科学的春天", "新观察 &amp; 结论"));
  assert.equal(next.primaryFile, "科学的春天.html");
  assert.equal(next.revision, 2);
  assert.equal(saved.docs.find(doc => doc.id === id).body, html);
  assert.equal(saved.items.length, 0);
  await page.waitForFunction(id => document.querySelector("#html-annotation-test")?.dataset.open === id, next.id);
  console.log("HTML 批注面板：已验证勾选范围、取消零派发、两种引擎、逐条取舍和修订稿回开。");
} finally {
  process.env.PATH = pathBefore;
  try { await app?.close(); } finally {
    try { await h?.close(); } finally { rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); }
  }
}
