import { userError } from "./user-error.js";
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function control(label, onclick, cls = "btn") {
  const button = el("button", label, cls);
  button.type = "button";
  button.onclick = onclick;
  return button;
}
function labelled(text, input) {
  const label = el("label", text);
  label.append(input);
  return label;
}
async function fetchData(url) {
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || "读取失败");
  return data;
}
const labels = { changes: "变更", files: "文件", artifacts: "产物" };
const statuses = {
  A: "新增",
  D: "删除",
  M: "修改",
  "??": "未跟踪",
  U: "冲突",
  T: "类型变化",
};
function fileLabel(f) {
  const code = f.status?.trim();
  return (statuses[code] || code || "") + (code ? " · " : "") + f.path;
}
function options(items, selected, onChange) {
  const s = el("select");
  for (const [value, label] of items) {
    const o = el("option", label);
    o.value = value;
    o.selected = value === selected;
    s.append(o);
  }
  s.onchange = () => onChange(s.value);
  return s;
}

// Construct only known elements; raw HTML, links and image URLs remain text.
// Style a standalone Chinese work title without adding Markdown to the source.
export function standaloneTitle(value) {
  return /^(?:\*\*)?(《[^《》\r\n]{1,64}》)(?:\*\*)?[ \t]*(?:\r?\n|$)/.exec(value)?.[1];
}

