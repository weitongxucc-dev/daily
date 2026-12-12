import { diffRows, markdownPreview } from "./review.js";

const maxLength = 200000;

export function readerEditTarget(doc, selected, actorId) {
  const fileIndex = selected == null || selected === "" ? -1 : Number(selected);
  const file = doc.files?.[fileIndex];
  const text = fileIndex < 0 ? doc.body : file?.text;
  if (doc.deletedAt || doc.blob || !Number.isSafeInteger(fileIndex) || fileIndex < -1 ||
      (fileIndex === -1 && doc.files?.length) ||
      (fileIndex >= 0 && !/\.(?:md|markdown|mdown)$/i.test(file?.path || "")) ||
      typeof text !== "string" || text.length > maxLength) return null;
  return {
    docId: doc.id, fileIndex, revision: doc.task ? doc.version : doc.revision || 1,
    path: file?.path || doc.filePath || doc.title, text,
    inPlace: !doc.task && !doc.libraryFinal && !doc.files?.length && doc.privateOwner === actorId,
  };
}

function splitBlock(blocks, pending) {
  if (!pending) return;
  const [, text, suffix] = /^([\s\S]*?)(\r?\n)?$/.exec(pending);
  blocks.push({ text, suffix: suffix || "" });
}

// Keep original separators and fence contents, even when Chromium normalizes its DOM.
export function draftBlocks(source) {
  const blocks = [];
  let pending = "", fence;
  for (const line of source.match(/[^\n]*\n|[^\n]+$/g) || []) {
    const marker = /^ {0,3}([\x60]{3,}|~{3,})(.*)/.exec(line.replace(/^\uFEFF/, ""));
    if (fence || marker) {
      pending += line;
      if (!fence) fence = marker[1];
      else if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim())
        fence = undefined;
    } else if (/^[ \t]*\r?\n$/.test(line)) {
      splitBlock(blocks, pending);
      blocks.push({ text: "", suffix: line });
      pending = "";
    } else pending += line;
  }
  splitBlock(blocks, pending);
  return blocks;
}

const normalized = text => text.replace(/\r\n?/g, "\n");
export function applySourceInput(previous, next) {
  const old = normalized(previous);
  if (old === next) return previous;
  const endings = [...previous.matchAll(/\r\n|\r|\n/g)].map(match => match[0]);
  let start = 0, oldEnd = old.length, end = next.length;
  while (start < oldEnd && start < end && old[start] === next[start]) start++;
  while (oldEnd > start && end > start && old[oldEnd - 1] === next[end - 1]) { oldEnd--; end--; }
  const before = old.slice(0, start).split("\n").length - 1;
  const removed = old.slice(start, oldEnd).split("\n").length - 1;
  let index = 0;
  const write = segment => segment.replace(/\n/g, () => endings[index++] || endings[0] || "\n");
  const prefix = write(next.slice(0, start));
  const added = next.slice(start, end).replace(/\n/g, () =>
    (index < before + removed ? endings[index++] : endings[before] || endings.at(-1)) || "\n");
  index = before + removed;
  return prefix + added + write(next.slice(end));
}

