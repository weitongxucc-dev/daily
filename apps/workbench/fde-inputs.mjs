import { execFile } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const parser = fileURLToPath(new URL("./fde-xlsx.py", import.meta.url));
const outputLimit = 60000;

export async function readWorkbook(folder, doc, signal) {
  if (!/^[a-f0-9]{64}$/.test(doc?.blob?.sha) || !/\.xlsx$/i.test(doc.title)) throw Error("工作簿原件不可用");
  const python = process.platform === "win32" ? "python" : "python3";
  try {
    const { stdout } = await exec(python, ["-I", parser, join(folder, "blobs", doc.blob.sha), "--cells"],
      { signal, timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true });
    return JSON.parse(stdout);
  } catch (error) {
    signal?.throwIfAborted();
    throw Error(error.code === "ENOENT" ? "读取工作簿需要 Python 3" : "无法读取工作簿原件，请检查 XLSX 文件");
  }
}

export async function indexReviewWorkbooks(folder, space, task, signal) {
  const indexed = [];
  for (const input of task.inputs) {
    const doc = space.docs.find((d) => d.id === input.id);
    if (input.original || !doc?.blob || !/\.xlsx$/i.test(doc.title)) continue;
    let indexedSheet;
    try {
      indexedSheet = await readWorkbook(folder, doc, signal);
    } catch (error) {
      signal.throwIfAborted();
      input.original = { kind: "sheet", sha: doc.blob.sha, entries: [], error: error.message };
      input.body += "\n" + error.message;
      indexed.push(input);
      continue;
    }
    const { entries, truncated } = indexedSheet;
    input.original = { kind: "sheet", sha: doc.blob.sha, entries, ...(truncated && { truncated: true }) };
    input.body += "\n" + entries.map((e) => e.sheet + "!" + e.cell + " = " + e.quote).join("\n");
    if (truncated) input.body += "\n工作簿索引已截取，请分批核对。";
    indexed.push(input);
  }
  return indexed;
}

export function saveTranscript(doc, p) {
  if (!doc?.blob?.mime.startsWith("audio/")) throw Error("请选择录音原件");
  if (p.expectedRevision !== (doc.revision || 1)) throw Error("转录版本已变更，请重新打开");
  if (typeof p.text !== "string" || !p.text.trim() || p.text.length > outputLimit) throw Error("请输入 1 至 60000 字的时间戳转录");
  let previous = -1;
  const entries = p.text.trim().split(/\r?\n/).filter((line) => line.trim()).map((line) => {
    const m = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?(\.\d{1,3})?\s+(.+)$/.exec(line.trim());
    if (!m || !m[5].trim()) throw Error("每行请填写 时间戳 和转录，例如 00:12 主管原话");
    const seconds = (m[3] ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) :
      Number(m[1]) * 60 + Number(m[2])) + Number(m[4] || 0);
    if (seconds <= previous) throw Error("转录时间须按先后排列，不能重复");
    if (seconds >= doc.blob.duration) throw Error("时间戳超出录音时长");
    previous = seconds;
    return { seconds, stamp: line.trim().split(/\s/, 1)[0], quote: m[5].trim() };
  });
  doc.original = { kind: "audio", sha: doc.blob.sha, entries };
  doc.body = entries.map((e) => e.stamp + " " + e.quote).join("\n");
  doc.revision = (doc.revision || 1) + 1;
  return doc.id;
}

function formatPDF(text) {
  return text.trimEnd().split("\f").slice(0, 30).map((page, index) =>
    page.split(/\r?\n/).map((line, lineIndex) =>
      "P" + (index + 1) + ":L" + (lineIndex + 1) + " " + line,
    ).join("\n"),
  ).join("\n\n");
}

async function attachmentText(doc, file, signal) {
  const options = { signal, timeout: 15000, windowsHide: true, maxBuffer: 1024 * 1024 };
  if (doc.blob.mime === "application/pdf") {
    const { stdout } = await exec("pdftotext", ["-f", "1", "-l", "30", "-layout", "-enc", "UTF-8", file, "-"], options);
    if (!stdout.trim()) return "PDF 没有可提取的文本层，请在资料库补充 OCR 文本或人工转录。";
    return "PDF 文本层 · 前 30 页以内。P 和 L 分别为页码和提取后的行号。\n" + formatPDF(stdout);
  }
  const python = process.platform === "win32" ? "python" : "python3";
  const { stdout } = await exec(python, ["-I", parser, file], options);
  if (!stdout.trim()) return "工作簿没有可读的非空单元格。";
  return "Excel 台账 · 以工作表和单元格地址标注。公式只读取文件中保存的值。\n" + stdout;
}

export async function hydrateEvidenceInputs(data, space, task, signal) {
  const docs = new Map(space.docs.map((doc) => [doc.id, doc]));
  let remaining = outputLimit;
  for (const input of task.inputs) {
    if (input.original) continue;
    const doc = docs.get(input.id);
    const blob = doc?.blob;
    if (!blob || !/^[a-f0-9]{64}$/.test(blob.sha)) continue;
    const pdf = blob.mime === "application/pdf";
    const sheet = /\.xlsx$/i.test(doc.title);
    if (!pdf && !sheet) continue;
    if (remaining <= 0) {
      input.body += "\n本轮附件文本额度已用完，请分批核验原件。";
      continue;
    }
    try {
      const text = await attachmentText(doc, join(data, "blobs", blob.sha), signal);
      input.body += "\n" + text.slice(0, remaining);
      if (text.length > remaining) input.body += "\n本轮文本已截取，请补充需要核验的原文片段。";
      remaining -= text.length;
    } catch (error) {
      signal?.throwIfAborted();
      input.body += "\n" + (error.code === "ENOENT"
        ? pdf ? "缺少 pdftotext。请将 PDF 原文片段存入资料库。" : "缺少 Python 3。请在资料库提供台账的文本导出。"
        : "附件未能提取文本。请核对原件并提供带页码或行号的摘录。");
    }
  }
}
