import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const output = process.env.DAILY_WEB_SHOTS;
if (output) mkdirSync(output, { recursive: true });
const h = await host("web-citations", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
// Trust only the disposable local fixture certificate in this isolated Electron process.
const cert = readFileSync(h.cert);
const pin = createHash("sha256").update(new X509Certificate(cert).publicKey.export({
  type: "spki", format: "der",
})).digest("base64");
const quote = "乙组在第三天观察到两片新叶。";
const updated = "乙组补充记录了第四天的叶色。";
const unselected = "这段话不应进入聊天记录";
let revised = false;
const server = createServer({ cert, key: readFileSync(h.key) }, (req, res) => {
  const a = req.url === "/a";
  if (!a && req.url !== "/b") return res.writeHead(404).end();
  const group = a ? "甲" : "乙";
  const title = "科学的春天 · " + group + "组";
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${title}</title>
    <style>body{padding:22px;color:#173935;font:15px/1.8 "Microsoft YaHei",sans-serif}
    h1{font-size:23px}small{color:#527262}section{margin-top:650px}p{padding:15px 0;border-top:1px solid #d1dbdb}</style>
    <small>自然课　/　生长日记</small><h1>${title}</h1>
    <section><strong>观察记录</strong><p id="record">${a ? "甲组在第二天观察到一片新叶。" : revised ? updated : quote}</p>
    <small>${unselected}</small></section><div style="height:700px"></div></html>`);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "https://127.0.0.1:" + server.address().port;
const errors = [];
let app, page, stage = "启动";
async function launch() {
  app = await _electron.launch({ cwd, executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop"),
      "--ignore-certificate-errors-spki-list=" + pin],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port },
  });
  page = await workbenchWindow(app, h.base);
  page.on("pageerror", err => errors.push(err.message));
  page.setDefaultTimeout(12000);
  const window = await app.browserWindow(page);
  await window.evaluate(w => { if (w.isMaximized()) w.unmaximize(); w.setContentSize(1376, 796); w.show(); });
  await page.waitForFunction(() => Math.abs(innerWidth - 1376) < 5);
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator('#side [data-id="' + channel + '"]').first().click();
}
async function views() {
  return app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().flatMap(w =>
    w.contentView.children.filter(c => c.webContents).map(c => ({
      url: c.webContents.getURL(), title: c.webContents.getTitle(), visible: c.getVisible(),
      isolated: c.webContents.session !== w.webContents.session, bounds: c.getBounds(),
    }))));
}
async function active(suffix, count) {
  const result = await until(views, rows => rows.length === count && rows.filter(r => r.visible).length === 1 &&
    rows.some(row => row.visible && row.url === base + suffix && row.title.endsWith("组")));
  assert.ok(result.every(r => r.isolated));
  const { width, height } = result.find(r => r.visible).bounds;
  assert.ok(width > 150 && height > 80);
}
async function selectRecord(select = true) {
  return app.evaluate(async ({ BrowserWindow }, select) => {
    const child = BrowserWindow.getAllWindows().flatMap(w => w.contentView.children).find(c => c.webContents && c.getVisible());
    return child.webContents.executeJavaScript(select ?
      'document.querySelector("#record").scrollIntoView({block:"center"});getSelection().selectAllChildren(document.querySelector("#record"));getSelection().toString()' :
      '({text:document.querySelector("#record").textContent,offset:scrollY})');
  }, select);
}
async function snap(name) {
  if (!output) return;
  await page.screenshot({ path: join(output, name + ".png"), animations: "disabled" });
  const bytes = await app.evaluate(async ({ BrowserWindow }) => {
    const child = BrowserWindow.getAllWindows().flatMap(w => w.contentView.children).find(c => c.webContents && c.getVisible());
    return child && (await child.webContents.capturePage()).toPNG().toString("base64");
  });
  if (bytes) writeFileSync(join(output, name + "-web.png"), Buffer.from(bytes, "base64"));
}
const initial = await h.snapshot();
const channel = initial.channels.find(c => !c.assistantId && !c.team).id;
const root = await h.command("message.send", { channel, text: "《科学的春天》哪一组先观察到新叶？" });
const other = await h.command("space.create", { name: "独立实验室" });
const messages = async () => (await h.snapshot()).channels.find(r => r.id === channel).messages;
const before = (await messages()).length;
const by = name => page.getByRole("button", { name, exact: true });
const browser = () => page.locator('#toolrail [data-id="browser"]');
async function visit(path) {
  const address = page.locator("#browserAddress");
  await address.fill(base + path);
  await address.press("Enter");
}
try {
  await launch();
  const mainDraft = "频道首页保留这句话";
  const topicDraft = "这是乙组的观察，请对照日记。";
  await page.locator("#draft").fill(mainDraft);
  const origin = page.locator("#msg-" + root);
  await origin.hover();
  await origin.getByRole("button", { name: "在话题中回复", exact: true }).click();
  await page.locator("#threadReply").fill(topicDraft);
  stage = "从原话题打开网页";
  await browser().click();
  await visit("/a");
  await active("/a", 1);
  stage = "两页来回切换，保留滚动位置";
  await by("新建网页标签").click();
  await visit("/b");
  await active("/b", 2);
  assert.equal(await selectRecord(), quote);
  const tab = group => page.getByRole("tab", { name: new RegExp(group + "组") });
  await tab("甲").click();
  await active("/a", 2);
  await tab("乙").click();
  await active("/b", 2);
  assert.ok((await selectRecord(false)).offset > 200);
  await snap("01-tabs");
  stage = "核对链接后取消";
  const review = page.locator("[data-web-review]");
  await by("引用链接").click();
  await review.waitFor();
  assert.ok((await review.innerText()).includes(base + "/b"));
  await review.getByRole("button", { name: "取消", exact: true }).click();
  await review.waitFor({ state: "hidden" });
  assert.equal((await messages()).length, before);
  assert.equal(await page.locator(".web-source-chips").count(), 0);
  if (!await page.locator("#browserAddress").isVisible()) await browser().click();
  await active("/b", 2);
  stage = "乙组网页选段回到原话题";
  assert.equal(await selectRecord(), quote);
  await by("引用选段").click();
  await review.waitFor();
  const reviewText = await review.innerText();
  for (const part of ["科学的春天 · 乙组", base + "/b", quote]) assert.ok(reviewText.includes(part), part);
  assert.ok(!reviewText.includes(unselected));
  await active("/b", 2);
  await snap("02-check");
  await review.getByRole("button", { name: "加入草稿", exact: true }).click();
  const topic = page.locator("#threadReply");
  await topic.waitFor();
  assert.equal(await topic.inputValue(), topicDraft);
  assert.equal(await page.locator("#draft").inputValue(), mainDraft);
  assert.equal((await messages()).length, before);
  await snap("03-topic");
  await page.locator("#threadForm").getByRole("button", { name: "回复", exact: true }).click();
  const sent = (await until(messages, data => data.length === before + 1)).at(-1);
  assert.equal(sent.reply, root);
  assert.equal(sent.body, topicDraft);
  assert.equal(sent.webSources.length, 1);
  assert.equal(sent.webSources[0].text, quote);
  assert.equal(sent.webSources[0].url, base + "/b");
  assert.ok(!JSON.stringify(sent).includes(unselected));
  assert.equal((await h.snapshot()).tasks.length, initial.tasks.length);
  assert.equal((await h.snapshot()).items.length, initial.items.length);
  stage = "重启及原页更新，旧摘录保留";
  await app.close();
  await h.stop();
  revised = true;
  await h.start();
  await launch();
  assert.deepEqual((await messages()).at(-1).webSources, sent.webSources);
  await originAfterRestart();
  async function originAfterRestart() {
    const source = page.locator("#msg-" + root);
    await source.hover();
    await source.getByRole("button", { name: "在话题中回复", exact: true }).click();
  }
  const snapshot = page.locator(".threadpane .web-source-snapshot").first();
  await snapshot.locator("summary").click();
  assert.equal(await snapshot.locator("blockquote").innerText(), quote);
  await snap("04-snapshot");
  await snapshot.getByRole("button", { name: "回到原网页" }).click();
  await active("/b", 1);
  assert.equal((await selectRecord(false)).text, updated);
  stage = "私信明确委托本机归档助手";
  const archivist = initial.assistants.find(a => a.engine === "local");
  const dm = initial.channels.find(r => r.privateOwner === "owner" && r.assistantId === archivist.id);
  await page.locator('#side [data-id="' + dm.id + '"]').first().click();
  if (!await page.locator("#browserAddress").isVisible()) await browser().click();
  await visit("/b");
  await active("/b", 1);
  assert.equal(await selectRecord(), updated);
  await by("引用选段").click();
  await page.locator("[data-web-review]").getByRole("button", { name: "加入草稿" }).click();
  const ask = page.locator('#composer input[name="askWithSources"]');
  assert.equal(await ask.isChecked(), false);
  const request = "整理新叶观察，保留出处";
  await page.locator("#draft").fill(request);
  await ask.check();
  await snap("05-private");
  await page.locator("#draft").press("Enter");
  const getJob = async () => (await h.snapshot()).tasks.find(t => t.channel === dm.id && t.prompt === request);
  const job = await until(getJob, t => t?.versions.length === 1);
  assert.equal(job.assistant, archivist.id);
  assert.equal(job.inputs.length, 1);
  assert.ok(job.inputs[0].body.includes(updated));
  assert.ok(!JSON.stringify(job).includes(unselected));
  const after = await h.snapshot();
  assert.ok(after.docs.find(d => d.id === job.versions[0]).body.includes(updated));
  assert.equal(after.items.length, initial.items.length);
  assert.equal(after.tasks.length, initial.tasks.length + 1);
  stage = "切换空间后销毁旧标签";
  await by("切换工作空间").click();
  await page.locator('.space-menu-results [data-space-id="' + other + '"]').last().click();
  await until(views, rows => rows.length === 0);
  assert.ok(!(await page.locator("body").innerText()).includes(quote));
  assert.equal(await page.locator(".web-source-snapshot").count(), 0);
  assert.equal((await messages()).length, before + 1);
  assert.equal((await h.snapshot()).tasks.length, initial.tasks.length + 1);
  assert.equal((await h.snapshot()).items.length, initial.items.length);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ pass: true, stage, browser: binary ? "packaged" : "source" }));
} catch (err) {
  console.error({ stage, errors });
  await snap("failure").catch(() => {});
  throw err;
} finally {
  try { await app?.close(); } finally { server.close(); server.closeAllConnections(); await h.close(); }
}
