import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveMedia } from "../media.mjs";
import { readUploadPreview } from "../upload-preview.mjs";
import { excelWorkbook, wordDocument } from "../public/office-export.js";

const python = process.platform === "win32" ? "python" : "python3";
const options = { skip: spawnSync(python, ["--version"], { windowsHide: true }).error ? "需要 Python 3" : false };

function scratch(t) {
  const folder = mkdtempSync(join(tmpdir(), "daily-upload-preview-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("原件预览限定文件标识与格式", async t => {
  const folder = scratch(t);
  await assert.rejects(readUploadPreview(folder, { title: "a.docx", blob: { sha: "" } }), /标识/);
  const other = saveMedia(folder, Buffer.from("opaque"), "unrelated.bin");
  await assert.rejects(readUploadPreview(folder, other), /不支持/);
});

test("读取 Word 正文与制表符，Excel 单元格位置和缓存值", options, async t => {
  const folder = scratch(t);
  const doc = wordDocument("例会", "确认时间\t周五\n按原文保留 <b> & 👍");
  const result = await readUploadPreview(folder, saveMedia(folder, Buffer.from(await doc.arrayBuffer()), "纪要.DOCX"));
  assert.equal(result.kind, "docx");
  assert.match(result.text, /确认时间\t周五\n按原文保留 <b> & 👍/);
  const book = excelWorkbook({ cols: ["日期", "时刻"], rows: [["周五", "09:12"]] });
  const sheet = await readUploadPreview(folder, saveMedia(folder, Buffer.from(await book.arrayBuffer()), "会议.xlsx"));
  assert.equal(sheet.kind, "xlsx");
  assert.equal(sheet.entries.find(cell => cell.cell === "B2").quote, "09:12");
});

test("损坏的 Word 不向界面返回本地路径", options, async t => {
  const folder = scratch(t);
  const doc = saveMedia(folder, Buffer.from("broken"), "examine.docx");
  await assert.rejects(readUploadPreview(folder, doc), error =>
    error.message.startsWith("无法读取 Word 正文") && !error.message.includes(folder));
});
