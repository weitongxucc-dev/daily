import { execFile } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const parser = fileURLToPath(new URL("./fde-xlsx.py", import.meta.url));
const outputLimit = 60000;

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
