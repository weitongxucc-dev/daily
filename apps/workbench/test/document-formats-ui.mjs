// Exercise the actual file picker, document dialog and Electron downloads.
// MIRADESK_TEST_EXE selects the packaged desktop and its matching packaged host.
// DAILY_TEST_FORMAT_SHOTS optionally stores per-format screenshots.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { excelWorkbook, wordDocument } from "../public/office-export.js";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

function pdf() {
  const stream = "BT /F1 14 Tf 20 200 Td (Policy: Eligible contracts only.) Tj ET";
  const second = "BT /F1 14 Tf 20 200 Td (Renewals excluded.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 7 0 R >>",
    "<< /Length " + second.length + " >>\nstream\n" + second + "\nendstream",
  ];
  let output = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = output.length;
    output += (index + 1) + " 0 obj\n" + object + "\nendobj\n";
    return offset;
  });
  const xref = output.length;
  return Buffer.from(output + "xref\n0 8\n0000000000 65535 f \n" + offsets.map((offset) =>
    String(offset).padStart(10, "0") + " 00000 n \n").join("") +
    "trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
}

async function samples(page) {
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 140;
    const context = canvas.getContext("2d");
    context.fillStyle = "#144e64";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#fff";
    context.font = "24px sans-serif";
    context.fillText("Daily · 现场照片样本", 36, 80);
    return canvas.toDataURL().split(",")[1];
  });
  const bytes = async (blob) => Buffer.from(await blob.arrayBuffer());
  return [
    { kind: "docx", name: "项目纪要.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: await bytes(wordDocument("内部同步", "请确认周三的交付窗口。")), text: ["请确认周三的交付窗口"] },
    { kind: "xlsx", name: "工单明细.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: await bytes(excelWorkbook({ cols: ["工单", "提交", "首次人工响应"], rows: [["W-17", "09:00", "09:12"]],
        details: [[["处理状态", "已核验单条，待统计全量"]]] })),
      text: ["首次人工响应", "W-17", "09:00", "09:12"] },
    { kind: "pdf", name: "合同口径.pdf", mimeType: "application/pdf", buffer: pdf(), text: ["Eligible contracts only"] },
    { kind: "png", name: "现场照片.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") },
    { kind: "txt", name: "访谈.txt", mimeType: "text/plain", buffer: Buffer.from("主管反馈需要补齐排班。"), text: ["补齐排班"] },
    { kind: "md", name: "进度.md", mimeType: "text/markdown", buffer: Buffer.from("# 试点进度\n\n已完成**首轮复盘**。"), text: ["首轮复盘"] },
    { kind: "csv", name: "跟进.csv", mimeType: "text/csv", buffer: Buffer.from("客户,状态\n东区,待签收\n"), text: ["东区", "待签收"] },
    { kind: "markdown", name: "备注.markdown", mimeType: "text/markdown", buffer: Buffer.from("## 现场补充\n\n有两位轮岗同事。"), text: ["两位轮岗同事"] },
    { kind: "tsv", name: "排班.tsv", mimeType: "text/tab-separated-values", buffer: Buffer.from("时段\t人员\n早班\t小陈\n"), text: ["早班", "小陈"] },
    { kind: "json", name: "事件.json", mimeType: "application/json", buffer: Buffer.from('{"id":"A-399","status":"pending"}'), text: ["A-399", "pending"] },
    { kind: "log", name: "执行.log", mimeType: "text/plain", buffer: Buffer.from("2026-12-10 10:22:47 同步成功"), text: ["同步成功"] },
    { kind: "broken", name: "损坏.docx", mimeType: "application/octet-stream", buffer: Buffer.from("malformed document"), text: ["malformed document"] },
    { kind: "large-txt", name: "长记录.txt", mimeType: "text/plain", buffer: Buffer.from("日常日志样本\n" + "普通文本记录\n".repeat(10800) + "长记录已结束"), text: ["日常日志样本"] },
  ];
}

async function download(app, link, path, original) {
  await app.evaluate(({ session }, destination) => {
    globalThis.savedOriginal = new Promise((resolve) => {
      const timeout = setTimeout(() => resolve("timeout"), 8000);
      session.defaultSession.once("will-download", (_event, item) => {
        item.setSavePath(destination);
        item.once("done", (_event, state) => {
          clearTimeout(timeout);
          resolve(state);
        });
      });
    });
  }, path);
  await link.click();
  assert.equal(await app.evaluate(() => globalThis.savedOriginal), "completed", path);
  assert.ok(readFileSync(path).equals(original), "下载内容与上传原件不同 " + path);
}