function serialize(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.data.replace(/\u00a0/g, " ");
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const children = Array.from(node.childNodes, serialize);
  const text = children.join("");
  switch (node.tagName) {
    case "STRONG": case "B": return text ? "**" + text + "**" : "";
    case "BR": return "\n";
    case "CODE": return "\x60" + text + "\x60";
    case "BLOCKQUOTE": return text.replace(/^/gm, "> ");
    case "UL": case "OL": return Array.from(node.children, (item, i) =>
      (node.tagName === "UL" ? "- " : (i + 1) + ". ") + serialize(item)).join("\n");
    case "H2": case "H3": case "H4": case "H5": case "H6":
      return "#".repeat(Number(node.tagName[1]) - 1) + " " + text;
    case "P": case "DIV": case "LI": return text.replace(/\n$/, "");
    default: return text;
  }
}
function blockText(wrapper) {
  const pieces = [];
  for (const node of wrapper.childNodes) {
    const text = serialize(node);
    if (node.nodeType === Node.TEXT_NODE && pieces.length) pieces[pieces.length - 1] += text;
    else pieces.push(text);
  }
  return pieces.join("\n");
}
function localDraft(key) {
  try {
    const draft = JSON.parse(localStorage.getItem(key));
    if (typeof draft?.text === "string" && typeof draft.title === "string" &&
        typeof draft.target?.docId === "string" && Number.isSafeInteger(draft.target.fileIndex) &&
        Number.isSafeInteger(draft.target.revision) && typeof draft.target.path === "string")
      return draft;
  } catch {}
}

