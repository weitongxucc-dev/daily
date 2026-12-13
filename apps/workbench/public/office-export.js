// Office Open XML packages need only a few UTF-8 parts. Stored ZIP entries
// keep exports independent of Office installations and auxiliary executables.
const enc = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});
function archive(parts, mime) {
  const files = [], directory = [];
  let position = 0, directorySize = 0;
  for (const [path, xml] of Object.entries(parts)) {
    const name = enc.encode(path), bytes = enc.encode(xml);
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = new Uint8Array(30), l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(12, 33, true); // 1980-01-01, first valid DOS date
    l.setUint32(14, crc, true);
    l.setUint32(18, bytes.length, true);
    l.setUint32(22, bytes.length, true);
    l.setUint16(26, name.length, true);
    const central = new Uint8Array(46), c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    central.set(local.subarray(4, 28), 6);
    c.setUint32(42, position, true);
    files.push(local, name, bytes);
    directory.push(central, name);
    position += local.length + name.length + bytes.length;
    directorySize += central.length + name.length;
  }
  const end = new Uint8Array(22), e = new DataView(end.buffer), count = Object.keys(parts).length;
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, count, true);
  e.setUint16(10, count, true);
  e.setUint32(12, directorySize, true);
  e.setUint32(16, position, true);
  return new Blob([...files, ...directory, end], { type: mime });
}
const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006";
const typePrefix = "application/vnd.openxmlformats-officedocument.";
function escapeText(value) {
  return String(value).replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "\uFFFD")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function relationships(targets) {
  return header + '<Relationships xmlns="' + pkg + '/relationships">' +
    targets.map(([id, type, path]) => '<Relationship Id="' + id + '" Type="' + office + '/' +
      type + '" Target="' + path + '"/>').join("") + '</Relationships>';
}
function contentTypes(overrides) {
  return header + '<Types xmlns="' + pkg + '/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    overrides.map(([path, type]) => '<Override PartName="/' + path + '" ContentType="' +
      typePrefix + type + '"/>').join("") + '</Types>';
}
export function wordDocument(title, body, provenance = []) {
  function paragraph(text, bold = false) {
    const runs = text.split("\t").map((part) =>
      '<w:t xml:space="preserve">' + escapeText(part) + "</w:t>").join("<w:tab/>");
    return "<w:p><w:r>" + (bold ? "<w:rPr><w:b/></w:rPr>" : "") + runs + "</w:r></w:p>";
  }
  const path = "word/document.xml";
  const xml = header + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    paragraph(title, true) + body.split(/\r\n?|\n/).map((line) => {
      const heading = /^(#{1,6})\s+(.+)$/.exec(line);
      return paragraph(heading ? heading[2] : line, Boolean(heading));
    }).join("") + (provenance.length ? paragraph("来源与版本", true) +
      provenance.map(([name, value]) => paragraph(name + " · " + value)).join("") : "") +
    '<w:sectPr/></w:body></w:document>';
  return archive({
    "[Content_Types].xml": contentTypes([[path, "wordprocessingml.document.main+xml"]]),
    "_rels/.rels": relationships([["rId1", "officeDocument", path]]),
    [path]: xml,
  }, typePrefix + "wordprocessingml.document");
}
function columnName(index) {
  let name = "";
  for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26)) name = String.fromCharCode(65 + (i - 1) % 26) + name;
  return name;
}
export function excelWorkbook({ cols, rows, details, provenance }) {
  const xmlNS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  function worksheet(records) {
    return header + '<worksheet xmlns="' + xmlNS + '"><sheetData>' + records.map((cells, ri) => {
      const row = ri + 1;
      return '<row r="' + row + '">' + cells.map((value, ci) => {
        const text = String(value ?? "");
        if (text.length > 32767) throw Error("单元格超过 Excel 的 32,767 字符上限");
        return '<c r="' + columnName(ci) + row + '" t="inlineStr"><is><t xml:space="preserve">' +
          escapeText(text) + "</t></is></c>";
      }).join("") + "</row>";
    }).join("") + '</sheetData></worksheet>';
  }
  const path = "xl/workbook.xml", sheets = [["记录", [cols, ...rows]]];
  const children = (details || []).flatMap((items, i) => items.map(([name, value]) => [String(i + 2), name, value]));
  if (children.length) sheets.push(["明细", [["记录工作表行号", "项目", "说明"], ...children]]);
  if (provenance?.length) sheets.push(["来源与版本", [["字段", "值"], ...provenance]]);
  const overrides = [[path, "spreadsheetml.sheet.main+xml"]], rels = [];
  const parts = { "_rels/.rels": relationships([["rId1", "officeDocument", path]]) };
  parts[path] = header + '<workbook xmlns="' + xmlNS + '" xmlns:r="' + office + '"><sheets>' +
    sheets.map(([name, data], i) => {
      const n = i + 1, target = "worksheets/sheet" + n + ".xml";
      parts["xl/" + target] = worksheet(data);
      rels.push(["rId" + n, "worksheet", target]);
      overrides.push(["xl/" + target, "spreadsheetml.worksheet+xml"]);
      return '<sheet name="' + name + '" sheetId="' + n + '" r:id="rId' + n + '"/>';
    }).join("") + "</sheets></workbook>";
  parts["xl/_rels/workbook.xml.rels"] = relationships(rels);
  parts["[Content_Types].xml"] = contentTypes(overrides);
  return archive(parts, typePrefix + "spreadsheetml.sheet");
}