const binary = process.env.MIRADESK_TEST_EXE;
const shots = process.env.DAILY_TEST_FORMAT_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const h = await host("document-formats", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page;
try {
  app = await _electron.launch({
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    executablePath: binary || process.env.DAILY_TEST_SOURCE_ELECTRON,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "ui")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port },
  });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(12000);
  const version = await app.evaluate(({ app }) => app.getVersion());
  const baseline = binary && version === "0.4.8";
  const dialog = page.locator(baseline ? "#dialog" : "#readerDock");
  const files = await samples(page);
  await page.locator('#rail [data-id="docs"]').click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /上传文件/ }).first().click();
  await (await chooser).setFiles(files.map(({ name, mimeType, buffer }) => ({ name, mimeType, buffer })));
  const results = page.locator("#dfResults");
  await results.getByRole("button", { name: files.at(-1).name, exact: true }).waitFor();
  const { docs } = await h.snapshot();
  for (const file of files) {
    const doc = docs.find((row) => row.title === file.name);
    assert.ok(doc, "资料库缺少 " + file.name);
    await results.getByRole("button", { name: file.name, exact: true }).click();
    await dialog.waitFor();
    if (doc.blob && !baseline) {
      assert.equal(await dialog.locator("#readerTitle").innerText(), file.name);
      await dialog.locator(".reader-version").getByText("v" + (doc.revision || 1), { exact: true }).waitFor();
    }
    const link = dialog.getByRole("link", { name: "下载原文件", exact: true });
    let preview;
    if (file.kind === "png") {
      const picture = dialog.getByRole("img", { name: file.name });
      await picture.waitFor();
      assert.deepEqual(await picture.evaluate(async (img) => {
        await img.decode();
        return [img.naturalWidth, img.naturalHeight];
      }), [320, 140]);
      preview = "图片";
    } else if (doc.blob && baseline) {
      assert.ok(!file.text.some((part) => (doc.body || "").includes(part)));
      const visible = await dialog.innerText();
      assert.ok(!file.text.some((part) => visible.includes(part)));
      assert.equal(await dialog.locator("iframe,object,embed,canvas").count(), 0);
      preview = "仅下载";
    } else {
      const content = dialog.locator(doc.blob ? "#uploadPreview [data-upload-body]" : "#documentPreview");
      if (file.kind === "broken") {
        const error = dialog.locator('#uploadPreview [data-upload-kind="error"], #uploadPreview[data-upload-kind="error"]');
        await error.waitFor();
        assert.match(await error.innerText(), /无法读取 Word 正文.*请下载原件查看/);
      } else {
        await content.waitFor();
        const value = await content.innerText();
        for (const part of file.text) assert.ok(value.includes(part), file.name + " 缺少 " + part);
        if (doc.blob) {
          const type = ["docx", "xlsx", "pdf"].includes(file.kind) ? file.kind : "text";
          assert.equal(await dialog.locator("#uploadPreview").getAttribute("data-upload-kind"), type);
        }
      }
      if (file.kind === "xlsx") {
        const cell = (name) => content.locator('[data-cell="' + name + '"]');
        assert.equal(await cell("B2").innerText(), "09:00");
        assert.equal(await cell("C2").innerText(), "09:12");
        const select = dialog.getByRole("combobox", { name: "选择工作表" });
        await select.selectOption({ index: 1 });
        await content.getByText("已核验单条，待统计全量").waitFor();
        await select.selectOption({ index: 0 });
        await content.getByText("09:12").waitFor();
      }
      if (file.kind === "pdf") {
        const select = dialog.getByRole("combobox", { name: "选择页面" });
        await select.selectOption({ index: 1 });
        assert.match(await content.innerText(), /Renewals excluded/);
        await select.selectOption({ index: 0 });
        assert.ok((await content.innerText()).includes(file.text[0]));
      }
      if (file.kind === "large-txt") {
        const select = dialog.getByRole("combobox", { name: "选择页面" });
        const count = await select.locator("option").count();
        assert.ok(count > 1);
        let all = "";
        for (let index = 0; index < count; index++) {
          await select.selectOption({ index });
          all += await content.textContent();
        }
        assert.ok(file.buffer.equals(Buffer.from(all)), "分页不能丢失、重复或损坏中文字符");
      }
      if (file.kind === "md") assert.equal(await content.locator("strong").innerText(), "首轮复盘");
      preview = file.kind === "broken" ? "明确失败" : "正文";
    }
    if (doc.blob) await download(app, link, join(h.folder, "saved-" + file.name), file.buffer);
    if (shots) await page.screenshot({ path: join(shots, file.kind + ".png") });
    console.log(JSON.stringify({ version, name: file.name, preview, original: doc.blob ? "下载逐字节一致" : "转文档", bytes: file.buffer.length }));
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  }
} catch (error) {
  if (page && !page.isClosed() && shots) await page.screenshot({ path: join(shots, "failure.png") }).catch(() => {});
  throw error;
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