export function editDraft({ modal, esc, target, name, space, actorId, save, onSaved }) {
  const original = target;
  const key = "daily-document-draft:" + JSON.stringify([
    actorId, space, target.docId, target.fileIndex, target.fileIndex === -1 ? "" : target.path,
  ]);
  const restored = localDraft(key);
  const title = original.inPlace ? name : name.replace(/\.(md|markdown|mdown)$/i, "").slice(0, 108) + " 私人续稿.md";
  let source = restored?.text ?? target.text, raw = Boolean(restored?.raw), rendered = [];
  let pending = /^[a-zA-Z0-9-]{8,80}$/.test(restored?.requestId || "")
    ? { id: restored.requestId, title: restored.title, text: source } : null;
  if (restored) target = restored.target;
  const tools = [["bold", "加粗"], ["h2", "标题"], ["p", "正文"], ["insertUnorderedList", "列表"],
    ["link", "插入链接"], ["table", "插入表格"], ["undo", "撤销"], ["redo", "重做"]];
  const form = modal("编辑正文", '<label for="copyTitle">文件名</label><input id="copyTitle" name="title" maxlength="120" required value="' +
    esc(restored?.title ?? title) + '"><div id="copyTools" role="group" aria-label="编辑工具">' +
    tools.map(([cmd, label]) => '<button type="button" class="btn" data-format="' + cmd + '">' + label + '</button>').join("") +
    '<button type="button" class="textbtn" id="copyMode">Markdown 源文</button></div>' +
    '<article id="copyEditor" class="markdownPreview" aria-label="编辑正文"></article>' +
    '<textarea hidden id="copySource" aria-label="编辑 Markdown 源文" rows="14"></textarea>' +
    '<small data-draft-scope></small><small role="status" data-draft-status></small>' +
    '<section class="draft-conflict" aria-label="版本冲突" hidden></section><p role="alert" data-form-error></p>',
    async value => {
      const name = value.get("title")?.trim();
      if (!name) throw Error("请输入文件名");
      source = read();
      if (!pending || pending.text !== source || pending.title !== titleField.value)
        pending = { id: crypto.randomUUID(), title: titleField.value, text: source };
      const draft = persist();
      editor.inert = area.inert = titleField.inert = bar.inert = conflict.inert = true;
      const sent = source;
      let id;
      try { id = await save(target, name, sent, pending.id); }
      catch (error) {
        if (!error.draftConflict || !form.isConnected) throw error;
        showConflict(error.draftConflict);
        return;
      } finally { editor.inert = area.inert = titleField.inert = bar.inert = conflict.inert = false; }
      try {
        if (draft && localStorage.getItem(key) === draft) localStorage.removeItem(key);
      } catch {}
      await onSaved(id);
    }, "保存版本");
  form.classList.add("reader-draft-edit");
  const editor = form.querySelector("#copyEditor");
  const area = form.querySelector("#copySource");
  const bar = form.querySelector("#copyTools");
  const toggle = form.querySelector("#copyMode");
  const titleField = form.querySelector("#copyTitle");
  const status = form.querySelector("[data-draft-status]");
  const conflict = form.querySelector(".draft-conflict");
  const submit = form.querySelector("footer .primary");
  function scope() {
    form.querySelector("[data-draft-scope]").textContent = (target.inPlace
      ? "仅你可见。保存版本后可在资料版本里回看。"
      : "保存为私人续稿，原稿及定稿保留。") + "表格、链接和复杂语法可在源文中编辑。";
  }
  function persist() {
    const { text, ...base } = target;
    try {
      const requestId = pending?.title === titleField.value && pending.text === source ? pending.id : undefined;
      const value = JSON.stringify({ target: base, title: titleField.value, text: source, raw, requestId });
      localStorage.setItem(key, value);
      status.textContent = "草稿已保存在本机";
      return value;
    } catch { status.textContent = "无法保存在本机，请先复制正文或显式保存版本。"; }
  }
  function read() {
    if (raw) return applySourceInput(source, area.value);
    return rendered.map(({ text, suffix, editable, bom, node }) => {
      if (!editable) return text + suffix;
      const result = blockText(node);
      if (result === normalized(text).slice(bom.length)) return text + suffix;
      return applySourceInput(text, bom + result) + suffix;
    }).join("");
  }
  function render() {
    rendered = draftBlocks(source).map(block => {
      const bom = block.text.startsWith("\uFEFF") ? "\uFEFF" : "";
      const text = normalized(block.text).slice(bom.length);
      if (!text) return block;
      const node = document.createElement("div");
      node.className = "draft-block";
      const preview = markdownPreview(text, (_, visibleRows) => ({ visibleRows }));
      node.replaceChildren(...preview.childNodes);
      const editable = node.childNodes.length === 1 && !node.querySelector("pre, table") &&
        blockText(node) === text && !/^ {4}|\t|^\[.+?\]:|^\s*:::|^<|^\s*~~~/m.test(text);
      if (!node.childNodes.length) node.textContent = text;
      if (editable) {
        node.contentEditable = "true";
        node.role = "textbox";
        node.setAttribute("aria-label", "编辑段落");
        node.setAttribute("aria-multiline", "true");
      } else node.classList.add("draft-source-block");
      return { ...block, node, bom, editable };
    });
    editor.replaceChildren(...rendered.flatMap(block => block.node ? [block.node] : []));
  }
  function showMode(focus = true) {
    toggle.textContent = raw ? "返回排版" : "Markdown 源文";
    editor.hidden = raw;
    area.hidden = !raw;
    for (const control of bar.querySelectorAll("[data-format]"))
      control.disabled = raw && !["link", "table", "undo", "redo"].includes(control.dataset.format);
    if (raw) area.value = normalized(source);
    else render();
    if (focus) (raw ? area : editor.querySelector('[contenteditable="true"]') || toggle).focus();
  }
  function clearConflict() {
    conflict.hidden = true;
    conflict.replaceChildren();
    submit.disabled = false;
  }
  function comparison(label, text, excerpts, added) {
    const panel = document.createElement("section");
    panel.className = "draft-comparison";
    const title = document.createElement("h4");
    title.textContent = label;
    panel.append(title);
    if (excerpts.length) {
      for (const row of excerpts) {
        const snippet = document.createElement("p");
        snippet.className = row.kind === "context" ? "draft-context" : added ? "draft-added" : "draft-removed";
        snippet.textContent = row.text || "（空行）";
        panel.append(snippet);
      }
    } else {
      const summary = document.createElement("p");
      summary.className = "draft-context";
      summary.textContent = "可展开查看这份正文。";
      panel.append(summary);
    }
    const details = document.createElement("details"), summary = document.createElement("summary");
    summary.textContent = "查看完整正文";
    details.append(summary, markdownPreview(text.replace(/^\uFEFF/, ""), (_, visibleRows) => ({ visibleRows })));
    panel.append(details);
    return panel;
  }
  function showConflict({ latest, patch }) {
    const header = document.createElement("h3");
    header.textContent = "正文版本冲突";
    const note = document.createElement("p");
    const latestLabel = latest.assistantVersion ? "助手新版" : "当前版本";
    note.textContent = latestLabel + "为第 " + latest.revision + " 稿，有变化的段落已标出。";
    const actions = document.createElement("div");
    actions.className = "draft-conflict-actions";
    conflict.replaceChildren(header, note, actions);
    const resolve = (label, useLatest) => {
      const control = document.createElement("button");
      control.type = "button";
      control.className = "btn";
      control.textContent = label;
      control.onclick = () => {
        source = useLatest ? latest.text : read();
        if (useLatest && latest.inPlace && latest.title) titleField.value = latest.title;
        target = latest;
        pending = null;
        clearConflict();
        scope();
        showMode();
        persist();
      };
      return control;
    };
    actions.append(resolve("保留我的草稿", false), resolve("采用新版", true));
    const rows = patch.rows || [];
    const excerpts = kind => rows.filter((row, index) => row.kind === kind ||
      (row.kind === "context" && [rows[index - 1], rows[index + 1]].some(near => near?.kind === kind)));
    const panels = document.createElement("div");
    panels.className = "draft-comparisons";
    panels.append(comparison("我的草稿", source, excerpts("remove"), false),
      comparison(latestLabel, latest.text, excerpts("add"), true));
    const technical = document.createElement("details"), detailLabel = document.createElement("summary");
    detailLabel.textContent = "查看技术差异";
    technical.append(detailLabel);
    diffRows(technical, [{ title: "我的草稿 → " + latestLabel, ...patch }]);
    conflict.append(panels, technical);
    conflict.hidden = false;
    submit.disabled = true;
    queueMicrotask(() => { if (form.isConnected && !conflict.hidden) actions.firstChild.focus(); });
  }
  function changed() {
    source = read();
    persist();
  }
  toggle.onclick = () => {
    source = read();
    raw = !raw;
    showMode();
    if (restored || status.textContent) persist();
  };
  titleField.oninput = changed;
  area.oninput = changed;
  editor.oninput = changed;
  editor.ondrop = event => event.preventDefault();
  editor.onpaste = event => {
    if (!event.target.closest('[contenteditable="true"]')) return;
    event.preventDefault();
    document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
  };
  let focusedBlock;
  editor.addEventListener("focusin", event => {
    focusedBlock = event.target.closest('[contenteditable="true"]');
  });
  bar.onmousedown = event => { if (event.target.dataset.format) event.preventDefault(); };
  bar.onclick = event => {
    const command = event.target.dataset.format;
    if (!command) return;
    if (command === "link" || command === "table") {
      if (!raw) {
        source = read();
        raw = true;
        showMode();
        area.setSelectionRange(area.value.length, area.value.length);
      }
      const selected = area.value.slice(area.selectionStart, area.selectionEnd);
      const label = selected.trim().replace(/[\[\]\\]/g, "\\$&") || "链接文字";
      const insert = command === "link" ? "[" + label + "](https://example.com)"
        : "\n\n| 标题 | 内容 |\n| --- | --- |\n| 项目 | 记录 |\n";
      // Use Chromium editing commands so toolbar and keyboard share undo history.
      area.focus();
      document.execCommand("insertText", false, insert);
      return;
    }
    const destination = raw ? area : focusedBlock?.isConnected ? focusedBlock : editor.querySelector('[contenteditable="true"]');
    if (!destination) return;
    if (document.activeElement !== destination) destination.focus();
    if (command === "p" || command === "h2") document.execCommand("formatBlock", false, command);
    else {
      if (command === "bold") document.execCommand("styleWithCSS", false, false);
      document.execCommand(command);
    }
    changed();
  };
  status.textContent = restored ? "已恢复本机草稿" : "";
  scope();
  showMode();
}
