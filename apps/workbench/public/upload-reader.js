import { userError } from "./user-error.js";
// Attachment content is always inert text. Do not inject documents or load linked resources.
function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

async function read(d, space) {
  if (d.blob.mime !== "application/pdf" && /\.(txt|md|markdown|csv|tsv|json|log)$/i.test(d.title)) {
    const response = await fetch("/media/" + encodeURIComponent(d.id));
    if (!response.ok) throw Error("原件已不可见或无法读取");
    const bytes = await response.arrayBuffer();
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (text.includes("\0")) throw Error();
      return { kind: "text", text };
    } catch {
      throw Error("无法识别正文编码，请提供 UTF-8 文本");
    }
  }
  const query = new URLSearchParams({ space, doc: d.id, sha: d.blob.sha });
  const response = await fetch("/api/upload-preview?" + query);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "无法读取附件");
  return data;
}

function sections(text) {
  const result = [];
  for (let i = 0; i < text.length;) {
    let end = Math.min(i + 32000, text.length);
    if (end < text.length) {
      const boundary = text.slice(end - 4000, end).lastIndexOf("\n");
      if (boundary >= 0) end = end - 4000 + boundary + 1;
      if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    }
    result.push(text.slice(i, end));
    i = end;
  }
  return result;
}

function renderSheet(entries) {
  const rows = new Map(), letters = new Set();
  for (const entry of entries) {
    const [, column, number] = /^([A-Z]+)(\d+)$/.exec(entry.cell);
    if (!rows.has(number)) rows.set(number, new Map());
    letters.add(column);
    rows.get(number).set(column, entry.quote);
  }
  const columns = [...letters].sort((a, b) => a.length - b.length || a.localeCompare(b));
  const table = element("table");
  const header = table.createTHead().insertRow();
  const body = table.createTBody();
  // A sparse workbook can have thousands of distinct columns. Keep the DOM bounded.
  if (columns.length * rows.size > 25000) {
    header.append(element("th", "位置"), element("th", "内容"));
    for (const { cell, quote } of entries) {
      const row = body.insertRow();
      const value = element("td", quote);
      value.dataset.cell = cell;
      row.append(element("th", cell), value);
    }
  } else {
    header.append(element("th", "行"), ...columns.map(letter => element("th", letter)));
    for (const [number, cells] of rows) {
      const row = body.insertRow();
      row.append(element("th", number));
      for (const letter of columns) {
        const cell = element("td", cells.get(letter) || "");
        cell.dataset.cell = letter + number;
        row.append(cell);
      }
    }
  }
  return table;
}

export async function mountUpload(d, spaceId, container, onUnavailable = () => {}) {
  container.textContent = "正在本机读取…";
  let data;
  try {
    data = await read(d, spaceId);
    if (data.kind === "pptx" && !data.pages.some(page => page.trim()))
      throw Error("演示文稿没有可读取的幻灯片文字");
    if (data.kind === "pdf" && !data.pages.some(page => page.trim()))
      throw Error("PDF 没有可提取的文本层，扫描件需要先做文字识别");
    if (data.kind === "xlsx" && !data.entries.length)
      throw Error(data.truncated ? "预览范围内没有可读单元格，工作簿已截取" : "工作簿没有可读单元格");
    if (data.text !== undefined && !data.text.trim()) throw Error("文件中未找到可读正文");
  } catch (error) {
    if (!container.isConnected) return;
    container.textContent = (error instanceof TypeError ? "本机预览服务暂不可用" : userError(error)) + "。请下载原件查看。";
    container.dataset.uploadKind = "error";
    onUnavailable();
    return;
  }
  if (!container.isConnected) return;
  const body = element("div");
  body.dataset.uploadBody = "";
  body.className = "prose";
  const workbook = data.kind === "xlsx";
  const parts = workbook ? [...new Set(data.entries.map(e => e.sheet))] : data.pages || sections(data.text);
  const note = element("small", {
    pptx: "已提取 " + parts.length + " 页幻灯片文字 · 图片、版式和备注未读取",
    pdf: "已提取 " + parts.length + " 页文本层 · 仅检查前 30 页，图片未读取",
    docx: "Word 正文 · 仅显示文字，不含图片和版式",
    text: "UTF-8 原文",
    xlsx: parts.length + " 张有可读单元格的工作表 · 仅显示非空行列 · 公式显示已保存的值" +
      (data.truncated ? " · 内容已截取，请下载原件查看全部" : ""),
  }[data.kind]);
  container.replaceChildren(note);
  function show(index) {
    if (workbook) body.replaceChildren(renderSheet(data.entries.filter(e => e.sheet === parts[index])));
    else body.textContent = data.pages && !parts[index].trim() ? "本页没有可提取的文字" : parts[index];
    body.scrollTop = body.scrollLeft = 0;
  }
  if (parts.length > 1 || workbook) {
    const select = element("select");
    select.setAttribute("aria-label", workbook ? "选择工作表" : "选择页面");
    parts.forEach((part, i) => select.add(new Option(workbook ? part : "第 " + (i + 1) + " / " + parts.length + " 页", i)));
    select.onchange = () => show(select.selectedIndex);
    container.append(select);
  }
  container.append(body);
  show(0);
  container.dataset.uploadKind = data.kind;
}