// Retain source positions only for the reader. Match by position, not by text:
// two identical paragraphs must remain independently selectable.
export const sourcePositions = new WeakMap();
export function markdownPreview(value, tableView, preserveBlock, trackSource = false, mapLine) {
  const article = el("article", undefined, "markdownPreview");
  const appendBlock = (block, line) => {
    mapLine?.(block, line);
    article.append(block);
  };
  const appendInline = (node, text, offset) => {
    const tokens = text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g);
    for (const token of tokens) {
      if (token.startsWith("`") && token.endsWith("`") && token.length > 2)
        node.append(el("code", token.slice(1, -1)));
      else if (
        token.startsWith("**") &&
        token.endsWith("**") &&
        token.length > 4
      )
        node.append(el("strong", token.slice(2, -2)));
      else node.append(document.createTextNode(token));
      if (offset !== undefined) {
        const leaf = node.lastChild;
        if (leaf.nodeType === Node.TEXT_NODE) sourcePositions.set(leaf,offset);
        else if (leaf.tagName === "STRONG") sourcePositions.set(leaf.firstChild,offset+2);
        offset += token.length;
      }
    }
  };
  let code = null,
    block = null,
    listKind = "",
    paragraph = [];
  let paragraphStart;
  function finishParagraph() {
    if (!paragraph.length) return;
    const p = el("p");
    if (!article.childElementCount && paragraph.length === 1 && standaloneTitle(paragraph[0])) {
      p.className = "work-title";
      p.setAttribute("role","heading");
      p.setAttribute("aria-level","2");
    }
    if (trackSource) {
      paragraph.forEach((row,i)=>{
        if (i) p.append(document.createTextNode("\n"));
        appendInline(p,row,offsets[paragraphStart+i]);
      });
    } else appendInline(p, paragraph.join("\n"));
    appendBlock(p, paragraphStart);
    paragraph = [];
  }
  const lines = value.split(/\r?\n/);
  const offsets = trackSource ? [0,...Array.from(value.matchAll(/\n/g),m=>m.index+1)] : [];
  const tableCells = (text) => text.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
  const rowPattern = /\|/;
  let tableIndex = 0, fenceStart = 0;
  for (let line = 0; line < lines.length; line++) {
    const text = lines[line];
    if (/^\s*```/.test(text)) {
      finishParagraph();
      block = null;
      listKind = "";
      if (code) {
        preserveBlock?.(code.parentElement, lines.slice(fenceStart, line + 1).join("\n"));
        code = null;
      } else {
        fenceStart = line;
        code = el("code");
        const pre = el("pre");
        pre.append(code);
        appendBlock(pre, line);
      }
      continue;
    }
    if (code) {
      code.append(document.createTextNode(text + "\n"));
      continue;
    }
    const separator = lines[line + 1];
    if (tableView && rowPattern.test(text) && separator && rowPattern.test(separator)) {
      const header = tableCells(text), markers = tableCells(separator);
      if (header.length > 1 && markers.length === header.length &&
          markers.every((cell) => /^:?-{3,}:?$/.test(cell))) {
        finishParagraph();
        block = null;
        listKind = "";
        const tableStart = line;
        const table = el("table");
        const tableHead = table.createTHead().insertRow();
        for (const value of header) {
          const cell = el("th");
          cell.scope = "col";
          appendInline(cell, value);
          tableHead.append(cell);
        }
        const rows = [];
        line++;
        while (lines[line + 1] && rowPattern.test(lines[line + 1]) &&
          tableCells(lines[line + 1]).length === header.length) {
          rows.push(tableCells(lines[++line]));
        }
        const view = tableView(tableIndex++, rows.length);
        const body = table.createTBody();
        for (const cells of rows.slice(0, view.visibleRows)) {
          const row = body.insertRow();
          for (const cell of cells) appendInline(row.insertCell(), cell);
        }
        const wrap = el("div", undefined, "bubble-table");
        preserveBlock?.(wrap, lines.slice(tableStart, line + 1).join("\n"));
        wrap.append(table);
        appendBlock(wrap, tableStart);
        if (view.controls) article.insertAdjacentHTML("beforeend", view.controls);
        continue;
      }
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(text),
      item = /^\s*(?:([-+*])|\d+\.)\s+(.+)$/.exec(text);
    if (item) {
      finishParagraph();
      const kind = item[1] ? "ul" : "ol";
      if (listKind !== kind) {
        block = el(kind);
        appendBlock(block, line);
        listKind = kind;
      }
      const li = el("li");
      appendInline(li, item[2]);
      mapLine?.(li, line);
      block.append(li);
      continue;
    }
    block = null;
    listKind = "";
    if (heading) {
      finishParagraph();
      const h = el("h" + Math.min(6, heading[1].length + 1));
      appendInline(h, heading[2]);
      appendBlock(h, line);
    } else if (/^>\s?/.test(text)) {
      finishParagraph();
      const quote = el("blockquote");
      appendInline(quote, text.replace(/^>\s?/, ""));
      appendBlock(quote, line);
    } else if (!text.trim()) finishParagraph();
    else {
      if (!paragraph.length) paragraphStart = line;
      paragraph.push(text);
    }
  }
  finishParagraph();
  if (code) preserveBlock?.(code.parentElement, lines.slice(fenceStart).join("\n"));
  return article;
}

export function diffRows(root, sections) {
  for (const section of sections) {
    const head = el("h3", section.title);
    if (section.rows?.length)
      head.append(el("small", " +" + section.added + " / −" + section.removed));
    root.append(head);
    if (section.notice) root.append(el("p", section.notice, "reviewHint"));
    if (!section.rows?.length) continue;
    const table = el("table", undefined, "patchTable");
    table.setAttribute("aria-label", section.title + "逐行对照");
    const columns = el("thead");
    const titles = el("tr");
    for (const name of ["原行", "新行", "内容"]) titles.append(el("th", name));
    columns.append(titles);
    table.append(columns);
    const body = el("tbody");
    for (const row of section.rows) {
      const tr = el("tr", undefined, "patch-" + row.kind);
      if (row.kind === "hunk" || row.kind === "marker") {
        const cell = el("td", row.text);
        cell.colSpan = 3;
        tr.append(cell);
      } else {
        const prefix =
          row.kind === "add" ? "+ " : row.kind === "remove" ? "− " : "  ";
        tr.append(
          el("td", row.oldNo ?? ""),
          el("td", row.newNo ?? ""),
          el("td", prefix + row.text),
        );
      }
      body.append(tr);
    }
    table.append(body);
    const scroll = el("div", undefined, "patchScroll");
    scroll.tabIndex = 0;
    scroll.append(table);
    root.append(scroll);
    if (section.truncated)
      root.append(el("p", "已显示前 4,000 行。", "reviewHint"));
  }
}

export function createReview({ modal, toast, openDoc, getSpace }) {
  let current;
  function versionTitle(doc) {
    return "第 " + doc.version + " 稿";
  }
  function reviewURL(sid, tid, mode, doc, base, q, file) {
    const params = new URLSearchParams({ space: sid, task: tid, mode, q });
    if (doc) params.set("doc", doc);
    if (base !== undefined) params.set("base", base);
    if (file !== undefined) params.set("file", file);
    return "/api/review?" + params;
  }
  function openDiff(sid, t, docId, initialFile) {
    const space = getSpace(),
      docs = t.versions
        .map((id) => space.docs.find((d) => d.id === id))
        .filter(Boolean);
    let target = docId || "",
      base = target
        ? docs[docs.findIndex((d) => d.id === target) - 1]?.id || ""
        : undefined;
    let query = "",
      selected = initialFile,
      seq = 0,
      detailSeq = 0;
    modal(
      target ? "交付版本对照" : "工作树变更",
      '<div class="diffReview"></div>',
    );
    const root = document.querySelector("#dialog .diffReview");
    const controls = el("div", undefined, "reviewControls"),
      list = el("div", undefined, "reviewFileList"),
      detail = el("div", undefined, "patchDetail");
    root.append(controls, list, detail);
    function fields() {
      controls.replaceChildren();
      if (target) {
        const older = docs.slice(
          0,
          docs.findIndex((d) => d.id === target),
        );
        controls.append(
          labelled(
            "基准版本",
            options(
              [["", "空白版本"], ...older.map((d) => [d.id, versionTitle(d)])],
              base,
              (v) => {
                base = v;
                selected = undefined;
                update();
              },
            ),
          ),
          labelled(
            "当前版本",
            options(
              docs.map((d) => [d.id, versionTitle(d)]),
              target,
              (v) => {
                target = v;
                base =
                  docs[docs.findIndex((d) => d.id === target) - 1]?.id || "";
                selected = undefined;
                fields();
                update();
              },
            ),
          ),
        );
      }
      const search = el("input");
      search.type = "search";
      search.value = query;
      search.placeholder = "按文件名或路径筛选";
      search.oninput = () => {
        query = search.value;
        update();
      };
      controls.append(labelled("筛选变更文件", search));
    }
    const url = (file) =>
      reviewURL(
        sid,
        t.id,
        target ? "delivery" : "workspace",
        target,
        base,
        query,
        file,
      );
    async function display(file) {
      const version = ++detailSeq;
      selected = file.key;
      for (const b of list.querySelectorAll("button"))
        b.setAttribute("aria-pressed", String(b.dataset.key === file.key));
      detail.replaceChildren(el("p", "正在读取差异…", "reviewHint"));
      try {
        const result = await fetchData(url(file.key));
        if (version !== detailSeq || !root.isConnected) return;
        detail.replaceChildren(el("h2", file.path));
        diffRows(detail, result.sections);
      } catch (e) {
        if (version === detailSeq) detail.replaceChildren(el("p", userError(e)));
      }
    }
    async function update() {
      const request = ++seq;
      detailSeq++;
      try {
        const result = await fetchData(url());
        if (request !== seq || !root.isConnected) return;
        list.replaceChildren();
        detail.replaceChildren();
        if (!result.files.length) {
          list.append(
            el("p", query ? "没有匹配文件" : "没有文件变更", "reviewHint"),
          );
          return;
        }
        if (result.total > result.files.length)
          list.append(
            el(
              "small",
              "已显示前 " + result.files.length + " 项，可按路径筛选",
            ),
          );
        for (const f of result.files) {
          const b = control(fileLabel(f), () => display(f), "reviewFile");
          b.dataset.key = f.key;
          list.append(b);
        }
        await display(
          result.files.find((f) => f.key === selected) || result.files[0],
        );
      } catch (e) {
        if (request === seq) {
          list.replaceChildren(el("p", userError(e)));
          detail.replaceChildren();
        }
      }
    }
    fields();
    update();
  }

  function newDock(space, t) {
    const node = el("section", undefined, "reviewDock"),
      tabs = el("div", undefined, "reviewTabs"),
      panel = el("div");
    node.append(tabs, panel);
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "会话工作台");
    let active = "changes",
      seq = 0,
      query = "",
      directory = "",
      mode = "delivery",
      last;
    const page = { node, space, task: t };
    function switchTo(value) {
      active = value;
      query = "";
      last = null;
      for (const b of tabs.children) {
        const on = b.dataset.view === active;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      }
      panel.setAttribute("aria-labelledby", "dockTab-" + active);
      refresh(true);
    }
    for (const [key, label] of Object.entries(labels)) {
      const b = control(label, () => switchTo(key), "dockTab");
      b.dataset.view = key;
      b.id = "dockTab-" + key;
      b.setAttribute("role", "tab");
      tabs.append(b);
    }
    tabs.onkeydown = (e) => {
      const items = [...tabs.children],
        i = items.indexOf(document.activeElement);
      if (i < 0) return;
      const moves = {
        ArrowLeft: (i + items.length - 1) % items.length,
        ArrowRight: (i + 1) % items.length,
        Home: 0,
        End: items.length - 1,
      };
      if (e.key in moves) {
        e.preventDefault();
        items[moves[e.key]].focus();
      }
    };
    panel.setAttribute("role", "tabpanel");
    panel.className = "reviewPanel";
    async function refresh(force = false) {
      const version = page.task.versions.at(-1) || "";
      const stamp =
        active + ":" + mode + ":" + version + ":" + page.task.status;
      if (!force && last === stamp) return;
      last = stamp;
      const request = ++seq;
      panel.replaceChildren();
      const task = page.task,
        sid = page.space.id;
      if (active === "artifacts") {
        const docs = task.versions
          .map((id) => page.space.docs.find((d) => d.id === id))
          .filter(Boolean)
          .reverse();
        if (!docs.length) panel.append(el("small", "还没有交付物。"));
        for (const doc of docs) {
          panel.append(
            control(
              versionTitle(doc) + " · " + doc.title,
              () => openDoc(doc.id),
              "reviewFile",
            ),
          );
          panel.append(
            el(
              "small",
              (doc.files || []).length +
                " 个附带文件 · " +
                new Date(doc.created).toLocaleDateString(),
            ),
          );
        }
        return;
      }
      if (active === "changes") {
        const opts = [["workspace", "工作树 · 暂存 / 未暂存"]];
        if (version) opts.unshift(["delivery", "最近交付与上一稿"]);
        panel.append(
          labelled(
            "对照范围",
            options(opts, version ? mode : "workspace", (v) => {
              mode = v;
              query = "";
              refresh(true);
            }),
          ),
        );
      }
      const search = el("input");
      search.type = "search";
      search.value = query;
      search.placeholder = "按路径筛选";
      search.setAttribute("aria-label", "按路径筛选" + labels[active]);
      const line = el("div", undefined, "dockFilter"),
        results = el("div", undefined, "dockResults");
      if (active === "files" && directory) {
        const back = control(
          "上一级",
          () => {
            directory = directory.split("/").slice(0, -1).join("/");
            query = "";
            refresh(true);
          },
          "textbtn",
        );
        panel.append(back, el("small", directory + "/"));
      }
      line.append(
        search,
        control("刷新", () => list(), "textbtn"),
      );
      panel.append(line, results);
      let count = 0;
      async function list() {
        const q = ++count;
        results.setAttribute("aria-busy", "true");
        try {
          const tree =
            "/api/tree?" +
            new URLSearchParams({
              space: sid,
              task: task.id,
              q: query,
              dir: directory,
            });
          const diffMode = version ? mode : "workspace";
          const data = await fetchData(
            active === "files"
              ? tree
              : reviewURL(
                  sid,
                  task.id,
                  diffMode,
                  diffMode === "delivery" ? version : "",
                  undefined,
                  query,
                ),
          );
          if (request !== seq || q !== count) return;
          results.replaceChildren();
          results.append(
            el(
              "small",
              data.total
                ? data.total +
                    " 项" +
                    (data.total > data.files.length
                      ? "，已显示前 " + data.files.length + " 项"
                      : "")
                : query
                  ? "没有匹配文件"
                  : active === "files"
                    ? "暂无已提交文件"
                    : "没有文件变更",
            ),
          );
          for (const f of data.files) {
            const displayName =
              active === "files" && !query
                ? f.path.split("/").at(-1) + (f.directory ? "/" : "")
                : fileLabel(f);
            const b = control(
              displayName,
              async () => {
                if (f.directory) {
                  directory = f.path;
                  query = "";
                  refresh(true);
                  return;
                }
                if (active === "changes") {
                  openDiff(
                    sid,
                    task,
                    mode === "delivery" ? version : "",
                    f.key,
                  );
                  return;
                }
                try {
                  const preview = await fetchData(
                    tree + "&blob=" + encodeURIComponent(f.oid),
                  );
                  if (!node.isConnected || request !== seq) return;
                  if (/\.(?:md|markdown)$/i.test(f.path)) {
                    modal(f.path, '<div class="sourcePreview"></div>');
                    document
                      .querySelector(".sourcePreview")
                      .append(markdownPreview(preview.body));
                  } else {
                    modal(f.path, '<pre class="docbody sourcePreview"></pre>');
                    document.querySelector(".sourcePreview").textContent =
                      preview.body;
                  }
                } catch (e) {
                  toast(userError(e));
                }
              },
              "reviewFile",
            );
            b.title = f.path;
            results.append(b);
          }
        } catch (e) {
          if (request === seq && q === count)
            results.replaceChildren(el("p", userError(e)));
        } finally {
          if (request === seq && q === count)
            results.removeAttribute("aria-busy");
        }
      }
      search.oninput = () => {
        query = search.value;
        list();
      };
      list();
    }
    page.refresh = refresh;
    switchTo(active);
    return page;
  }
  return {
    mount(host, space, task) {
      if (!current || current.task.id !== task.id)
        current = newDock(space, task);
      host.append(current.node);
      current.space = space;
      current.task = task;
      current.refresh();
    },
    compare(task, docId) {
      openDiff(getSpace().id, task, docId);
    },
  };
}
