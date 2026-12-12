import { markdownPreview, standaloneTitle } from "./review.js";

const markdown = path => /\.(?:md|markdown|mdown)$/i.test(path);
const filename = file => file.path.split(/[\\/]/).at(-1);

export function primaryDocumentFile(doc) {
  const files = doc.files || [];
  return files.find(file => markdown(file.path)) || files.find(file => /\.txt$/i.test(file.path));
}

export function documentTitle(doc) {
  const file = primaryDocumentFile(doc);
  if (file) return filename(file);
  const heading = doc.task && !doc.files?.length && doc.body?.match(/^#{1,3}\s+([^\n]{1,70})/);
  if (heading) return heading[1].replace(/\*\*/g,"").trim();
  if (doc.task && !doc.files?.length) {
    const title = standaloneTitle(doc.body) || doc.title.match(/《[^《》\r\n]{1,64}》/)?.[0];
    if (title) return title;
  }
  return doc.title;
}

export function openFileReader(doc, { show, meta, controls, canEdit, canQuote, attachWriting }) {
  const files = doc.files || [];
  const selected = primaryDocumentFile(doc);
  const dialog = show(documentTitle(doc),
    '<div id="documentReaderActions">' +
      '<span id="readerCount"></span><select aria-label="切换文件" id="documentReaderFile"></select>' +
      (canQuote && !files.length ? '<button type="button" class="btn" data-act="reader.quote">引用到对话</button>' : "") +
      (canEdit ? '<button type="button" class="btn" data-act="reader.edit" hidden>编辑副本</button>' : "") +
      '<a class="btn" download id="documentReaderDownload">下载文件</a>' +
    '</div>' +
    '<div id="documentPreview" tabindex="0" role="region" aria-label="正文"></div>' +
    '<details class="reader-source"><summary>查看源文</summary><pre class="docbody"></pre></details>' +
    '<details class="reader-controls"><summary>交付说明与操作</summary>' +
      '<div class="docmeta">' + meta + '</div><div id="readerSummary"></div>' + controls +
    '</details>');
  const select = dialog.querySelector("#documentReaderFile");
  const preview = dialog.querySelector("#documentPreview");
  const edit = dialog.querySelector('[data-act="reader.edit"]');
  const download = dialog.querySelector("#documentReaderDownload");
  const source = dialog.querySelector(".reader-source");
  const summary = dialog.querySelector("#readerSummary");
  if (!files.length && doc.version) {
    const version = dialog.querySelector(".docmeta");
    version.textContent = "第 " + doc.version + " 稿";
    dialog.querySelector("#documentReaderActions").prepend(version);
  }
  if (files.length) summary.append(markdownPreview(doc.body));
  else {
    select.hidden = true;
    dialog.querySelector(".reader-controls summary").textContent = "文档操作";
  }
  for (const [index, file] of files.entries())
    select.add(new Option(file.path, String(index)));
  select.add(new Option("交付说明", ""));
  select.value = selected ? String(files.indexOf(selected)) : "";
  if (edit) edit.dataset.id = doc.id;
  let writing;
  function display() {
    writing?.reset();
    const file = select.value === "" ? null : files[Number(select.value)];
    const text = file ? file.text : doc.body;
    const isMarkdown = !file || markdown(file.path);
    const title = file ? filename(file) : documentTitle(doc);
    dialog.querySelector("#readerTitle").textContent = title;
    const count = dialog.querySelector("#readerCount");
    count.hidden = files.length > 0;
    count.textContent = text.replace(/\s/g,"").length.toLocaleString("zh-CN") + " 字符";
    preview.dataset.fileIndex = select.value;
    download.href = "/files/" + encodeURIComponent(doc.id) + (file ? "/" + select.value : "");
    download.download = file || markdown(title) ? title : title + ".md";
    download.textContent = "下载";
    download.setAttribute("aria-label", isMarkdown ? "下载 Markdown" : "下载文件");
    if (edit) edit.hidden = (!file && files.length > 0) || !isMarkdown;
    summary.hidden = !file;
    source.hidden = !isMarkdown;
    source.open = false;
    source.querySelector("pre").textContent = isMarkdown ? text : "";
    if (isMarkdown) {
      preview.replaceChildren(markdownPreview(text.replace(/^\uFEFF/, ""), (_, visibleRows) => ({ visibleRows }), undefined, true));
    } else {
      // Never load generated HTML, image URLs, scripts or SVG as active content.
      const raw = document.createElement("pre");
      raw.textContent = text;
      preview.replaceChildren(raw);
    }
    if (!text) preview.textContent = "这个文件没有正文。";
    dialog.querySelector(".reader-scroll").scrollTop = 0;
    if (canEdit && isMarkdown && !edit.hidden && text && text.length <= 200000)
      writing = attachWriting?.(dialog, file ? Number(select.value) : null, text.charCodeAt(0) === 0xFEFF ? 1 : 0);
  }
  select.addEventListener("change", display);
  display();
}
