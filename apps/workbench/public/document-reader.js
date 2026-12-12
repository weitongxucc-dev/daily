import { markdownPreview } from "./review.js";

const markdown = path => /\.(?:md|markdown|mdown)$/i.test(path);
const filename = file => file.path.split(/[\\/]/).at(-1);

export function primaryDocumentFile(doc) {
  const files = doc.files || [];
  return files.find(file => markdown(file.path)) || files.find(file => /\.txt$/i.test(file.path));
}

export function documentTitle(doc) {
  const file = primaryDocumentFile(doc);
  return file ? filename(file) : doc.title;
}

export function openFileReader(doc, { modal, meta, controls, canEdit }) {
  const files = doc.files || [];
  const selected = primaryDocumentFile(doc);
  modal(documentTitle(doc),
    '<div id="documentReaderActions">' +
      '<label for="documentReaderFile">文件</label><select id="documentReaderFile"></select>' +
      (canEdit ? '<button type="button" class="btn" data-act="reader.edit" hidden>编辑副本</button>' : "") +
      '<a class="btn primary" download id="documentReaderDownload">下载文件</a>' +
    '</div>' +
    '<div id="documentPreview" tabindex="0" role="region" aria-label="正文"></div>' +
    '<details class="reader-source"><summary>查看源文</summary><pre class="docbody"></pre></details>' +
    '<details class="reader-controls"><summary>交付说明与操作</summary>' +
      '<div class="docmeta">' + meta + '</div><div id="readerSummary"></div>' + controls +
    '</details>');
  const dialog = document.getElementById("dialog");
  const select = dialog.querySelector("#documentReaderFile");
  const preview = dialog.querySelector("#documentPreview");
  const edit = dialog.querySelector('[data-act="reader.edit"]');
  const download = dialog.querySelector("#documentReaderDownload");
  const source = dialog.querySelector(".reader-source");
  const summary = dialog.querySelector("#readerSummary");
  if (files.length) summary.append(markdownPreview(doc.body));
  else {
    select.hidden = true;
    dialog.querySelector('label[for="documentReaderFile"]').hidden = true;
    dialog.querySelector(".reader-controls summary").textContent = "文档操作";
  }
  for (const [index, file] of files.entries())
    select.add(new Option(file.path, String(index)));
  select.add(new Option("交付说明", ""));
  select.value = selected ? String(files.indexOf(selected)) : "";
  if (edit) edit.dataset.id = doc.id;
  function display() {
    const file = select.value === "" ? null : files[Number(select.value)];
    const text = file ? file.text : doc.body;
    const isMarkdown = !file || markdown(file.path);
    const title = file ? filename(file) : doc.title;
    dialog.querySelector("#dialogTitle").textContent = title;
    preview.dataset.fileIndex = select.value;
    download.href = "/files/" + encodeURIComponent(doc.id) + (file ? "/" + select.value : "");
    download.download = file || markdown(title) ? title : title + ".md";
    download.textContent = isMarkdown ? "下载 Markdown" : "下载文件";
    if (edit) edit.hidden = (!file && files.length > 0) || !isMarkdown;
    summary.hidden = !file;
    source.hidden = !isMarkdown;
    source.open = false;
    source.querySelector("pre").textContent = isMarkdown ? text : "";
    if (isMarkdown) {
      preview.replaceChildren(markdownPreview(text.replace(/^\uFEFF/, ""), (_, visibleRows) => ({ visibleRows })));
    } else {
      // Never load generated HTML, image URLs, scripts or SVG as active content.
      const raw = document.createElement("pre");
      raw.textContent = text;
      preview.replaceChildren(raw);
    }
    if (!text) preview.textContent = "这个文件没有正文。";
    dialog.scrollTop = 0;
  }
  select.addEventListener("change", display);
  display();
}
