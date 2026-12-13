import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const parser = fileURLToPath(new URL("./fde-xlsx.py", import.meta.url));
const outputLimit = 60000;

export function pdfTextCommand(env = process.env) {
  if (process.platform !== "win32") return "pdftotext";
  const folders = (env.PATH || env.Path || "").split(delimiter)
    .map(folder => folder.trim().replace(/^"|"$/g, ""));
  if (env.ProgramFiles && isAbsolute(env.ProgramFiles)) {
    for (const runtime of ["ucrt64", "mingw64"]) {
      folders.push(join(env.ProgramFiles, "Git", runtime, "bin"));
    }
  }
  return folders.filter(isAbsolute).map(folder => join(folder, "pdftotext.exe"))
    .find(file => existsSync(file)) || "pdftotext";
}

const office = fileURLToPath(new URL("./office-text.py", import.meta.url));

export async function readOfficeText(file, title, signal) {
  const deck = /\.pptx$/i.test(title);
  try {
    const { stdout } = await exec(process.platform === "win32" ? "python" : "python3",
      ["-I", office, file, deck ? "pptx" : "docx"],
      { signal, timeout: 15000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    return deck ? { kind: "pptx", pages: JSON.parse(stdout) } : { kind: "docx", text: stdout };
  } catch (error) {
    signal?.throwIfAborted();
    const label = deck ? "PowerPoint" : "Word";
    throw Error(error.code === "ENOENT" ? "本机未安装 Python 3，无法读取 " + label + " 正文" :
      "无法读取 " + label + " 正文，请检查文件是否加密、损坏或正文 XML 超过 4 MiB" + (deck ? "、超过 300 页" : ""));
  }
}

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
    if (input.sha && doc.blob.sha !== input.sha) throw Error("工作簿原件已更换，请重新授权");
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

// Only the run's frozen snapshot may become evidence. A transcript saved
// later in the library needs a separate, explicit grant for this conversation.
export function attachmentReadings(space, task) {
  if (!task.chatAttachments) return [];
  const readings = [];
  for (const input of task.inputs) {
    const source = space.docs.find(doc => doc.id === input.id);
    const original = input.original;
    const count = original?.entries?.length || 0;
    if (source?.blob?.mime?.startsWith("audio/")) {
      const pending = original?.kind !== "audio" || !count;
      if (pending) input.pendingAudio = true;
      readings.push({ id: input.id, title: input.title, pending,
        detail: pending ? "未读取录音，缺少时间戳转录" :
          (original.source === "faster-whisper" ? "本地转写" : "手动转录") + " · " + count + " 段" });
    } else if (original?.kind === "sheet") {
      readings.push({ id: input.id, title: input.title,
        detail: original.error || (!count ? "没有可读单元格" :
          "读取 " + count + " 个单元格" + (original.truncated ? "（部分）" : "")) });
    }
  }
  return readings;
}

// Labels identify only entries in this run's frozen inputs. The model cannot
// supply a file path, a quote or an original-file URL.
export function usesOriginalEvidence(task) {
  return Boolean(task.chatAttachments && (task.revokedInputs?.length ||
    (!task.fde && task.inputs.some(input => input.pendingAudio || (input.sha && /\.(docx|pptx)$/i.test(input.title)) || ["audio", "sheet"].includes(input.original?.kind)))));
}

// Detect a provider action envelope in prose without interpreting Markdown
// code samples as attempted calls. Unknown operations are never executed.
export function containsModelAction(body) {
  let fence = "";
  for (const line of body.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = "";
      continue;
    }
    if (marker) { fence = marker[1]; continue; }
    if (/^(?: {4}|\t)/.test(line)) continue;
    const prose = line.replace(/(`+)[^`]*?\1/g, "");
    if (/<[|｜]{1,2}DSML[|｜]{1,2}\s*(?:(?:(?:tool|function)_?)?calls\s*>|invoke\s+name\s*=)/i.test(prose)) return true;
  }
  return false;
}

export function originalPrompt(input, index) {
  if (input.pendingAudio) return "未读取录音。缺少时间戳转录，不得推断录音内容或引用录音。";
  if (input.webCitation) return "【出处" + (index + 1) + ".1】 " + input.body;
  if (!input.original?.entries.length) return input.body;
  return input.original.entries.map((entry, offset) => {
    const location = entry.sheet ? entry.sheet + "!" + entry.cell : entry.stamp;
    return "【出处" + (index + 1) + "." + (offset + 1) + "】 " + location + " = " + entry.quote;
  }).join("\n") + (input.original.truncated ? "\n原件索引已截取。" : "");
}
export function citedDelivery(body, inputs) {
  const citations = [];
  // Some providers echo the location inside the bracket. Accept it only
  // when both indices and the extra locator match the frozen original.
  const text = body.replace(/【出处([1-9]\d{0,3})\.([1-9]\d{0,5})(?:\.([^】\r\n]{1,128}))?】/g, (token, i, j, locator, offset) => {
    const input = inputs[Number(i) - 1];
    if (input?.webCitation && j === "1" && locator === undefined) {
      const { title, capturedAt } = input.webCitation;
      const label = title.replace(/[\x00-\x1f<>[\]()*_#|!~\x60\\]/g, " ").trim().slice(0, 96);
      return "〔" + (label || input.title) + " · " + capturedAt + "〕";
    }
    const original = input?.original;
    const entry = original?.entries[Number(j) - 1];
    if (!entry) return "〔出处未核实〕";
    const location = entry.sheet ? entry.sheet + "!" + entry.cell : entry.stamp;
    // Older prompts used a literal placeholder. Never infer a location from
    // a value alone. Require the frozen index AND a full exact cell value.
    const repeatedPlaceholder = locator === "条目" && entry.sheet && entry.quote;
    if (locator !== undefined && locator !== location) {
      const start = offset - (entry.quote?.length || 0);
      if (!repeatedPlaceholder || start < 0 || (start && !/[：:\s]/u.test(body[start-1])) ||
          body.slice(start, offset) !== entry.quote) return "〔出处未核实〕";
    }
    if (!citations.some(c => c.doc === input.id && c.entry === Number(j) - 1)) {
      citations.push({ ...entry, doc: input.id, entry: Number(j) - 1, title: input.title,
        kind: original.kind, sha: original.sha, revision: input.revision });
    }
    return "〔" + input.title + " · " + (entry.sheet ? entry.sheet + "!" + entry.cell : entry.stamp) + "〕";
  });
  return { text, citations };
}
// Files and the chat summary are separate parts of one delivery. Resolve
// spreadsheet/transcript references against the exact same frozen inputs.
export function citeDeliveryParts(delivery, inputs) {
  const summary = citedDelivery(delivery.body, inputs);
  delivery.body = summary.text;
  for (const file of delivery.files || []) {
    if (!/\.(md|markdown|mdown|txt)$/i.test(file.path) || typeof file.text !== "string") continue;
    const part = citedDelivery(file.text, inputs);
    file.text = part.text;
    for (const ref of part.citations) {
      if (!summary.citations.some(row => row.doc === ref.doc && row.entry === ref.entry))
        summary.citations.push(ref);
    }
  }
  return summary;
}
export function requireTranscriptRevision(doc, revision) {
  if (!doc?.blob?.mime.startsWith("audio/")) throw Error("请选择录音原件");
  if (revision !== (doc.revision || 1))
    throw Object.assign(Error("转录版本已变更，请重新打开"), { httpStatus: 409 });
}

function storeTranscript(doc, entries, source) {
  const body = entries.map((e) => e.stamp + " " + e.quote).join("\n");
  if (!body || body.length > outputLimit) throw Error("转录正文须为 1 至 60000 字");
  doc.original = { kind: "audio", sha: doc.blob.sha, entries, ...(source && { source }) };
  doc.body = body;
  doc.revision = (doc.revision || 1) + 1;
  return doc.id;
}

export function saveTranscript(doc, p) {
  requireTranscriptRevision(doc, p.expectedRevision);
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
  return storeTranscript(doc, entries);
}

function audioStamp(ms) {
  const minutes = Math.floor(ms / 60000);
  return String(minutes).padStart(2, "0") + ":" +
    String(Math.floor(ms / 1000) % 60).padStart(2, "0") + "." + String(ms % 1000).padStart(3, "0");
}

export function saveRecognizedTranscript(doc, revision, sha, segments) {
  requireTranscriptRevision(doc, revision);
  if (doc.blob.sha !== sha) throw Object.assign(Error("录音原件已变更，请重新打开"), { httpStatus: 409 });
  if (!Array.isArray(segments) || !segments.length) throw Error("未识别到语音，请检查录音或手动转录");
  let priorStart = -1;
  const sourceEnd = Math.round(doc.blob.duration * 1000);
  const entries = segments.map(({ start, end, text }) => {
    const startMs = Math.round(start * 1000);
    const endMs = Math.min(Math.round(end * 1000), Number.isFinite(sourceEnd) ? sourceEnd : Infinity);
    const quote = typeof text === "string" && text.replace(/\s+/g, " ").trim();
    if (!Number.isFinite(start) || start < 0 || !Number.isFinite(end) || !quote || startMs <= priorStart ||
        endMs <= startMs || endMs >= 60000000) throw Error("本地识别返回了无效的时间段");
    priorStart = startMs;
    return { seconds: startMs / 1000, endSeconds: endMs / 1000,
      stamp: audioStamp(startMs), endStamp: audioStamp(endMs), quote };
  });
  return storeTranscript(doc, entries, "faster-whisper");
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
  if (/\.(docx|pptx)$/i.test(doc.title)) {
    const content = await readOfficeText(file, doc.title, signal);
    if (content.kind === "pptx") return "PowerPoint 可见页文字，不含演讲备注和图片。\n" +
      content.pages.map((page, i) => "第 " + (i + 1) + " 页\n" + (page || "（无可读文字）")).join("\n");
    return "Word 正文，不含图片。\n" + (content.text.trim() || "（无可读文字）");
  }
  if (doc.blob.mime === "application/pdf") {
    const { stdout } = await exec(pdfTextCommand(), ["-f", "1", "-l", "30", "-layout", "-enc", "UTF-8", file, "-"], options);
    if (!stdout.trim()) return "PDF 没有可提取的文本层，请在资料库补充 OCR 文本或人工转录。";
    return "PDF 文本层 · 前 30 页以内。P 和 L 分别为页码和提取后的行号。\n" + formatPDF(stdout);
  }
  const python = process.platform === "win32" ? "python" : "python3";
  const { stdout } = await exec(python, ["-I", parser, file], options);
  if (!stdout.trim()) return "工作簿没有可读的非空单元格。";
  return "Excel 台账 · 以工作表和单元格地址标注。公式只读取文件中保存的值。\n" + stdout;
}

export async function hydrateEvidenceInputs(data, space, task, signal, onRead) {
  const docs = new Map(space.docs.map((doc) => [doc.id, doc]));
  let remaining = outputLimit;
  for (const input of task.inputs) {
    if (input.original) continue;
    const doc = docs.get(input.id);
    const blob = doc?.blob;
    if (!blob || !/^[a-f0-9]{64}$/.test(blob.sha)) continue;
    const pdf = blob.mime === "application/pdf";
    const sheet = /\.xlsx$/i.test(doc.title);
    if (!pdf && !sheet && !/\.(docx|pptx)$/i.test(doc.title)) continue;
    if (input.sha && input.sha !== blob.sha) throw Error("附件原件已更换，请重新授权");
    if (remaining <= 0) {
      input.body += "\n本轮附件文本额度已用完，请分批核验原件。";
      onRead?.({ ...input, readContent: { text: "", missing: ["本轮文本额度已用完，请分批核验"] } });
      continue;
    }
    let readContent;
    try {
      const text = await attachmentText(doc, join(data, "blobs", blob.sha), signal);
      const clipped = text.slice(0, remaining);
      input.body += "\n" + clipped;
      const headerEnd = clipped.indexOf("\n");
      const originalBody = headerEnd < 0 ? "" : clipped.slice(headerEnd + 1);
      const note = headerEnd < 0 ? clipped : clipped.slice(0, headerEnd);
      readContent = { text: originalBody, truncated: text.length > remaining, missing: note ? [note] : [] };
      if (text.length > remaining) input.body += "\n本轮文本已截取，请补充需要核验的原文片段。";
      remaining -= text.length;
    } catch (error) {
      signal?.throwIfAborted();
      const description = /\.(docx|pptx)$/i.test(doc.title) ? error.message :
        error.code === "ENOENT"
          ? pdf ? "缺少 pdftotext。请将 PDF 原文片段存入资料库。" : "缺少 Python 3。请在资料库提供台账的文本导出。"
          : "附件未能提取文本。请核对原件并提供带页码或行号的摘录。";
      input.body += "\n" + description;
      readContent = { text: "", missing: [description] };
    }
    onRead?.({ ...input, readContent });
  }
}
