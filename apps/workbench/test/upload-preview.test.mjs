import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hydrateEvidenceInputs } from "../fde-inputs.mjs";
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

function deckBytes(target = "slides/slide2.xml", xml = "") {
  const py = String.raw`
import io, sys, zipfile
out = io.BytesIO()
with zipfile.ZipFile(out, "w") as z:
    z.writestr("ppt/presentation.xml", '<p xmlns:r="urn:rel"><sldIdLst><sldId r:id="show"/><sldId r:id="hidden"/></sldIdLst></p>')
    z.writestr("ppt/_rels/presentation.xml.rels", '<r><i Type="r/slide" Id="show" Target="' + sys.argv[1] + '"/><i Type="r/slide" Id="hidden" Target="slides/slide1.xml"/></r>')
    for index, flag in [(1, "0"), (2, "1")]:
        z.writestr("ppt/slides/slide%d.xml" % index, sys.argv[2] + '<sld show="%s"><cSld><spTree><p><t>Slide %d</t></p></spTree></cSld></sld>' % (flag, index))
    z.writestr("ppt/notesSlides/notesSlide1.xml", "<t>Internal note</t>")
sys.stdout.buffer.write(out.getvalue())
`;
  const { status, stdout } = spawnSync(python, ["-I", "-c", py, target, xml], { windowsHide: true });
  assert.equal(status, 0);
  return stdout;
}

test("Word 与 PowerPoint 仅向本轮已授权输入提供正文，按演示顺序编号，忽略隐藏页与备注", options, async t => {
  const folder = scratch(t);
  const ppt = saveMedia(folder, deckBytes(), "会议.PPTX");
  const doc = saveMedia(folder, Buffer.from(await wordDocument("标题", "仅限本次").arrayBuffer()), "通知.docx");
  const space = { docs: [ppt, doc] };
  assert.deepEqual(await readUploadPreview(folder, ppt), { kind: "pptx", pages: ["Slide 2", ""] });
  const inputs = space.docs.map(d => ({ id: d.id, sha: d.blob.sha, body: "" }));
  await hydrateEvidenceInputs(folder, space, { inputs });
  assert.match(inputs[0].body, /第 1 页\nSlide 2/);
  assert.doesNotMatch(inputs[0].body, /Slide 1|Internal note/);
  assert.match(inputs[1].body, /仅限本次/);
  inputs[0].sha = "changed";
  await assert.rejects(hydrateEvidenceInputs(folder, space, { inputs }), /已更换/);
});

test("PowerPoint 不读越界路径、外链或含 DTD 的 XML", options, async t => {
  const folder = scratch(t);
  for (const bytes of [deckBytes("../slide.xml"), deckBytes("https://example.invalid/slide.xml"),
    deckBytes(undefined, "<!DOCTYPE sld>")]) {
    await assert.rejects(readUploadPreview(folder, saveMedia(folder, bytes, "会议.pptx")), /无法读取 PowerPoint/);
  }
});
