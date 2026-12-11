import assert from "node:assert/strict";
import test from "node:test";
import { crc32 } from "node:zlib";
import { wordDocument, excelWorkbook } from "../public/office-export.js";

async function parts(blob) {
  const zip = Buffer.from(await blob.arrayBuffer());
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  let central = zip.readUInt32LE(end + 16);
  const files = new Map();
  for (let n = 0; n < zip.readUInt16LE(end + 10); n++) {
    assert.equal(zip.readUInt32LE(central), 0x02014b50);
    const filenameSize = zip.readUInt16LE(central + 28);
    const name = zip.toString("utf8", central + 46, central + 46 + filenameSize);
    const local = zip.readUInt32LE(central + 42);
    assert.equal(zip.readUInt32LE(local), 0x04034b50);
    const data = local + 30 + zip.readUInt16LE(local + 26);
    const bytes = zip.subarray(data, data + zip.readUInt32LE(central + 24));
    assert.equal(crc32(bytes), zip.readUInt32LE(central + 16));
    files.set(name, bytes.toString("utf8"));
    central += 46 + filenameSize;
  }
  assert.equal(central, end);
  return files;
}
test("Word 与 Excel 交付为有内容类型、入口关系和校验和的真实 Office 包", async () => {
  const word = await parts(wordDocument("客户交付", "# 记录\r\n甲方意见<&\t😀"));
  assert.match(word.get("[Content_Types].xml"), /wordprocessingml.document.main\+xml/);
  assert.match(word.get("_rels/.rels"), /Target="word\/document.xml"/);
  assert.match(word.get("word/document.xml"), /甲方意见&lt;&amp;<\/w:t><w:tab\/><w:t xml:space="preserve">😀/);
  const workbook = await parts(excelWorkbook({
    cols: ["客户反馈", "状态"], rows: [["=1+2", "已收集"], ["A&B", "待审查"]],
    details: [[], [["样本", "A<1"]]],
  }));
  assert.match(workbook.get("xl/workbook.xml"), /name="明细"/);
  assert.match(workbook.get("xl/_rels/workbook.xml.rels"), /Target="worksheets\/sheet2.xml"/);
  assert.match(workbook.get("xl/worksheets/sheet1.xml"), /t="inlineStr"><is><t xml:space="preserve">=1\+2/);
  assert.doesNotMatch(workbook.get("xl/worksheets/sheet1.xml"), /<f>/);
  assert.match(workbook.get("xl/worksheets/sheet2.xml"), /r="A2".*?>3<\/t>.*A&lt;1/);
});
