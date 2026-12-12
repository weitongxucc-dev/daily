import { markdownPreview } from "./review.js";

// Use the same safe Markdown renderer as the reader. Input and paste never
// interpret remote HTML. Complex blocks remain editable in Markdown mode.
function serialize(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.data.replace(/\u00a0/g," ");
  if (node.hasAttribute("data-source")) return node.dataset.source;
  const children = Array.from(node.childNodes,serialize);
  const text = children.join("");
  switch (node.tagName) {
    case "STRONG": case "B": return text ? "**" + text + "**" : "";
    case "BR": return "\n";
    case "CODE": return "\x60" + text + "\x60";
    case "BLOCKQUOTE": return text.replace(/^/gm,"> ");
    case "UL": case "OL": return children.map((line,i) =>
      (node.tagName === "UL" ? "- " : (i+1) + ". ") + line).join("\n");
    case "H2": case "H3": case "H4": case "H5": case "H6":
      return "#".repeat(Number(node.tagName[1])-1) + " " + text;
    case "P": case "DIV": return text.replace(/\n$/, "");
    default: return text;
  }
}
export function editDraft({modal,esc,text,name,audience,save}) {
  const title = name.replace(/\.(md|markdown)$/i,"").slice(0,106) + " 副本.md";
  let source = text, raw = false, changed = false;
  const tools = [["bold","加粗"],["h2","标题"],["p","正文"],["insertUnorderedList","列表"],["undo","撤销"],["redo","重做"]];
  modal("编辑副本", '<label for="copyTitle">文件名</label><input id="copyTitle" name="title" maxlength="120" required value="' +
    esc(title) + '"><div id="copyTools">' +
    tools.map(([cmd,label]) => '<button type="button" class="btn" data-format="' + cmd + '">' + label + '</button>').join("") +
    '<button type="button" class="textbtn" id="copyMode">Markdown 源文</button></div>' +
    '<article id="copyEditor" class="markdownPreview" aria-label="编辑正文" aria-multiline="true" role="textbox" contenteditable="true"></article>' +
    '<textarea hidden id="copySource" aria-label="编辑 Markdown 源文" rows="14"></textarea>' +
    '<small>' + esc(audience) + '，原稿不变。表格和代码块可切换到源文编辑。</small><p role="alert" data-form-error></p>',
    async form => {
      const title = form.get("title").trim();
      if (!title) throw Error("请输入文件名");
      await save(/\.(md|markdown)$/i.test(title) ? title : title + ".md", read());
    },"保存副本");
  const editor = document.getElementById("copyEditor");
  const area = document.getElementById("copySource");
  const bar = document.getElementById("copyTools");
  const toggle = document.getElementById("copyMode");
  function read() {
    if (raw) return area.value;
    if (!changed) return source;
    return Array.from(editor.childNodes,serialize).join("\n\n");
  }
  function render() {
    const rendered = markdownPreview(source, (_,visibleRows)=>({visibleRows}), (node, original) => {
      node.contentEditable = "false";
      node.dataset.source = original;
    });
    editor.replaceChildren(...rendered.childNodes);
    changed = false;
  }
  toggle.onclick = () => {
    source = read();
    raw = !raw;
    toggle.textContent = raw ? "返回排版" : "Markdown 源文";
    editor.hidden = raw;
    area.hidden = !raw;
    for (const b of bar.querySelectorAll("[data-format]")) b.disabled = raw;
    if (raw) area.value = source;
    else render();
    (raw ? area : editor).focus();
  };
  editor.oninput = () => { changed = true; };
  editor.ondrop = e => e.preventDefault();
  editor.onpaste = e => {
    e.preventDefault();
    document.execCommand("insertText",false,e.clipboardData.getData("text/plain"));
  };
  bar.onmousedown = e => { if (e.target.dataset.format) e.preventDefault(); };
  bar.onclick = e => {
    const command = e.target.dataset.format;
    if (!command || raw) return;
    editor.focus();
    // Chromium's editing commands preserve the native undo stack.
    if (command === "p" || command === "h2") document.execCommand("formatBlock",false,command);
    else if (tools.some(([key])=>key===command)) document.execCommand(command);
  };
  render();
  editor.focus();
}
