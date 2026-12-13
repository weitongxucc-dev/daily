import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { readOfficeText, readWorkbook } from "../fde-inputs.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const executablePath = binary || process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(executablePath, "请指定 Windows 便携包或源码 Electron");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "daily-pinned-export-ui-"));
const shots = process.env.DAILY_EXPORT_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const h = await host("pinned-export", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const sheetMark = "<!-- miradesk-table:1 -->";
const title = "科学的春天 · 乙组 Word 报告";
const final = "# 科学的春天\n乙组新芽在第一日出现。\n两份网页甲乙组分别记录，课堂工作簿 B2 可复核。";
const current = "# 科学的春天\n内部 v3 补记：测量单位待定。";
const expiresAt = new Date(Date.now() + 3600000).toISOString();
let app, page, stage = "在隔离空间生成签收稿";
const shot = async name => { if (shots && page) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" }); };
const request = (path, { method = "GET", data = "", cookie } = {}) => new Promise((resolve, reject) => {
  const req = https.request(h.origin + path, { method, ca: readFileSync(h.cert),
    headers: { origin: h.origin, ...(cookie && { cookie }),
      ...(method === "POST" && { "content-type": "application/x-www-form-urlencoded" }) },
  }, response => {
    const chunks = [];
    response.on("data", chunk => chunks.push(chunk));
    response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString() }));
  });
  req.on("error", reject);
  req.end(data);
});

