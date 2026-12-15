import { documentPresentation, documentTarget, fileName } from "./document-target.js";
import { markdownPreview, sourcePositions, standaloneTitle } from "./review.js";

export const readerHtml = path => /\.html?$/i.test(path);
const markdown = path => /\.(?:md|markdown|mdown)$/i.test(path);
const filename = fileName;
const table = (_, visibleRows) => ({ visibleRows });
const zoomSteps = [80, 90, 100, 110, 125, 150, 175, 200];

export function primaryDocumentFile(doc) {
  const files = doc.files || [];
  return files.find(file => file.path === doc.primaryFile) ||
    files.find(file => markdown(file.path)) || files.find(file => /\.txt$/i.test(file.path)) || files[0];
}

export function documentTitle(doc) {
  const file = primaryDocumentFile(doc);
  if (file) return filename(file.path);
  const heading = doc.task && doc.body?.match(/^#{1,3}\s+([^\n]{1,70})/);
  if (heading) return heading[1].replace(/\*\*/g, "").trim();
  if (doc.task) {
    const title = standaloneTitle(doc.body) || doc.title.match(/《[^《》\r\n]{1,64}》/)?.[0];
    if (title) return title;
  }
  return doc.title;
}

export function readerVersion(doc, final = doc.libraryFinal?.revision) {
  const { revision } = documentTarget(doc);
  return {
    label: doc.task ? "第 " + revision + " 稿" : "v" + revision,
    status: final === revision ? "当前稿已定稿" : final ? "已定稿 v" + final : "当前稿未定稿",
  };
}

// Consumers share the selected-file target. Read live permissions again before using a retained target.
export function openFileReader(doc, {
  show, meta, controls, space, actor, fileIndex, finalRevision, canEdit, canQuote,
  canComment, onComment, onTarget, currentTarget, attachWriting, toast, exportSpace, verifyExportSpace, startExport,
  sourceLabel = "", sourceAction = "", versionsFor, openVersion,
}) {
  const files = doc.files || [];
  const primary = files.length ? files.indexOf(primaryDocumentFile(doc)) : -1;
  const start = fileIndex ?? primary;
  if (!documentTarget(doc, start) || (start === -1 && files.length)) return null;
  const pane = show(documentTitle(doc),
    '<div id="documentReaderActions">' +
      '<p class="reader-object" data-reader-object></p>' +
      sourceAction +
      '<select aria-label="切换文件" id="documentReaderFile"></select>' +
      '<select aria-label="查看同一文件的其他稿次" id="readerVersions" hidden></select>' +
      '<select aria-label="文档目录" id="readerContents" hidden></select>' +
      '<select aria-label="本文档缩放" id="readerZoom"></select>' +
      (canQuote ? '<button type="button" class="btn" data-act="reader.quote">引用到对话</button>' : "") +
      (canEdit ? '<button type="button" class="btn" data-act="reader.edit" hidden>编辑副本</button>' : "") +
      '<a class="btn" download id="documentReaderDownload">下载</a>' +
      (exportSpace ? '<button class="btn" type="button" id="readerPinnedExport" aria-expanded="false" hidden>导出</button>' : '') +
    '</div>' +
    '<div id="documentPreview" tabindex="0" role="region" aria-label="正文"></div>' +
    '<section class="reader-source" id="readerSource" aria-label="源码" hidden>' +
      '<h3>源码</h3><pre class="docbody" tabindex="0"></pre></section>',
    '<span class="docmeta reader-version"></span>' +
    '<button type="button" class="reader-tool" id="readerHtmlSelect" aria-pressed="false" hidden>圈选</button>' +
    '<button type="button" class="reader-tool" id="readerComments" data-document-comment aria-expanded="false">文档批注</button>' +
    '<button type="button" class="reader-tool" data-act="reader.focus" aria-pressed="false">专注</button>' +
    '<details class="reader-controls"><summary>更多</summary><div class="reader-more">' +
      '<div class="reader-more-actions"><button type="button" class="btn" id="readerCopy">复制全文</button>' +
      '<button type="button" class="btn" id="readerSourceToggle" aria-controls="readerSource" aria-pressed="false">源码并排</button></div>' +
      '<div class="docmeta">' + meta + '</div>' +
      (files.length ? '<details class="reader-delivery"><summary>交付说明</summary><div id="readerSummary"></div></details>' : "") +
      controls + '</div></details>');

  const get = selector => pane.querySelector(selector);
  const scroll = get(".reader-scroll");
  const toolbar = get("#documentReaderActions");
  const select = get("#documentReaderFile");
  const versionPicker = get("#readerVersions");
  const objectLabel = get("[data-reader-object]");
  const contents = get("#readerContents");
  const zoom = get("#readerZoom");
  const preview = get("#documentPreview");
  const title = get("#readerTitle");
  const edit = get('[data-act="reader.edit"]');
  const quote = get('[data-act="reader.quote"]');
  const download = get("#documentReaderDownload");
  const exportButton = get("#readerPinnedExport");
  const comments = get("#readerComments");
  const htmlToggle = get("#readerHtmlSelect");
  const copy = get("#readerCopy");
  const more = get(".reader-controls");
  const source = get("#readerSource");
  const sourceText = source.querySelector("pre");
  const sourceToggle = get("#readerSourceToggle");
  get('[data-act="files.focus"]')?.remove();
  get('[data-act="files.review"]')?.remove();
  const names = files.map(file => filename(file.path).toLowerCase());
  for (const [index, file] of files.entries()) {
    const duplicate = names.indexOf(names[index]) !== names.lastIndexOf(names[index]);
    select.add(new Option(duplicate ? file.path : filename(file.path), String(index)));
  }
  select.hidden = !files.length;
  select.value = files.length ? String(start) : "";
  if (files.length) get("#readerSummary").append(markdownPreview(doc.body));
  if (edit) edit.dataset.id = doc.id;

  const storageKey = (type, ...ids) => ["daily.reader", type, space, actor, doc.id, ...ids].join(":");
  const zoomKey = storageKey("zoom");
  const sideBySideKey = storageKey("side-by-side");
  let sideBySide = sessionStorage.getItem(sideBySideKey) === "true";
  for (const step of zoomSteps) zoom.add(new Option(step + "%", String(step)));
  const savedZoom = Number(localStorage.getItem(zoomKey));
  zoom.value = zoomSteps.includes(savedZoom) ? String(savedZoom) : "100";
  const applyZoom = () => pane.style.setProperty("--reader-zoom", Number(zoom.value) / 100);
  applyZoom();

  const sourceLines = new WeakMap();
  let target, positionKey, blocks, headings, writing, lineStarts, fileSession, htmlView, exportPanel;
  let syncedLine, trackedScrollTop, readingBlock, toolbarHeight;
  const readingTop = () => toolbar.getBoundingClientRect().bottom + 12;
  function measureToolbar() {
    const height = toolbar.offsetHeight;
    if (height === toolbarHeight || !height) return;
    toolbarHeight = height;
    scroll.style.setProperty("--reader-toolbar-height", height + "px");
    if (readingBlock?.isConnected) synchronizeSource(readingBlock, true);
  }
  const align = (block, delta = 0) => {
    scroll.scrollTop += block.getBoundingClientRect().top - readingTop() + delta;
  };
  function firstVisible(elements, top) {
    return elements.find(block => block.getBoundingClientRect().bottom > top) || elements.at(-1);
  }
  function synchronizeSource(block, force = false) {
    if (!block || source.hidden || !sourceText.firstChild) return;
    const top = readingTop();
    const visible = block.matches("ul,ol") ? firstVisible(Array.from(block.children), top) || block : block;
    const line = sourceLines.get(visible);
    if (line === undefined || (!force && line === syncedLine)) return;
    const range = document.createRange();
    const text = sourceText.firstChild;
    range.setStart(text, lineStarts[line]);
    range.setEnd(text, lineStarts[line + 1] ?? text.length);
    const row = range.getClientRects()[0];
    if (!row) return;
    const padding = parseFloat(getComputedStyle(sourceText).paddingTop);
    // Scroll only the source viewport. Moving an ancestor would disturb the rendered position.
    sourceText.scrollTop += row.top - sourceText.getBoundingClientRect().top - sourceText.clientTop - padding;
    syncedLine = line;
  }
  function savePosition(preferred, force = false) {
    if (preview.hidden || scroll.hidden || !blocks?.length) return;
    const top = readingTop();
    const block = preferred || firstVisible(blocks, top);
    const offset = Math.round(top - block.getBoundingClientRect().top);
    localStorage.setItem(positionKey, JSON.stringify([blocks.indexOf(block), offset]));
    trackedScrollTop = scroll.scrollTop;
    readingBlock = block;
    synchronizeSource(block, force);
  }
  function rememberPosition() {
    savePosition(scroll.scrollTop === trackedScrollTop ? readingBlock : undefined);
  }
  function restorePosition() {
    scroll.scrollTop = 0;
    const value = localStorage.getItem(positionKey);
    let block;
    try {
      const [index, offset] = value ? JSON.parse(value) : [];
      if (Number.isInteger(index) && blocks[index] && Number.isFinite(offset)) {
        block = blocks[index];
        align(block, offset);
      }
    } catch { /* Ignore a position stored by an older reader. */ }
    savePosition(block, true);
  }
  scroll.addEventListener("scroll", () => {
    if (scroll.scrollTop !== trackedScrollTop) savePosition();
  }, { passive: true });
  zoom.addEventListener("change", () => {
    rememberPosition();
    localStorage.setItem(zoomKey, zoom.value);
    applyZoom();
    if (htmlView) htmlView.refresh();
    else restorePosition();
  });
  contents.addEventListener("change", () => {
    if (contents.value === "") return;
    const heading = headings[Number(contents.value)];
    if (!heading) return;
    align(heading);
    heading.focus({ preventScroll: true });
    savePosition(heading, true);
  });
  function showSource(visible) {
    source.hidden = !visible;
    sourceToggle.setAttribute("aria-pressed", String(visible));
  }
  sourceToggle.onclick = () => {
    rememberPosition();
    sideBySide = source.hidden;
    sessionStorage.setItem(sideBySideKey, String(sideBySide));
    showSource(sideBySide);
    more.open = false;
    restorePosition();
    preview.focus({ preventScroll: true });
  };
  copy.onclick = async () => {
    const selected = currentTarget(target);
    if (!selected) return toast("稿次或权限已变化，请重新打开");
    try {
      await navigator.clipboard.writeText(selected.text);
      more.open = false;
      preview.focus({ preventScroll: true });
      toast("已复制当前文件");
    } catch { toast("无法写入剪贴板"); }
  };
  download.addEventListener("click", event => {
    if (currentTarget(target)) return;
    event.preventDefault();
    toast("稿次或权限已变化，请重新打开");
  });
  comments.onclick = () => {
    const selected = currentTarget(target);
    if (selected && canComment?.(selected, writing)) onComment?.(selected);
  };
  comments.onpointerdown = event => event.preventDefault();
  const lifetime = readerLifetime(pane);
  const toolbarResize = new ResizeObserver(measureToolbar);
  toolbarResize.observe(toolbar);
  lifetime.addEventListener("abort", () => toolbarResize.disconnect(), { once: true });
  if (exportButton) exportButton.onclick = async () => {
    if (exportPanel?.panel.isConnected) return exportPanel.close();
    const active = target;
    try {
      const { mountPinnedExport } = await import("./pinned-export.js");
      if (lifetime.aborted || !currentTarget(active)) return;
      if (exportPanel?.panel.isConnected) return;
      exportPanel = mountPinnedExport({ button: exportButton, anchor: preview, opened: active,
        space: exportSpace, verifySpace: verifyExportSpace, stillOpen: () => !lifetime.aborted && !!currentTarget(active), onStatus: toast });
    } catch {
      if (!lifetime.aborted) toast("导出工具暂不可用。");
    }
  };
  lifetime.addEventListener("abort", () => exportPanel?.close(), { once: true });
  lifetime.addEventListener("abort", () => fileSession?.abort(), { once: true });
  document.addEventListener("pointerdown", event => {
    if (more.open && !more.contains(event.target)) more.open = false;
  }, { signal: lifetime });
  pane.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !more.open) return;
    event.stopPropagation();
    more.open = false;
    more.querySelector("summary").focus();
  }, { signal: lifetime });

  function updateMetadata(current, final = finalRevision) {
    const { label, status } = readerVersion(current, final);
    const version = get(".reader-version");
    version.textContent = label + (final ? " · " + status : "");
    version.title = status;
    const variants = versionsFor?.(target) || [];
    const signature = JSON.stringify(variants);
    if (versionPicker.dataset.variants !== signature) {
      versionPicker.replaceChildren(...variants.map(row => new Option(row.label, row.docId)));
      versionPicker.dataset.variants = signature;
    }
    versionPicker.hidden = variants.length < 2;
    if (!versionPicker.hidden) versionPicker.value = target.docId;
  }
  const describe = (type, mode) => {
    objectLabel.textContent = [type, mode, sourceLabel].filter(Boolean).join(" · ");
  };
  async function previewHtml(selected, name, session) {
    const valid = () => !session.signal.aborted && currentTarget(selected);
    if (!valid()) {
      if (!session.signal.aborted) preview.textContent = "原件当前不可访问。";
      return;
    }
    let safeBody = () => "";
    const fallback = () => {
      if (!valid()) return;
      writing?.reset();
      writing = htmlView = undefined;
      htmlToggle.hidden = true;
      comments.disabled = true;
      const text = safeBody();
      comments.title = "安全预览不可用";
      describe("静态 HTML", text ? "提取正文" : "仅下载");
      const note = document.createElement("p");
      note.className = "reader-html-status";
      note.textContent = text ? "原版暂不可用，已显示只读正文。" : "原版暂不可用，可下载文件。";
      const plain = document.createElement("pre");
      plain.textContent = text;
      preview.replaceChildren(note, plain);
    };
    try {
      const { mountHtmlSelection, htmlBodyText } = await import("./html-reader-selection.js");
      safeBody = () => htmlBodyText(selected.text);
      const { htmlPreviewSource } = await import("./html-preview.js");
      if (!valid()) return;
      const markup = htmlPreviewSource(doc, selected.fileIndex);
      if (typeof markup !== "string" || !markup.trim()) return fallback();
      const mount = new AbortController();
      session.signal.addEventListener("abort", () => mount.abort(), { once: true });
      htmlView = mountHtmlSelection({
        preview, toggle: htmlToggle, source: markup, title: name, signal: mount.signal, currentTarget: valid,
        canSelect: () => canEdit && Boolean(writing?.chooseHtml),
        onChoose: range => writing?.chooseHtml(range),
        onFailure: () => { mount.abort(); fallback(); },
      });
      if (selected.text.length <= 200000)
        writing = attachWriting?.(pane, selected.fileIndex === -1 ? null : selected.fileIndex, 0, selected, false, htmlView);
      comments.disabled = !canComment?.(selected, writing);
      comments.title = comments.disabled ? "此文件暂不支持评论" : "";
    } catch {
      fallback();
    }
  }
  function display(index) {
    exportPanel?.close();
    writing?.reset();
    fileSession?.abort();
    fileSession = new AbortController();
    htmlView = undefined;
    htmlToggle.hidden = true;
    target = documentTarget(doc, index);
    if (!target) return;
    positionKey = storageKey("position", target.revision, target.fileIndex);
    const name = index === -1 ? documentTitle(doc) : filename(target.path);
    const isHtml = readerHtml(target.path);
    const isMarkdown = !isHtml && (index === -1 || markdown(target.path));
    const supportedText = isMarkdown || /\.txt$/i.test(target.path);
    const format = documentPresentation(target.path, { body: isMarkdown, editable: canEdit });
    describe(format.type, !target.text ? "仅下载" : format.mode);
    const bom = target.text?.charCodeAt(0) === 0xFEFF ? 1 : 0;
    const downloadableName = isHtml ? filename(target.path) : index !== -1 || markdown(name) ? name : name + ".md";
    const href = "/files/" + encodeURIComponent(target.docId) + (index === -1 ? "" : "/" + index);
    title.textContent = name;
    title.title = target.path;
    preview.dataset.fileIndex = index === -1 ? "" : String(index);
    preview.dataset.revision = String(target.revision);
    preview.toggleAttribute("data-html", isHtml);
    download.href = href + "?" + new URLSearchParams({ space, revision: String(target.revision) });
    download.download = downloadableName;
    download.setAttribute("aria-label", isMarkdown ? "下载 Markdown" : "下载文件");
    if (edit) edit.hidden = !isMarkdown;
    if (quote) quote.hidden = index !== -1;
    if (exportButton) exportButton.hidden = !supportedText || !target.text;
    // These legacy actions operate on doc.body. Keep them available for direct documents.
    for (const action of more.querySelectorAll('[data-act="files.assign"],[data-act="files.distribute"],[data-act="files.export-docx"]'))
      action.hidden = index !== -1;
    sourceToggle.hidden = !isMarkdown;
    showSource(isMarkdown && sideBySide);
    sourceText.textContent = isMarkdown ? target.text : "";
    lineStarts = isMarkdown ? [0, ...Array.from(target.text.matchAll(/\n/g), match => match.index + 1)] : [];
    if (!target.text) preview.textContent = "这个文件没有正文。";
    else if (isHtml) preview.textContent = "正在准备原版预览…";
    else if (isMarkdown) {
      const article = markdownPreview(target.text.replace(/^\uFEFF/, ""), table, undefined, true,
        (element, line) => sourceLines.set(element, line));
      preview.replaceChildren(article);
    } else {
      // Other non-text formats remain inert.
      const raw = document.createElement("pre");
      raw.textContent = target.text;
      if (supportedText) sourcePositions.set(raw.firstChild, 0);
      preview.replaceChildren(raw);
    }
    blocks = [...(preview.querySelector(".markdownPreview") || preview).children];
    headings = [...preview.querySelectorAll("h2,h3,h4,h5,h6,[role=heading]")];
    contents.replaceChildren(new Option("目录", ""));
    for (const [order, heading] of headings.entries()) {
      heading.tabIndex = -1;
      contents.add(new Option(heading.textContent, String(order)));
    }
    contents.hidden = !headings.length;
    updateMetadata(doc);
    onTarget?.(target);
    writing = undefined;
    if (supportedText && typeof target.text === "string" && target.text.length <= 200000)
      writing = attachWriting?.(pane, index === -1 ? null : index, isMarkdown ? bom : 0, target, isMarkdown);
    comments.disabled = !canComment?.(target, writing);
    comments.title = comments.disabled ? "此文件暂不支持评论" : "";
    // Writing can add actions and wrap the toolbar. Restore against its final height.
    measureToolbar();
    restorePosition();
    if (isHtml && target.text) void previewHtml(target, filename(target.path), fileSession);
  }
  select.addEventListener("change", () => {
    const next = select.value === "" ? NaN : Number(select.value);
    if (!documentTarget(doc, next)) {
      select.value = String(target.fileIndex);
      return;
    }
    rememberPosition();
    display(next);
  });
  versionPicker.addEventListener("change", () => {
    const next = versionPicker.value;
    versionPicker.value = target.docId;
    if (!next || next === target.docId || !currentTarget(target)) return;
    const variant = versionsFor?.(target).find(row => row.docId === next);
    if (variant) { rememberPosition(); openVersion?.(variant); }
    else toast("该稿次已不可查看。");
  });
  display(start);
  if (startExport && exportButton && !exportButton.hidden) exportButton.click();
  return { updateMetadata };
}

// The dock is reused across documents. Replace its one dock-level listener on each mount.
function readerLifetime(pane) {
  pane.readerLifetime?.abort();
  const lifetime = new AbortController();
  pane.readerLifetime = lifetime;
  return lifetime.signal;
}
