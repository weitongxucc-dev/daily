// fileIndex is the original index in doc.files. Only -1 selects the direct body.
export function documentTarget(doc, fileIndex = -1) {
  if (!doc || !Number.isSafeInteger(fileIndex) || fileIndex < -1) return null;
  const file = fileIndex === -1 ? null : doc.files?.[fileIndex];
  if (fileIndex !== -1 && !file) return null;
  return {
    docId: doc.id,
    fileIndex,
    revision: doc.task ? doc.version : doc.revision || 1,
    path: file ? file.path : doc.filePath || doc.title,
    text: file ? file.text : doc.body,
  };
}

export const fileName = path => String(path || "").split(/[\\/]/).at(-1);
const markdownExt = /\.(?:md|markdown|mdown)$/i;
const textExt = /\.(?:txt|csv|tsv|json|log)$/i;
const extraction = {
  docx: ["Word", "提取正文"],
  pptx: ["PowerPoint", "提取幻灯片文字"],
  xlsx: ["Excel", "提取工作表"],
  pdf: ["PDF", "提取文本层"],
};

export function documentPresentation(path, { mime, editable = false, body = false, screenshot = false } = {}) {
  const extension = fileName(path).split(".").pop().toLowerCase();
  if (screenshot) return { type: "截图", mode: "仅预览" };
  if (mime?.startsWith("image/")) return { type: "图片", mode: "原图预览" };
  if (mime?.startsWith("audio/") || mime?.startsWith("video/"))
    return { type: mime.startsWith("audio/") ? "音频" : "视频", mode: "原件播放" };
  if (mime) {
    const details = extraction[mime === "application/pdf" ? "pdf" : extension];
    if (details && (extension !== "pdf" || mime === "application/pdf"))
      return { type: details[0], mode: details[1] };
    if (markdownExt.test(path) || textExt.test(path))
      return { type: markdownExt.test(path) ? "Markdown" : "文本", mode: "原文预览" };
    return { type: "附件", mode: "仅下载" };
  }
  if (/\.html?$/i.test(path)) return { type: "静态 HTML", mode: "安全预览" };
  if (textExt.test(path)) return { type: "文本", mode: "仅预览" };
  if (body || markdownExt.test(path))
    return { type: "Markdown", mode: editable ? "可编辑副本" : "仅预览" };
  return { type: "文本", mode: "仅预览" };
}
