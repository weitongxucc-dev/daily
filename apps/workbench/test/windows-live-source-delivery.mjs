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

import { initial } from "../model.mjs";
import { readOfficeText } from "../fde-inputs.mjs";
import { excelWorkbook } from "../public/office-export.js";
import { copyFileSync, existsSync } from "node:fs";
const sealed = process.env.DAILY_FULL_DOCUMENT_DPAPI_FILE;
delete process.env.DAILY_FULL_DOCUMENT_DPAPI_FILE;
assert.ok(sealed && existsSync(sealed));
const cwd = fileURLToPath(new URL("../", import.meta.url));
const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const output = process.env.DAILY_WEB_SHOTS;
if (output) mkdirSync(output, { recursive: true });
const h = await host("source-delivery", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
// Trust only the disposable local fixture certificate in this isolated Electron process.
const cert = readFileSync(h.cert);
const pin = createHash("sha256").update(new X509Certificate(cert).publicKey.export({
  type: "spki", format: "der",
})).digest("base64");
const quote = "乙组在第二天观察到五片新叶。";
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
    h1{font-size:23px}small{color:#527262}section{margin-top:10px}p{padding:15px 0;border-top:1px solid #d1dbdb}</style>
    <small>自然课　/　生长日记</small><h1>${title}</h1>
    <section><strong>观察记录</strong><p id="record">${a ? "甲组在第一天观察到三片新叶。" : revised ? updated : quote}</p>
    <small hidden>${unselected}</small></section><div style="height:700px"></div></html>`);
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
async function snap(name) {
  if (!output) return;
  await page.screenshot({ path: join(output, name + ".png"), animations: "disabled" });
  const bytes = await app.evaluate(async ({ BrowserWindow }) => {
    const child = BrowserWindow.getAllWindows().flatMap(w => w.contentView.children).find(c => c.webContents && c.getVisible());
    return child && (await child.webContents.capturePage()).toPNG().toString("base64");
  });
  if (bytes) writeFileSync(join(output, name + "-web.png"), Buffer.from(bytes, "base64"));
}
const model = "deepseek-flash";
const provider = { id: crypto.randomUUID(), generation: crypto.randomUUID(), credential: crypto.randomUUID(),
  name: "独立验收 DeepSeek", protocol: "openai-chat", access: "owner", enabled: true,
  models: [{ id: model, name: model, efforts: [], manual: true }], checks: {} };
const reference = { providerId: provider.id, engine: "openai", modelId: model };
async function pick(slot) {
  await slot.locator(".model-picker-model").click();
  const picker = page.getByRole("dialog", { name: "模型选择" });
  await picker.getByRole("searchbox", { name: "搜索模型" }).fill(model);
  await picker.getByRole("button", { name: /deepseek-flash.*独立验收 DeepSeek/ }).click();
  await button(picker, "确认选择").click();
}
function usage(task) {
  const row = task?.usage?.at(-1);
  assert.equal(task?.modelSelection?.providerId, provider.id, "运行必须保留正式供应商来源");
  assert.equal(task.modelSelection.modelId, model);
  assert.equal(row?.requestedModel, model);
  assert.match(row.reportedModel || "", /^deepseek[-.\w]*$/i);
  assert.ok(row.counts?.input > 0 && row.counts?.output > 0, "供应商应上报两个实际计数");
  return { requested: row.requestedModel, reported: row.reportedModel, input: row.counts.input, output: row.counts.output };
}
const state = initial(), space = state.spaces[0];
const writer = space.assistants.find(bot => bot.engine === "claude");
let channel;
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const by = name => button(page, name);
async function visit(path, count) {
  const address = page.locator("#browserAddress");
  await address.fill(base + path);
  await address.press("Enter");
  await active(path, count);
}
try {
  await h.stop();
  provider.endpoint = "https://api.deepseek.com";
  const vault = join(h.folder, "model-vault");
  mkdirSync(vault, {recursive:true});
  copyFileSync(sealed, join(vault, provider.credential + ".dpapi"));
  writer.modelSelection = { ...reference, source: "provider" };
  space.modelProviders = [provider];
  writeFileSync(join(h.folder, "workspace.json"), JSON.stringify(state));
  await h.start();
  assert.ok((await h.snapshot()).modelCatalog.some(row => row.providerId === provider.id && row.available));
  channel = (await h.snapshot()).channels.find(c => c.assistantId === writer.id && c.privateOwner === "owner").id;
  const itemCount = (await h.snapshot()).items.length;
  await h.upload("课堂记录.xlsx", await excelWorkbook({cols:["位置","温度"],rows:[["窗台","23"]]}).arrayBuffer());
  await launch();
  stage = "选择模型和 Excel";
  await pick(page.locator("#messageModelPicker"));
  await page.locator('#main [data-act="attach"]').click();
  const dialog = page.locator("#dialog");
  await dialog.getByLabel("课堂记录.xlsx", {exact:true}).check();
  await button(dialog, "确定").click();
  stage = "批准两页";
  await page.locator('#toolrail [data-id="browser"]').click();
  await visit("/a",1);
  await by("新建网页标签").click();
  await visit("/b",2);
  await by("批准读取两页").click();
  await by("核对授权范围").click();
  await by("批准并读取").waitFor();
  await snap("01-scope");
  await by("批准并读取").click();
  const panel = page.locator("[data-web-review]");
  await panel.waitFor();
  const checks = panel.getByRole("checkbox");
  assert.equal(await checks.count(), 2);
  await checks.first().uncheck();
  await checks.first().check();
  assert.ok(!(await panel.innerText()).includes(unselected));
  await snap("02-draft");
  await button(panel, "加入草稿").click();
  const request = "请仅据两份网页摘录和课堂记录表，写《科学的春天》课堂观察简报。列出甲乙两组各自在第几天观察到几片新叶、窗台温度，数字用阿拉伯数字，注明出处。生成并交付文件 科学的春天.md。";
  await page.locator("#draft").fill(request);
  await page.locator('#composer input[name="askWithSources"]').check();
  if (!process.argv.includes("--live")) console.log("preflight ok");
  else {
    stage = "DeepSeek 取材";
    await page.locator("#draft").press("Enter");
    let s, task;
    for (let i=0;i<240;i++) {
      await page.waitForTimeout(750);
      s = await h.snapshot();
      task = s.tasks.find(t => t.channel === channel && t.prompt === request);
      if (task?.versions.length || ["failed","waiting"].includes(task?.status)) break;
    }
    await snap("03-reply");
    console.log("task", task?.status, task?.inputs.length, task?.versions.length);
    const sent = s.channels.find(c => c.id === channel).messages.find(m => m.body === request);
    assert.equal(sent.webSources.length,2);
    assert.equal(sent.sourceRecords.length,1);
    assert.equal(task.inputs.length,3);
    assert.ok(!JSON.stringify(task).includes(unselected));
    console.log(usage(task));
    const doc = s.docs.find(d => d.id === task.versions[0]);
    assert.ok(doc);
    stage = "右栏导出 Word";
    const dock = page.locator("#readerDock");
    if (!await dock.isVisible()) await page.locator('#main [data-act="doc"][data-id="' + doc.id + '"]').first().click();
    await button(dock, "导出").click();
    const form = page.locator(".pinned-export:visible");
    await form.locator('[name="format"]').selectOption("docx");
    await snap("04-export");
    await page.evaluate(() => Object.defineProperty(window, "showSaveFilePicker", {value:undefined}));
    const target = join(h.folder,"report.docx");
    await app.evaluate(({session}, path) => {
      session.defaultSession.once("will-download", (_event, item) => { item.setSavePath(path); item.once("done", (_event, result) => { globalThis.wordSaved = result === "completed"; }); });
    },target);
    await button(form,"保存文件").click();
    await until(() => app.evaluate(() => globalThis.wordSaved), Boolean);
    const reopened = (await readOfficeText(target,"report.docx")).text;
    for (const token of ["科学的春天","23","3","5","课堂记录",base+"/a",base+"/b","v1","审核状态"]) assert.ok(reopened.includes(token),token);
    assert.ok(!reopened.includes(unselected));
    assert.doesNotMatch(reopened, /【出处[0-9]|出处未核实/);
    assert.ok(reopened.includes("!B2"));
    assert.match(reopened, /3\s*片/);
    assert.match(reopened, /5\s*片/);
    assert.ok(sent.sourceRecords[0].excerpts.some(row => row.cell === "B2" && row.text === "23"));
    console.log("word reopened",reopened.length,"source address present",reopened.includes("!B2"));
    stage = "Excel 回查";
    const ref = page.locator("#msg-" + sent.id + " .document-source-snapshot");
    await ref.locator("summary").click();
    const cell = ref.locator("li").filter({ hasText: "B2" });
    await button(cell, "定位原件").click();
    await page.locator("#dialog [data-selected-cell]").getByText("23", {exact:true}).waitFor();
    await snap("05-cell");
    assert.equal(s.items.length, itemCount);
    assert.deepEqual(errors, []);
    console.log("word verified",reopened.length);
  }
} catch (err) {
  console.error(stage, err.stack.slice(0,500),errors.slice(0,3));
  if (page && !page.isClosed()) await snap("failed").catch(()=>{});
  process.exitCode = 1;
} finally {
  if (app) await app.close().catch(()=>{});
  server.close();
  await h.close();
}
