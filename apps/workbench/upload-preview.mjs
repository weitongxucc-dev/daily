import { execFile } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { pdfTextCommand, readWorkbook } from "./fde-inputs.mjs";

const run = promisify(execFile);
const word = fileURLToPath(new URL("./docx-text.py", import.meta.url));
const options = { timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true };

export async function readUploadPreview(folder, doc) {
  if (!/^[a-f0-9]{64}$/.test(doc?.blob?.sha)) throw Error("附件标识无效");
  const file = join(folder, "blobs", doc.blob.sha);
  if (doc.blob.mime === "application/pdf") {
    try {
      const { stdout } = await run(pdfTextCommand(), ["-f", "1", "-l", "30", "-layout", "-enc", "UTF-8", file, "-"], options);
      const pages = stdout.replace(/\f$/, "").split("\f");
      return { kind: "pdf", pages };
    } catch (e) {
      throw Error(e.code === "ENOENT" ? "本机未安装 pdftotext，无法读取 PDF 文本层" :
        "无法读取 PDF 文本层，请检查文件是否加密、损坏或过大");
    }
  }
  if (/\.xlsx$/i.test(doc.title)) return { kind: "xlsx", ...await readWorkbook(folder, doc) };
  if (/\.docx$/i.test(doc.title)) {
    try {
      const python = process.platform === "win32" ? "python" : "python3";
      const { stdout } = await run(python, ["-I", word, file], options);
      return { kind: "docx", text: stdout };
    } catch (e) {
      throw Error(e.code === "ENOENT" ? "本机未安装 Python 3，无法读取 Word 正文" :
        "无法读取 Word 正文，请检查文件是否加密、损坏或正文 XML 超过 4 MiB");
    }
  }
  throw Error("暂不支持此格式的预览");
}