try {
  const { id: sid } = await h.snapshot();
  const report = await h.command("doc.save", { title, body: "# 科学的春天\n甲乙组共同试记 v1。" });
  await h.command("doc.edit", { id: report, expectedRevision: 1, title, body: final });
  await h.command("doc.finalize", { id: report, revision: 2, expectedFinal: null });
  const customer = await h.command("member.save", { name: "合成客户", role: "viewer" });
  const pub = await h.command("publish.deliverFinal", { id: report, version: 2, recipient: customer, expiresAt });
  const getPub = async () => (await h.snapshot()).publications.find(row => row.id === pub);
  const grant = (await getPub()).clientLinks[0].id;
  const pairing = await h.pairClient({ space: sid, recipient: customer, link: grant });
  const login = await request("/pair", { method: "POST", data: "code=" + pairing.code });
  assert.equal(login.status, 303);
  const cookie = login.headers["set-cookie"][0].split(";")[0];
  const read = await request("/client-copy/" + grant, { cookie });
  assert.equal(read.status, 200);
  assert.match(read.body, /乙组新芽/);
  const receipt = await request("/client-copy/" + grant, { method: "POST", cookie, data: new URLSearchParams({
    decision: "accept", version: "2", part: "0", line: "2", reason: "按乙组原文第二行签收。",
  }).toString() });
  assert.equal(receipt.status, 303);
  assert.equal((await getPub()).clientLinks[0].receipt.sourceRevision, 2);
  await h.command("doc.edit", { id: report, expectedRevision: 2, title, body: current });
  const workbookTitle = "课堂 Excel 观察记录";
  const oldTable = sheetMark + "\n| 观察日 | 乙组记录 |\n| --- | --- |\n| 第一日 | 看到新芽 |\n> | 原件定位 | 记录!B2 |";
  const earlyTable = oldTable.replace("看到新芽", "尚未出现新芽");
  const workbook = await h.command("doc.save", { title: workbookTitle, body: earlyTable });
  await h.command("doc.edit", { id: workbook, expectedRevision: 1, title: workbookTitle, body: oldTable });
  await h.command("doc.finalize", { id: workbook, revision: 2, expectedFinal: null });
  await h.command("doc.edit", { id: workbook, expectedRevision: 2, title: workbookTitle, body: oldTable.replace("看到新芽", "内部第三稿记录") });

  stage = "Windows 实际右栏打开与旧稿选择";
  app = await _electron.launch({ cwd, executablePath, args: [...(binary ? [] : ["."]),
    "--disable-gpu", "--user-data-dir=" + join(scratch, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(12000);
  if (!binary) await page.route("**/pinned-export.js", route => route.fulfill({
    path: join(cwd, "public/pinned-export.js"), contentType: "text/javascript",
  }));
  await page.setViewportSize({ width: 1450, height: 900 });
  await page.locator('#rail [data-id="docs"]').click();
  const dock = page.locator("#readerDock");
  const panel = dock.locator(".pinned-export");
  const picker = panel.getByRole("combobox", { name: "稿次" });
  const format = panel.getByRole("combobox", { name: "格式" });
  await button(page.locator("#dfResults"), title).click();
  await dock.locator("#documentPreview").getByText(/内部 v3/).waitFor();
  await button(dock, "导出").click();
  await panel.waitFor();
  await picker.selectOption({ label: "v2 · 已签收交付 · " + title });
  await panel.getByText("已签收 · 定向交付 · 1 位已签收收件人").waitFor();
  await shot("01-pinned-signed-scope");
  await page.evaluate(() => { Object.defineProperty(window, "showSaveFilePicker", { configurable: true, value: undefined }); });
  async function save(selectedFormat, localName) {
    await format.selectOption(selectedFormat);
    const path = join(scratch, localName);
    await app.evaluate(({ session }, output) => {
      globalThis.exportReceipt = undefined;
      session.defaultSession.once("will-download", (_event, item) => {
        item.setSavePath(output);
        item.once("done", (_event, result) => { globalThis.exportReceipt = { result, filename: item.getFilename() }; });
      });
    }, path);
    await button(panel, "保存文件").click();
    const result = await until(() => app.evaluate(() => globalThis.exportReceipt), Boolean);
    assert.equal(result.result, "completed");
    return { path, filename: result.filename };
  }

  stage = "宿主连接断开时从已授权本机快照下载签收稿";
  await page.context().setOffline(true);
  const md = await save("md", "pinned.md");
  const markdown = readFileSync(md.path, "utf8");
  assert.ok(markdown.startsWith(final));
  assert.match(markdown, /审核状态 · 已签收/);
  assert.match(markdown, /冻结交付.*v2/);
  assert.doesNotMatch(markdown, /内部 v3/);
  const word = await save("docx", "pinned.docx");
  const reopened = await readOfficeText(word.path, "pinned.docx");
  assert.match(reopened.text, /乙组新芽在第一日出现/);
  assert.match(reopened.text, /审核状态 · 已签收/);
  assert.doesNotMatch(reopened.text, /内部 v3/);
  assert.match(word.filename, /-v2-签收-[0-9a-f]{8}\.docx$/);
  const wordAgain = await save("docx", "pinned-second-copy.docx");
  assert.notEqual(wordAgain.filename, word.filename);
  assert.deepEqual(readFileSync(wordAgain.path), readFileSync(word.path));
  await shot("02-offline-saved-word");
  await picker.selectOption({ label: "v3 · 内部当前稿 · " + title });
  const internal = await save("md", "internal.md");
  const internalMarkdown = readFileSync(internal.path, "utf8");
  assert.ok(internalMarkdown.startsWith(current));
  assert.match(internalMarkdown, /稿次 · v3/);
  assert.match(internalMarkdown, /审核状态 · 未定稿/);
  assert.doesNotMatch(internalMarkdown, /冻结交付|乙组新芽在第一日出现/);
  await picker.selectOption({ label: "v2 · 已签收交付 · " + title });
  await page.context().setOffline(false);

  stage = "保存选择器等待时撤权，保护目标文件";
  await page.evaluate(() => {
    window.saveAttempts = 0;
    window.showSaveFilePicker = () => new Promise(accept => {
      window.acceptExportPicker = () => accept({ async createWritable() { window.saveAttempts++; return {
        async write() {}, async close() {}, async abort() {},
      }; } });
    });
  });
  await button(panel, "保存文件").click();
  await page.waitForFunction(() => typeof window.acceptExportPicker === "function");
  const updated = page.waitForResponse(response => response.url().endsWith("/api/state") && response.ok());
  await h.command("publish.withdrawLink", { id: pub, expectedRevision: (await getPub()).revision, link: grant });
  await updated;
  await page.evaluate(() => window.acceptExportPicker());
  await panel.getByText(/权限或所选稿次已变化/).waitFor();
  assert.equal(await page.evaluate(() => window.saveAttempts), 0);
  await shot("03-revoked-before-saving");

  stage = "课堂 Excel 下载后用实际读表器核对内容和元数据";
  await button(dock, "关闭预览").click();
  await button(page.locator("#dfResults"), workbookTitle).click();
  await button(page.getByRole("dialog"), "导出指定稿次").click();
  await panel.waitFor();
  await page.evaluate(() => { window.showSaveFilePicker = undefined; });
  mkdirSync(join(scratch, "blobs"), { recursive: true });
  async function reopenSheet(label, name) {
    await picker.selectOption({ label: label + " · " + workbookTitle });
    await format.locator('option[value="xlsx"]').waitFor({ state: "attached" });
    const sheet = await save("xlsx", name);
    const bytes = readFileSync(sheet.path);
    const sha = createHash("sha256").update(bytes).digest("hex");
    writeFileSync(join(scratch, "blobs", sha), bytes);
    return readWorkbook(scratch, { title: name, blob: { sha } });
  }
  const earlier = await reopenSheet("v1 · 内部旧稿", "class-v1.xlsx");
  assert.ok(earlier.entries.some(row => row.sheet === "记录" && row.cell === "B2" && row.quote === "尚未出现新芽"));
  const checked = await reopenSheet("v2 · 内部定稿", "class-v2.xlsx");
  assert.ok(checked.entries.some(row => row.sheet === "记录" && row.cell === "B2" && row.quote === "看到新芽"));
  assert.ok(!checked.entries.some(row => row.quote === "内部第三稿记录"));
  assert.ok(checked.entries.some(row => row.sheet === "来源与版本" && row.quote === "内部定稿"));
  assert.ok(checked.entries.some(row => row.sheet === "明细" && row.quote === "记录!B2"));
  await shot("04-pinned-xlsx-version");
  assert.equal((await h.snapshot()).docs.find(row => row.id === report).body, current);
  console.log(JSON.stringify({ packaged: Boolean(binary), signedRevision: 2, internalRevision: 3,
    offline: ["md", "docx"], workbookRevisions: [1, 2], revokedWrites: 0, bodyVerified: true }));
} catch (error) {
  await shot("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await app?.close(); } finally {
    try { await h.close(); } finally {
      rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
    }
  }
}
