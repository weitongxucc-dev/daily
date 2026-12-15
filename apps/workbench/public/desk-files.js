import { userError } from "./user-error.js";
import { documentIdentity, workspaceLabel } from "./document-identity.js";
import { wordDocument, excelWorkbook } from "./office-export.js";
import { documentPresentation, fileName } from "./document-target.js";
import { primaryDocumentFile } from "./document-reader.js";

const baseline = [
  { id: "default", name: "Default-Workspace" },
  { id: "assistants", name: "助手" },
  { id: "apps", name: "应用" },
];
const sheetMark = "<!-- miradesk-table:1 -->";
const groups = {
  recent: "最近",
  star: "收藏",
  delivery: "产物",
  doc: "文档",
  links: "对外链接",
  trash: "回收站",
};
function encodeCell(s) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("|", "&#124;")
    .replaceAll("\n", "&#10;");
}
function decodeCell(s) {
  return s
    .replaceAll("&#10;", "\n")
    .replaceAll("&#124;", "|")
    .replaceAll("&amp;", "&");
}
function sheetText(cols, rows, details = []) {
  const line = (row) => "| " + row.map(encodeCell).join(" | ") + " |";
  return [
    sheetMark,
    line(cols),
    line(cols.map(() => "---")),
    ...rows.flatMap((row, i) => [
      line(row),
      ...(details[i] || []).map((child) => "> " + line(child)),
    ]),
  ].join("\n");
}
export function sheetData(body) {
  const lines = (body || "").split("\n");
  if (
    lines[0] !== sheetMark ||
    !lines[1]?.startsWith("|") ||
    !lines[2]?.startsWith("|")
  )
    return null;
  const parse = (line) =>
    line
      .slice(1, -1)
      .split("|")
      .map((c) => decodeCell(c.trim()));
  const cols = parse(lines[1]);
  if (!cols.length || cols.length > 30) return null;
  const rows = [], details = [];
  for (const line of lines.slice(3)) {
    if (line.startsWith("|")) {
      rows.push(parse(line));
      details.push([]);
    } else if (line.startsWith("> |") && details.length) {
      details.at(-1).push(parse(line.slice(2)));
    }
  }
  return { cols, rows, details };
}
export function createFilesPages({
  S,
  state,
  esc: E,
  icon: I,
  modal,
  cmd,
  render,
  openDoc,
  library,
  finalDeliveryButton,
  toast,
  sideHead,
  goTask,
  act: runAction,
  viewStore,
  readerContext,
  readerTrigger,
}) {
  const views = new Map();
  let openSequence = 0;
  const current = () => {
    const key = JSON.stringify([state().actorId,state().actorRole,state().localClient,S().id]);
    if (!views.has(key)) {
      const saved = viewStore?.().get("file-location");
      const repo = state().localClient && S().repository?.id === saved?.work ? S().repository : null;
      const allowed = saved && wk().find(w => w.id === saved.work);
      views.set(key, {
        scope: "mine",
        cat: "recent",
        q: "",
        gallery: false,
        kind: "all",
        workspaceFilter: "",
        sessionFilter: "",
        finalOnly: false,
        work: repo?.id || allowed?.id || wk()[0]?.id || "default",
        wq: "",
        fq: "",
        dir: (repo && typeof saved.dir === "string") || allowed?.folders?.includes(saved?.dir) ? saved.dir : "",
        tab: "files",
        selected: null,
        grouped: false,
        repoRows: null,
      });
    }
    const v = views.get(key);
    const visible = wk().find(w => w.id === v.work);
    if (!isBoundRepo(v) && (!visible || (v.dir && !visible.folders?.includes(v.dir)))) {
      Object.assign(v, { work:visible?.id || wk()[0]?.id, dir:"", fq:"", selected:null, repoRows:null, repoError:"" });
      viewStore?.().delete("file-location");
    }
    return v;
  };
  const isBoundRepo = v => state().localClient && S().repository && S().repository.id === v.work;
  function rememberLocation(v) {
    v.selected = null;
    viewStore?.().set("file-location", { work: v.work, dir: v.dir });
  }
  const writes = () => state().actorRole !== "viewer";
  async function importTexts(files, sid, workspace, base) {
    if (!files.length) return;
    if (files.length > 100 || files.reduce((n, f) => n + f.size, 0) > 180000)
      throw Error("一次可导入最多 100 个 UTF-8 文本文件，总计 180 KB");
    const entries = await Promise.all(
      files.map(async (f) => ({
        path: [base, f.webkitRelativePath || f.name].filter(Boolean).join("/"),
        body: new TextDecoder("utf-8", { fatal: true }).decode(
          await f.arrayBuffer(),
        ),
      })),
    );
    await cmd("filedesk.import", { space: sid, workspace, entries });
    toast("已导入 " + entries.length + " 个文件副本；原目录修改后可再次核对。");
  }
  document.addEventListener("dragover", (e) => {
    if (
      !e.target.closest(".df-tree") ||
      !e.dataTransfer.types.includes("Files") ||
      !writes() ||
      isRepo()
    )
      return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  document.addEventListener("drop", (e) => {
    if (
      !e.target.closest(".df-tree") ||
      !e.dataTransfer.files.length ||
      !writes() ||
      isRepo()
    )
      return;
    e.preventDefault();
    importTexts(
      [...e.dataTransfer.files],
      S().id,
      work().id,
      current().dir,
    ).catch((err) => toast(userError(err)));
  });
  const local = () => state().localClient;
  const wk = () => S().fileWorkspaces || baseline;
  const work = () => wk().find((w) => w.id === current().work) || wk()[0];
  const isRepo = () => local() && S().repository?.id === current().work;
  const prefs = () =>
    S().mailboxes?.["u:" + state().actorId]?.fileDesk || {
      marks: {},
      groups: [],
    };
  const mark = (id) => prefs().marks[id] || {};
  const groupTitle = () =>
    groups[current().cat] ||
    prefs().groups.find((g) => g.id === current().cat)?.title ||
    "最近";
  const b = (op, id, title, html, cls = "", extras = "") =>
    '<button type="button" class="df-button ' +
    cls +
    '" data-act="' +
    E(op) +
    '" data-id="' +
    E(id) +
    '" title="' +
    E(title) +
    '" aria-label="' +
    E(title) +
    '" ' +
    extras +
    ">" +
    html +
    "</button>";
  const action = (op, title, key, id = "") =>
    b(op, id, title, I(key), "df-icon");
  const search = (id, title, val) =>
    '<label class="df-search">' +
    I("search") +
    '<input id="' +
    id +
    '" aria-label="' +
    E(title) +
    '" type="search" placeholder="' +
    E(title) +
    '" value="' +
    E(val) +
    '"></label>';
  const label = (title, name, value = "", large = false) =>
    "<label>" +
    E(title) +
    (large
      ? '<textarea rows="6" name="' + name + '">' + E(value) + "</textarea>"
      : '<input required maxlength="120" name="' +
        name +
        '" value="' +
        E(value) +
        '">') +
    "</label>";
  const empty = (key, title, desc) =>
    '<div class="df-empty"><span>' +
    I(key) +
    "</span><h3>" +
    E(title) +
    "</h3><p>" +
    E(desc) +
    "</p></div>";
  const nick = (d) =>
    d.editor ||
    S().assistants.find(
      (a) => a.id === S().tasks.find((t) => t.id === d.task)?.assistant,
    )?.name ||
    "";
  const kind = (d) =>
    d.task
      ? "delivery"
      : d.blob
        ? "attachment"
        : sheetData(d.body)
          ? "table"
          : "text";
  const allDocs = () => S().docs;
  const workspaceOf = (d) => d.fileWorkspace || (d.task ? "assistants" : "");
  const filtered = (v) => v.kind !== "all" || v.workspaceFilter || v.sessionFilter || v.finalOnly;
  const displayed = (d, v) => v.finalOnly && d.finalText ? d.finalText : d;
  function libraryDocs() {
    const v = current(),
      actor = state().actorId,
      needle = v.q.trim().toLocaleLowerCase();
    return allDocs()
      .filter((d) => {
        const m = mark(d.id);
        if (Boolean(m.trash) !== (v.cat === "trash")) return false;
        if (v.workspaceFilter && workspaceOf(d) !== v.workspaceFilter) return false;
        if (v.sessionFilter && d.task !== v.sessionFilter) return false;
        if (v.finalOnly && !d.libraryFinal) return false;
        const shown = displayed(d, v);
        if (v.kind !== "all" && kind(shown) !== v.kind) return false;
        if (
          ![shown.title, shown.body].some((s) =>
            (s || "").toLocaleLowerCase().includes(needle),
          )
        )
          return false;
        if (v.cat !== "recent" && v.cat !== "trash") {
          const owner =
            d.creatorId ||
            (d.editor === state().actorName
              ? actor
              : !d.editor && !d.task && actor === "owner"
                ? "owner"
                : null);
          const task = S().tasks.find((t) => t.id === d.task),
            origin =
              task &&
              S()
                .channels.find((c) => c.id === task.channel)
                ?.messages.find((m) => m.id === task.origin);
          const participated =
            owner === actor ||
            d.editorId === actor ||
            d.contributorIds?.includes(actor) ||
            origin?.authorId === actor;
          if (
            v.scope === "mine" &&
            owner !== actor &&
            origin?.authorId !== actor
          )
            return false;
          if (v.scope === "involved" && !participated) return false;
        }
        if (v.cat === "star") return !!m.favorite;
        if (v.cat === "delivery") return !!d.task;
        if (v.cat === "doc") return !d.task;
        if (!(v.cat in groups)) return m.group === v.cat;
        return true;
      })
      .sort((a, b) =>
        String(mark(b.id).opened || b.updated || b.created).localeCompare(
          String(mark(a.id).opened || a.updated || a.created),
        ),
      );
  }
  const catBtn = (id, title, key, count) =>
    b(
      "files.category",
      id,
      title,
      I(key) +
        "<span>" +
        E(title) +
        "</span>" +
        (count === undefined ? "" : "<small>" + count + "</small>"),
      "df-navrow" + (current().cat === id ? " active" : ""),
    );
  function docsSide() {
    const v = current(),
      ds = allDocs().filter((d) => !mark(d.id).trash);
    return (
      sideHead("资料库", writes() ? action("newdoc", "新建资料", "plus") : "") +
      '<div class="df-side"><div class="df-scope" role="group" aria-label="筛选">' +
      [
        ["mine", "我创建的"],
        ["involved", "我参与的"],
        ["all", "全部"],
      ]
        .map(([id, l]) =>
          b(
            "files.scope",
            id,
            l,
            E(l),
            v.scope === id ? "active" : "",
            "aria-pressed=" + (v.scope === id),
          ),
        )
        .join("") +
      "</div>" +
      catBtn("recent", "最近", "clock") +
      catBtn("star", "收藏", "pin") +
      catBtn("delivery", "产物", "grid", ds.filter((d) => d.task).length) +
      catBtn("doc", "文档", "docs", ds.filter((d) => !d.task).length) +
      catBtn("links", "对外链接", "globe", (S().publications || []).length) +
      '<div class="df-group">分组' +
      action("files.group-new", "新建分组", "plus") +
      "</div>" +
      prefs()
        .groups.map((g) => catBtn(g.id, g.title, "folder"))
        .join("") +
      "<hr>" +
      catBtn("trash", "回收站", "folder") +
      "</div>"
    );
  }
  function cards() {
    return (
      '<div class="df-quick">' +
      [
        ["newdoc", "新建文档", "写方案、纪要和说明", "docs", "blue"],
        [
          "files.sheet-new",
          "新建多维表格",
          "按行记录任务和数据，能筛选、分组",
          "grid",
          "green",
        ],
        ["import", "上传文件", "从这台电脑添加", "out", "gold"],
      ]
        .map(([op, l, h, k, c]) =>
          b(
            op,
            "",
            l,
            '<span class="df-glyph ' +
              c +
              '">' +
              I(k) +
              "</span><span><strong>" +
              l +
              "</strong><small>" +
              h +
              "</small></span>",
            "df-card",
          ),
        )
        .join("") +
      "</div>"
    );
  }
  function docsResults() {
    const v = current();
    if (v.cat === "links") {
      const pubs = (S().publications || []).filter((p) =>
        p.title.toLowerCase().includes(v.q.toLowerCase()),
      );
      return (
        pubs
          .map((p) =>
            b(
              "pub-history",
              p.id,
              p.title,
              I("globe") +
                "<span>" +
                E(p.title) +
                "</span><small>" +
                (p.active ? (p.clientDelivery ? "定向交付" : "在线") : "已撤回") +
                "</small>",
              "df-navrow",
            ),
          )
          .join("") || '<p class="df-note">暂无对外链接</p>'
      );
    }
    const ds = libraryDocs();
    const pathFor = (d, shown = displayed(d, v)) => primaryDocumentFile(d)?.path || d.filePath || shown.title;
    const titleFor = (d, shown = displayed(d, v)) =>
      d.blob || d.filePath || primaryDocumentFile(d) ? fileName(pathFor(d, shown)) : shown.title;
    const pathsByName = new Map();
    for (const d of ds) {
      const path = pathFor(d), name = titleFor(d).toLowerCase();
      if (!pathsByName.has(name)) pathsByName.set(name, new Set());
      pathsByName.get(name).add(path);
    }
    const count = '<p class="df-note" role="status">匹配 ' + ds.length + " 项资料</p>";
    return count + (ds.length
      ? '<div class="df-records ' +
          (v.gallery ? "df-gallery" : "") +
          '">' +
          ds
            .map((d) => {
              const date = new Date(d.updated || d.created);
              const shown = displayed(d, v);
              const rev = v.finalOnly ? d.libraryFinal.revision : version(d);
              const status = d.libraryFinal?.revision === rev ? "内部定稿" : d.blob ? "" : "草稿";
              const source = S().tasks.find((t) => t.id === d.task);
              const path = pathFor(d, shown), part = primaryDocumentFile(d), displayName = titleFor(d, shown);
              const showPath = pathsByName.get(displayName.toLowerCase()).size > 1 && path !== displayName;
              const editable = writes() && Boolean(d.task || /\.(?:md|markdown|mdown)$/i.test(path));
              const format = kind(shown) === "table" ? { type: "工作台表格", mode: writes() ? "可编辑" : "仅预览" } :
                documentPresentation(path, { mime: d.blob?.mime, editable, body: !part && !d.blob });
              const mode = d.blob && format.mode.startsWith("提取") ? "可尝试提取" : format.mode;
              const excerpt = !d.blob && format.type === "Markdown" ?
                (part?.text || shown.body || "").replace(/^#+[^\n]*(?:\n|$)/, "").replace(/\s+/g, " ").trim().slice(0, 100) : "";
              return (
                '<article class="df-record">' +
                b(
                  v.finalOnly && !d.task ? "files.final-text" : "files.open",
                  v.finalOnly && !d.task ? d.id + ":" + rev : d.id,
                  showPath ? displayName + " · " + path : displayName,
                  '<span class="df-fileicon">' +
                    I(kind(shown) === "table" ? "grid" : d.blob ? "clip" : "docs") +
                    '</span><span class="df-summary"><strong>' +
                    E(displayName) +
                    "</strong><small>" +
                    E([format.type, "v" + rev, status, source?.title || (d.fileWorkspace ? documentIdentity(S(),d) : d.blob ? "上传原件" : "资料库"), mode]
                      .filter(Boolean).join(" · ")) +
                    "</small>" +
                    (showPath ? "<small>" + E(path) + "</small>" : "") +
                    (excerpt ? "<small>" + E(excerpt) + "</small>" : "") + "</span>",
                  "df-recordopen",
                ) +
                '<span class="df-by">' +
                E(nick(d)) +
                "</span><time>" +
                E(
                  Number.isNaN(+date)
                    ? ""
                    : date.toLocaleDateString("zh-CN", {
                        month: "numeric",
                        day: "numeric",
                      }),
                ) +
                "</time>" +
                b(
                  "files.options",
                  d.id,
                  "文件操作 · " + d.title,
                  "⋯",
                  "df-icon",
                ) +
                "</article>"
              );
            })
            .join("") +
          "</div>"
      : '<p class="df-note">' +
          (v.q || filtered(v)
            ? "没有匹配的文件，可调整筛选条件。"
            : v.cat === "recent"
              ? "最近打开的文件会出现在这里"
              : groupTitle() + "中暂无文件") +
          "</p>");
  }
  function docsMain() {
    const v = current(),
      title = groupTitle(),
      hint =
        v.cat === "recent"
          ? "你最近打开、编辑和收到的文件，不分我创建的 · 我参与的 · 全部"
          : v.cat === "trash"
            ? "从个人资料库移出的文件，可在文件操作中恢复。"
            : "";
    return (
      '<section class="df-library"><header><div><h1>' +
      E(title) +
      "</h1><p>" +
      E(hint) +
      " " +
      b("files.help", "", "怎么用", "ⓘ 怎么用", "df-help") +
      '</p></div><div class="df-toolbar">' +
      search("dfLibraryQuery", "搜索名字和正文", v.q) +
      (v.cat === "links" ? "" : b("files.filter", "", "筛选",
        I("settings") + (filtered(v) ? " 已筛选" : " 筛选"), "df-bordered")) +
      '<div class="df-switch">' +
      [
        ["gallery", "画廊", "grid"],
        ["list", "列表", "menu"],
      ]
        .map(([id, n, k]) =>
          b(
            "files.layout",
            id,
            n,
            I(k),
            v.gallery === (id === "gallery") ? "active" : "",
            "aria-pressed=" + (v.gallery === (id === "gallery")),
          ),
        )
        .join("") +
      "</div></div></header>" +
      (writes() && v.cat !== "trash" ? cards() : "") +
      "<h2>" +
      (v.cat === "recent" ? "最近打开" : E(title)) +
      '</h2><div id="dfResults">' +
      docsResults() +
      "</div></section>"
    );
  }
  function workspaceRows() {
    const v = current(),
      needle = v.wq.trim().toLowerCase(),
      r = S().repository;
    const rows = wk().map((w) => ({ ...w, sub: "工作区 / " + workspaceLabel(w) }));
    if (local() && r)
      rows.push({ ...r, sub: "Git 快照 · " + r.head.slice(0, 9), repo: true });
    let seen = "";
    return rows
      .filter((w) => (w.name + " " + w.sub).toLowerCase().includes(needle))
      .map((w) => {
        const group = w.repo ? "Git 仓库" : "空间目录",
          show = v.grouped && seen !== group;
        seen = group;
        return (
          (show ? '<div class="df-group">' + group + "</div>" : "") +
          b(
            "files.work",
            w.id,
            w.name,
            '<span class="df-pathicon">' +
              I("folder") +
              '</span><span class="df-summary"><strong>' +
              E(workspaceLabel(w)) +
              "</strong><small>" +
              E(w.sub) +
              "</small></span>",
            "df-workrow" + (v.work === w.id ? " active" : ""),
          )
        );
      })
      .join("");
  }
  function workspaceSide() {
    const v = current();
    return (
      sideHead(
        "工作区",
        action("files.grouping", "按目录分组", "grid") +
          (writes() ? action("files.work-new", "添加工作区", "plus") : ""),
      ) +
      '<div class="df-side">' +
      search("dfWorkQuery", "搜索工作区", v.wq) +
      '<div id="dfWorkRows">' +
      workspaceRows() +
      "</div>" +
      (writes()
        ? b(
            "files.work-new",
            "",
            "添加工作区",
            I("plus") + " 添加工作区",
            "df-navrow",
          )
        : "") +
      (local()
        ? b(
            "repository",
            "",
            "从其他工具导入",
            I("out") + " 从其他工具导入 · 绑定 Git 仓库…",
            "df-navrow",
            'aria-description="仅绑定 Git 仓库已提交的快照。要导入历史对话，请使用下一项。"',
          ) + b("discovery.open", "", "扫描并导入本机对话", I("chat") + " 扫描并导入本机对话", "df-navrow")
        : "") +
      "</div>"
    );
  }
  function entries() {
    const w = work(),
      v = current(),
      items = [];
    if (isRepo())
      return (v.repoRows?.files || []).map((f) => ({
        id: f.directory ? f.path : f.oid,
        name: f.path.split("/").at(-1),
        path: f.path,
        type: f.directory ? "dir" : "repo",
      }));
    for (const path of w.folders || [])
      items.push({ id: path, name: path.split("/").at(-1), path, type: "dir" });
    for (const d of S().docs)
      if (!d.deletedAt && workspaceOf(d) === w.id)
        items.push({
          id: d.id,
          name: d.filePath?.split("/").at(-1) || d.title,
          path: d.filePath || d.title,
          type: "doc",
          body: d.body,
        });
    if (w.id === "apps")
      for (const p of S().publications || [])
        items.push({
          id: p.id,
          name: p.title,
          path: p.title,
          type: "pub",
          body: p.title,
        });
    return items
      .filter((e) =>
        v.fq
          ? e.path.toLowerCase().includes(v.fq.toLowerCase())
          : e.path.split("/").slice(0, -1).join("/") === v.dir,
      )
      .sort(
        (a, b) =>
          Number(b.type === "dir") - Number(a.type === "dir") ||
          a.path.localeCompare(b.path),
      );
  }
  function visibleFiles() {
    const v = current(),
      rows = entries(),
      repo = isRepo();
    return (
      (v.dir
        ? b(
            "files.up",
            "",
            "上级目录",
            I("folder") + " .. / " + E(v.dir),
            "df-navrow",
          )
        : "") +
      (repo && !v.repoRows
        ? '<p class="df-note" role="status">' +
          E(v.repoError || "正在读取仓库…") +
          "</p>"
        : !rows.length
          ? empty(
              "folder",
              v.fq ? "没有匹配的文件" : "这个工作区还没有文件",
              v.fq
                ? "试试其他文件名。"
                : repo
                  ? "该目录没有可预览的文件。"
                  : writes() ? "可以新建文件，或从电脑导入。" : "你可以查看此目录，请让有编辑权限的成员添加文件。",
            ) + (!v.fq && !repo && writes() ? b("files.new", "", "新建或导入文件", "新建或导入文件", "df-bordered") : "")
          : rows
              .map((e) =>
                b(
                  "files.entry",
                  e.type + ":" + e.id,
                  e.path,
                  I(
                    e.type === "dir"
                      ? "folder"
                      : e.type === "pub"
                        ? "globe"
                        : "docs",
                  ) +
                    "<span>" +
                    E(v.fq ? e.path : e.name) +
                    "</span>",
                  "df-navrow" + (v.selected?.id === e.id ? " active" : ""),
                ),
              )
              .join("")) +
      (repo && v.repoRows?.total > rows.length
        ? '<p class="df-note">已显示前 ' +
          rows.length +
          " 项，可按名称筛选。</p>"
        : "")
    );
  }
  function preview() {
    const v = current(),
      sel = v.selected;
    if (!sel)
      return empty("docs", "选一个文件", "在中间点一个文件，就会在这里打开。");
    const d = sel.type === "doc" && S().docs.find((d) => d.id === sel.id);
    if (sel.type === "doc" && (!d || d.deletedAt || workspaceOf(d) !== work().id)) return empty("docs", "文件已不可用", "");
    return (
      "<header><h2>" +
      E(d?.title || sel.name) +
      "</h2><p>" +
      E(d ? ["空间目录", sel.path, "v" + version(d)].join(" · ") :
        sel.type === "repo" ? ["Git 快照", S().repository.head.slice(0, 9), sel.path].join(" · ") : sel.path) +
      "</p>" +
      (d
        ? b("files.open", d.id, "打开文件详情", "文件详情", "df-bordered")
        : "") +
      (sel.type === "pub"
        ? b("pub-history", sel.id, "查看发布记录", "版本记录", "df-bordered")
        : "") +
      "</header><pre>" +
      E(d?.body ?? sel.body ?? "") +
      "</pre>"
    );
  }
  function workspaceMain() {
    const v = current(),
      repo = isRepo(),
      w = repo ? S().repository : work();
    if (repo && !v.repoRows && !v.repoError && !v.repoRequest) queueMicrotask(() => {
      if (v === current() && !v.repoRows && !v.repoError && !v.repoRequest &&
          document.getElementById("dfTreeItems")) void getRepo();
    });
    const memory = !repo && v.tab === "memory";
    return (
      '<section class="df-workspace"><div class="df-tree"><header><span class="df-pathicon">' +
      I("folder") +
      '</span><div class="df-summary"><h2>' +
      E(workspaceLabel(w)) +
      "</h2><small>" +
      (repo ? '<span title="' + E(w.head) + '">已绑定提交 ' + E(w.head.slice(0, 9)) + '</span>'
        : E("空间目录 · " + S().name)) +
      "</small></div>" +
      (!repo && writes() ? action("files.new", "新建", "plus") : "") +
      action("files.search", "搜索", "search") +
      "</header>" +
      (repo ? '<p class="df-scope-note">此处读取绑定提交中的文件。要读取后续改动，先在本机提交，再重新绑定。 ' +
        b("repository", "", "重新绑定 Git 快照", "重新绑定", "df-bordered") + "</p>" : "") +
      '<div class="df-tabs">' +
      ["files", "memory"]
        .filter((k) => k === "files" || !repo)
        .map((k) =>
          b(
            "files.work-tab",
            k,
            k === "files" ? "文件" : "记忆",
            I(k === "files" ? "docs" : "book") +
              (k === "files" ? " 文件" : " 记忆"),
            v.tab === k ? "active" : "",
          ),
        )
        .join("") +
      "</div>" +
      (memory
        ? '<div class="df-memory"><h3>工作区记忆</h3><p>' +
          E(w.memory || "还没有工作区记忆") +
          "</p>" +
          (writes()
            ? b("files.memory", "", "编辑记忆", "编辑记忆", "df-bordered")
            : "") +
          "</div>"
        : '<div class="df-treefilter">' +
          search("dfFileQuery", "按名称筛选文件…", v.fq) +
          action("files.collapse", "折叠文件夹", "panel") +
          '</div><div class="df-treeitems" id="dfTreeItems">' +
          visibleFiles() +
          "</div>" +
          (!repo && writes()
            ? b(
                "files.folder",
                "",
                "添加文件夹",
                I("folder") + " 添加文件夹",
                "df-folderadd",
              )
            : "")) +
      '</div><section class="df-preview" id="dfPreview">' +
      preview() +
      "</section></section>"
    );
  }
  let repoSerial = 0;
  async function getRepo() {
    const v = current();
    const id = v.work;
    if (!isRepo()) return;
    const seq = ++repoSerial;
    v.repoRequest = seq;
    const p = new URLSearchParams({ space: S().id, id, dir: v.dir, q: v.fq });
    try {
      const r = await fetch("/api/workspace-snapshot?" + p),
        data = await r.json();
      if (!r.ok) throw Error(data.error);
      if (seq !== repoSerial || v !== current() || id !== v.work) return;
      v.repoRows = data;
      v.repoError = "";
    } catch (e) {
      if (seq !== repoSerial) return;
      v.repoError = userError(e);
      v.repoRows = null;
    } finally {
      if (v.repoRequest === seq) v.repoRequest = 0;
    }
    const box = document.getElementById("dfTreeItems");
    if (box && v === current() && id === v.work) box.innerHTML = visibleFiles();
  }
  const option = (value, l, sel) =>
    '<option value="' +
    E(value) +
    '"' +
    (sel ? " selected" : "") +
    ">" +
    E(l) +
    "</option>";
  const version = (d) => d.task ? d.version : d.revision || 1;
  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function reviewControls(d) {
    if (d.blob || typeof d.body !== "string") return "";
    const source = S().tasks.find((t) => t.id === d.task);
    const pin = d.task ? S().docs.find((row) => row.task === d.task && row.libraryFinal)?.libraryFinal : d.libraryFinal;
    const rev = version(d);
    const isFinal = d.libraryFinal?.revision === rev;
    const mayFinalize = ["owner", "admin"].includes(state().actorRole);
    return '<p>' + (isFinal ? "定稿" : "草稿") + " v" + rev +
      (isFinal ? " · " + E(pin.author) + " · " + E(new Date(pin.at).toLocaleString("zh-CN")) :
        pin ? " · 已定稿 v" + pin.revision : "") + '</p><div class="actions">' +
      (mayFinalize && !isFinal ? b("files.finalize", [d.id, rev, pin?.revision || ""].join(":"),
        "标为定稿", "标为定稿", "df-bordered") : "") +
      finalDeliveryButton(d, rev) +
      (source ? b("files.source", source.id, "打开来源会话", "来源会话 · " + E(source.title), "df-bordered") : "") +
      b("files.review", d.id, "审阅原文", "审阅原文" +
      (d.comments?.length ? "（" + d.comments.length + "）" : ""), "df-bordered") +
      (writes() ? b("files.assign", d.id, "交给助手", "交给助手", "df-bordered") : "") +
      b("files.distribute", d.id, "整理分发稿", "整理分发稿", "df-bordered") +
      b("files.export-docx", d.id + ":" + version(d), "导出 Word 文档", "导出 Word", "df-bordered") +
      b("files.focus", "", "专注模式", "专注模式", "df-bordered") +
      b("files.print", "", "打印或存为 PDF", "打印或存为 PDF", "df-bordered") + "</div>";
  }
  function reviewText(d, present = modal) {
    const sid = S().id, rev = version(d);
    const notes = d.comments || [];
    const editable = writes() && (!d.privateOwner || d.privateOwner === state().actorId);
    const form = present("审阅原文 · " + d.title,
      '<label>原文 v' + rev + '<textarea id="dfSource" rows="10" readonly></textarea></label>' +
      (editable ? '<label>审阅意见<textarea name="note" rows="2" maxlength="2000" required placeholder="先在上方选中原文，再填写意见"></textarea></label>' : "") +
      '<p role="alert" data-form-error></p>' +
      notes.map((n) => '<article class="df-comment"><strong>' + E(n.author) + " · v" + E(n.revision) +
        '</strong><blockquote>' + E(n.quote) + '</blockquote><p>' + E(n.note) + '</p>' +
        b("files.locate", d.id + ":" + n.id, "定位批注原文", "定位原文", "df-help") +
        (writes() && !d.privateOwner && (S().loops || []).some((loop) => loop.stage !== "closed")
          ? b("files.cite", d.id + ":" + n.id, "用选段佐证问题", "作为问题证据", "df-help") : "") +
        '</article>').join(""),
      editable ? async (f) => {
        const source = document.getElementById("dfSource");
        const start = source.selectionStart, end = source.selectionEnd;
        if (end <= start) throw Error("请先在原文内选择需要审阅的文字");
        await cmd("filedesk.comment", { space: sid, id: d.id, revision: rev, start, end,
          quote: source.value.slice(start, end), note: f.get("note") });
        const current = sid === S().id && S().docs.find((row) => row.id === d.id);
        if (current) reviewText(current, present);
      } : null, "保存选段意见");
    const source = (form || document).querySelector("#dfSource");
    if (source) source.value = d.body;
  }
  async function locateComment(d, note, present = modal) {
    const sid = S().id;
    let text = d.body;
    if (note.revision !== version(d)) {
      const res = await fetch("/api/library?" + new URLSearchParams({ space: sid, id: d.id, to: note.revision }));
      if (!res.ok) throw Error("该版本暂时无法打开");
      text = (await res.json()).body;
    }
    if (sid !== S().id) return;
    text = text.replace(/\r\n?/g, "\n");
    if (text.slice(note.start, note.end) !== note.quote) throw Error("该版本原文与批注不一致");
    const form = present(d.title + " · v" + note.revision, '<pre class="df-anchored">' +
      E(text.slice(0, note.start)) + '<mark>' + E(note.quote) + '</mark>' +
      E(text.slice(note.end)) + '</pre><blockquote>' + E(note.note) + '</blockquote>' +
      b("files.review", d.id, "返回审阅", "返回审阅", "df-bordered"));
    (form || document).querySelector(".df-anchored mark")?.scrollIntoView({ block: "center" });
  }
  function assignDocument(d) {
    const sid = S().id, rev = version(d), notes = (d.comments || []).filter((n) => n.revision === rev);
    const rooms = S().channels.filter((r) => r.assistantId && r.privateOwner === state().actorId);
    const original = S().tasks.find((t) => t.id === d.task && t.status === "review" && t.versions.at(-1) === d.id);
    if (!rooms.length && !original) throw Error("请先添加可用助手");
    modal("交给助手 · " + d.title,
      '<label>任务去向<select name="target">' +
      (original ? option("original", "继续原任务 · " + original.title, true) : "") +
      rooms.map((r) => option(r.id, "新任务 · 与" + r.name + "的私信", false)).join("") +
      '</select></label><p>引用版本 v' + rev + '</p>' +
      (notes.length ? '<fieldset><legend>随任务发送的审阅意见</legend>' + notes.map((n) =>
        '<label><input name="comments" type="checkbox" checked value="' + E(n.id) + '">「' +
        E(n.quote.slice(0, 80)) + '」 ' + E(n.note) + '</label>').join("") + '</fieldset>' : "") +
      '<label>工作要求<textarea name="request" required maxlength="4000" rows="3"></textarea></label><p role="alert" data-form-error></p>',
      async (f) => {
        const room = rooms.find((r) => r.id === f.get("target")), selected = f.getAll("comments");
        const request = String(f.get("request")).trim();
        if (!request) throw Error("请填写工作要求");
        const text = [request, "引用资料：" + d.title + " · v" + rev,
          ...notes.filter((n) => selected.includes(n.id)).map((n) => "原文：" + n.quote + "\n意见：" + n.note)].join("\n\n");
        let id;
        if (original && f.get("target") === "original") {
          await cmd("task.revise", { space: sid, id: original.id, expectedVersion: d.id, text });
          id = original.id;
        } else {
          if (!room) throw Error("请选择助手");
          id = await cmd("task.create", { space: sid, channel: room.id, assistant: room.assistantId,
            docs: [d.id], sourceRevision: { id: d.id, revision: rev }, text });
        }
        if (sid === S().id) goTask(id);
      }, "确认派发");
  }
  function options(id) {
    const d = S().docs.find((row) => row.id === id);
    if (!d) return;
    const m = mark(id),
      pg = prefs().groups;
    modal(
      "文件操作",
      "<h3>" +
        E(d.title) +
        '</h3><div class="df-options">' +
        b(
          "files.mark-star",
          id,
          m.favorite ? "取消收藏" : "收藏",
          I("pin") + (m.favorite ? "取消收藏" : "收藏"),
          "df-navrow",
        ) +
        b(
          "files.mark-trash",
          id,
          m.trash ? "从回收站恢复" : "移入个人回收站",
          I("folder") + (m.trash ? "从回收站恢复" : "移入个人回收站"),
          "df-navrow",
        ) +
        "</div>" +
        (pg.length
          ? '<label>移至分组<select name="group">' +
            option("", "无分组", !m.group) +
            pg.map((g) => option(g.id, g.title, g.id === m.group)).join("") +
            "</select></label>"
          : ""),
      pg.length
        ? (f) =>
            cmd("filedesk.personal", {
              id,
              action: "group",
              group: f.get("group"),
            })
        : null,
      "保存分组",
    );
  }
  function tableView(d, data) {
    const { cols, rows } = data;
    let q = "",
      group = "";
    modal(
      d.title,
      '<div class="df-sheet-tools">' +
        search("dfSheetQuery", "筛选表格记录", "") +
        '<label>分组<select id="dfSheetGroup" aria-label="分组">' +
        option("", "不分组", true) +
        cols.map((c, i) => option(i, c, false)).join("") +
        '</select></label></div><div class="df-sheet-scroll" id="dfSheet"></div><div class="df-sheet-tools">' +
        (writes()
          ? b("files.row", d.id, "添加记录", "添加记录", "df-bordered")
          : "") +
        b("files.export-table", d.id, "导出 CSV", "导出 CSV", "df-bordered") +
        b("files.export-xlsx", d.id + ":" + version(d), "导出 Excel 工作簿", "导出 Excel", "df-bordered") +
        b("files.export-pinned", d.id, "导出指定稿次", "导出指定稿次", "df-bordered") +
        b("doc", d.id, "文档与版本", "文档与版本", "df-bordered") +
        "</div>",
    );
    const out = document.getElementById("dfSheet");
    const refresh = () => {
      const map = new Map();
      for (const [idx, row] of rows.entries()) {
        if (!row.join(" ").toLowerCase().includes(q.toLowerCase())) continue;
        const key = group === "" ? "" : row[Number(group)] || "（空）";
        if (!map.has(key)) map.set(key, []);
        map.get(key).push([idx, row]);
      }
      if (!map.size) map.set("", []);
      out.innerHTML = [...map]
        .map(
          ([key, records]) =>
            (key ? "<h3>" + E(key) + "</h3>" : "") +
            "<table><thead><tr>" +
            cols.map((c) => '<th scope="col">' + E(c) + "</th>").join("") +
            "<th>记录</th>" +
            "</tr></thead><tbody>" +
            records
              .map(
                ([idx, r]) =>
                  "<tr>" +
                  cols
                    .map((_, i) => "<td>" + E(r[i] || "") + "</td>")
                    .join("") +
                  "<td>" + b("files.details", d.id + ":" + (d.revision || 1) + ":" + idx, "查看明细 " + (idx + 1),
                    "明细（" + (data.details?.[idx]?.length || 0) + "）", "df-help") +
                  (writes()
                    ? b(
                        "files.edit-row",
                        d.id + ":" + idx,
                        "编辑记录 " + (idx + 1),
                        "编辑",
                        "df-help",
                      )
                    : "") +
                  "</td></tr>",
              )
              .join("") +
            "</tbody></table>",
        )
        .join("");
    };
    document.getElementById("dfSheetQuery").oninput = (e) => {
      q = e.target.value;
      refresh();
    };
    document.getElementById("dfSheetGroup").onchange = (e) => {
      group = e.target.value;
      refresh();
    };
    refresh();
  }
  async function act(op, id = "", presentReview = modal, trigger = document.activeElement) {
    if (!op.startsWith("files.")) return false;
    const v = current(),
      d = S().docs.find((x) => x.id === id),
      w = work(),
      sid = S().id;
    switch (op) {
      case "files.focus": {
        const form = document.getElementById("readerDock");
        const focused = form.classList.toggle("df-focus");
        const button = form.querySelector('[data-act="files.focus"]');
        button.textContent = focused ? "退出专注" : "专注模式";
        button.setAttribute("aria-label", button.textContent);
        button.setAttribute("aria-pressed", String(focused));
        break;
      }
      case "files.print":
        window.print();
        break;
      case "files.export-pinned":
        if (!d || !sheetData(d.body)) throw Error("表格不可用");
        openDoc(id, { startExport: true });
        break;
      case "files.export-docx":
      case "files.export-xlsx": {
        const [key, seenVersion] = id.split(":");
        const source = S().docs.find((row) => row.id === key);
        if (!source || source.blob || version(source) !== Number(seenVersion))
          throw Error("资料已变化，请重新打开后导出");
        const name = source.title + "-v" + seenVersion;
        if (op === "files.export-docx") download(wordDocument(source.title, source.body), name + ".docx");
        else {
          const sheet = sheetData(source.body);
          if (!sheet) throw Error("表格不可用");
          download(excelWorkbook(sheet), name + ".xlsx");
        }
        break;
      }
      case "files.export-table": {
        const sheet = sheetData(d?.body);
        if (!sheet) throw Error("表格不可用");
        const flattened = [sheet.cols.concat(["明细项目", "明细说明"])];
        sheet.rows.forEach((row, i) => {
          const children = sheet.details[i];
          for (const detail of children.length ? children : [["", ""]]) {
            flattened.push(sheet.cols.map((_, col) => row[col] || "").concat(detail));
          }
        });
        const csvCell = (value) => {
          const text = /^[\s]*[=+@-]|^[\t\r]/.test(value) ? "'" + value : value;
          return '"' + text.replaceAll('"', '""') + '"';
        };
        const csv = flattened.map((row) => row.map(csvCell).join(",")).join("\r\n");
        download(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }), d.title + ".csv");
        break;
      }
      case "files.distribute": {
        if (!d || d.blob) return true;
        const title = d.title, rev = version(d), body = d.body;
        modal("整理分发稿", '<p>选择要复制的栏目。仅复制到本机剪贴板，由你决定发给谁。</p>' +
          '<label>标题<textarea id="dfDistTitle" rows="1"></textarea></label>' +
          b("files.copy-field", "dfDistTitle", "复制标题", "复制标题", "df-bordered") +
          '<label>正文<textarea id="dfDistBody" rows="9"></textarea></label>' +
          b("files.copy-field", "dfDistBody", "复制正文", "复制正文", "df-bordered") +
          '<label>版本说明<textarea id="dfDistSource" rows="2"></textarea></label>' +
          b("files.copy-field", "dfDistSource", "复制版本说明", "复制版本说明", "df-bordered"));
        document.getElementById("dfDistTitle").value = title;
        document.getElementById("dfDistBody").value = body;
        document.getElementById("dfDistSource").value = title + " · v" + rev +
          (d.updated || d.created ? " · " + new Date(d.updated || d.created).toLocaleDateString() : "");
        break;
      }
      case "files.copy-field": {
        const field = document.getElementById(id);
        if (!field || !["dfDistTitle", "dfDistBody", "dfDistSource"].includes(id)) return true;
        try {
          await navigator.clipboard.writeText(field.value);
          toast("已复制");
        } catch {
          field.select();
          toast("内容已选中，可用系统复制快捷键");
        }
        break;
      }
      case "files.review":
        if (d) reviewText(d, presentReview);
        break;
      case "files.assign":
        if (d && writes()) assignDocument(d);
        break;
      case "files.locate": {
        const [key, anchor] = id.split(":");
        const doc = S().docs.find((row) => row.id === key);
        const note = doc?.comments?.find((row) => row.id === anchor);
        if (note) await locateComment(doc, note, presentReview);
        break;
      }
      case "files.cite": {
        const [key, commentId] = id.split(":");
        const source = S().docs.find((row) => row.id === key && !row.privateOwner);
        const note = source?.comments?.find((row) => row.id === commentId);
        if (!note || !writes()) throw Error("仅可引用当前空间共享资料上的批注");
        const loops = (S().loops || []).filter((loop) => loop.stage !== "closed");
        if (!loops.length) throw Error("请先创建需要跟进的问题");
        presentReview("把选段加入问题证据",
          '<blockquote>' + E(note.quote) + '</blockquote><p>' + E(note.note) + '</p>' +
          '<label>已有问题<select required name="loop">' + loops.map((loop) => option(loop.id, loop.title, false)).join("") + '</select></label>' +
          '<label>这条原文与判断的关系<select name="stance">' + option("supporting", "支持", true) +
          option("contradicting", "反证") + option("limitation", "局限") + '</select></label>' +
          '<p>将 v' + note.revision + ' 的摘录和审阅意见关联到这个问题。</p>',
          async (f) => {
            const loopId = f.get("loop");
            await cmd("loop.evidenceAdd", { space: sid, id: loopId, sourceDocId: source.id, commentId,
              stance: f.get("stance"), observationType: "record" });
            if (S().id === sid) await runAction("fde.open", loopId);
          }, "加入证据");
        break;
      }
      case "files.details": {
        const [key, rev, row] = id.split(":");
        const doc = S().docs.find((entry) => entry.id === key), data = sheetData(doc?.body);
        if (!data || !data.rows[row]) throw Error("表格记录不存在");
        if ((doc.revision || 1) !== Number(rev)) throw Error("表格已更新，请重新打开记录");
        modal("记录明细 · " + doc.title,
          '<dl class="df-row-fields">' + data.cols.map((col, i) =>
            "<dt>" + E(col) + "</dt><dd>" + E(data.rows[row][i] || "—") + "</dd>").join("") + "</dl>" +
          '<h3>明细子表</h3>' + (data.details[row].length ?
            '<div class="df-sheet-scroll"><table><thead><tr><th>项目</th><th>说明</th></tr></thead><tbody>' +
              data.details[row].map(([name, value]) => "<tr><td>" + E(name) + "</td><td>" + E(value || "") + "</td></tr>").join("") +
              "</tbody></table></div>" : "<p>还没有明细记录。</p>") +
          b("files.open", key, "返回表格", "返回表格", "df-bordered") +
          (writes() ? '<label>明细项目<input name="name" required maxlength="160"></label><label>明细说明<textarea name="value" rows="2" maxlength="2000"></textarea></label>' : ""),
          writes() ? async (f) => {
            const name = String(f.get("name")).trim();
            if (!name) throw Error("请填写明细项目");
            const details = data.details.map((cells, index) => index === Number(row) ?
              [...cells, [name, String(f.get("value"))]] : cells);
            await cmd("doc.edit", { space: sid, id: key, expectedRevision: Number(rev), title: doc.title,
              body: sheetText(data.cols, data.rows, details) });
            if (sid === S().id) await act("files.details", key + ":" + (Number(rev) + 1) + ":" + row);
          } : null, "添加明细");
        break;
      }
      case "files.help":
        modal(
          "资料库怎么用",
          "<p>新建文档、记录表格或上传文件。打开文件可以查看正文与版本，在文件操作中收藏、分组或移入个人回收站。空间所有者和管理员可将具体稿次标为内部定稿。</p>",
        );
        break;
      case "files.scope":
        v.scope = id;
        render();
        break;
      case "files.category":
        v.cat = id;
        v.q = "";
        render();
        break;
      case "files.layout":
        v.gallery = id === "gallery";
        render();
        break;
      case "files.filter": {
        const sourceIds = new Set(S().docs.map((doc) => doc.task));
        const sessions = S().tasks.filter((t) => sourceIds.has(t.id));
        const choices = (rows, selected) => rows.map(([key, title]) => option(key, title, key === selected)).join("");
        modal(
          "筛选资料",
          '<label>资料类型<select name="type">' +
            [
              ["all", "全部类型"],
              ["text", "文本文档"],
              ["table", "多维表格"],
              ["delivery", "任务交付"],
              ["attachment", "上传文件"],
            ]
              .map(([key, l]) => option(key, l, key === v.kind))
              .join("") +
            '</select></label><label>工作区<select name="workspace" aria-label="工作区">' +
            choices([["", "全部工作区"], ...wk().map((w) => [w.id, workspaceLabel(w)])], v.workspaceFilter) +
            '</select></label><label>来源会话<select name="session" aria-label="来源会话">' +
            choices([["", "全部会话"], ...sessions.map((t) => [t.id, t.title])], v.sessionFilter) +
            '</select></label><label><input type="checkbox" name="final"' +
            (v.finalOnly ? " checked" : "") + ">只看定稿</label>",
          (f) => {
            v.kind = f.get("type");
            v.workspaceFilter = f.get("workspace");
            v.sessionFilter = f.get("session");
            v.finalOnly = f.has("final");
          },
          "应用筛选",
        );
        break;
      }
      case "files.source":
        if (S().tasks.some((t) => t.id === id)) {
          document.getElementById("dialog").close();
          goTask(id);
        }
        break;
      case "files.final-text": {
        const [key, revision] = id.split(":");
        const doc = S().docs.find((row) => row.id === key);
        if (doc?.libraryFinal?.revision === Number(revision)) {
          await cmd("filedesk.personal", { space: sid, id: key, action: "opened" });
          const fresh = S().docs.find((row) => row.id === key);
          if (current() === v && fresh) library.history(fresh, Number(revision));
        }
        break;
      }
      case "files.finalize": {
        const [key, rev, previous] = id.split(":");
        modal("标为内部定稿",
          "<p>将 v" + E(rev) + " 标为定稿。" + (previous ? "原定稿为 v" + E(previous) + "。" : "") +
          "后续改稿将单独保留。</p><p>空间所有者和管理员可定稿。</p>",
          async () => {
            await cmd("doc.finalize", { space: sid, id: key, revision: Number(rev),
              expectedFinal: previous ? Number(previous) : null });
            if (current() === v) openDoc(key);
          }, "确认定稿");
        break;
      }
      case "files.group-new":
        modal(
          "新建分组",
          label("分组名称", "title"),
          async (f) => {
            v.cat = await cmd("filedesk.personal", {
              action: "group.create",
              title: f.get("title"),
            });
          },
          "新建分组",
        );
        break;
      case "files.open": {
        if (!d) return true;
        const context = () => JSON.stringify([readerContext(), v.work, v.dir, v.selected?.id, v.cat, v.q]);
        const openedAt = context(), returnFocus = readerTrigger(trigger);
        const sequence = ++openSequence;
        await cmd("filedesk.personal", { space: sid, id, action: "opened" });
        if (sequence !== openSequence || context() !== openedAt) return true;
        const fresh = S().docs.find((row) => row.id === id && !row.deletedAt);
        if (!fresh || version(fresh) !== version(d)) {
          toast("资料已更新或不可用，请重新选择。");
          return true;
        }
        const sheet = sheetData(fresh.body);
        if (sheet) tableView(fresh, sheet);
        else openDoc(id, { returnFocus });
        break;
      }
      case "files.options":
        options(id);
        break;
      case "files.mark-star":
      case "files.mark-trash": {
        const k = op === "files.mark-star" ? "favorite" : "trash";
        await cmd("filedesk.personal", {
          id,
          action: k,
          enabled: !mark(id)[k],
        });
        document.querySelector("#dialog")?.close();
        break;
      }
      case "files.sheet-new":
        modal(
          "新建多维表格",
          label("表格名称", "title") +
            label("列名（用逗号分隔）", "columns", "事项，状态，负责人"),
          async (f) => {
            const cols = String(f.get("columns"))
              .split(/[,，]/)
              .map((c) => c.trim());
            if (
              cols.length > 30 ||
              cols.some((c) => !c) ||
              new Set(cols).size !== cols.length
            )
              throw Error("请输入 1–30 个不同的列名");
            const key = await cmd("doc.save", {
              title: f.get("title"),
              body: sheetText(cols, []),
            });
            tableView(
              S().docs.find((x) => x.id === key),
              { cols, rows: [] },
            );
          },
          "创建表格",
        );
        break;
      case "files.row":
      case "files.edit-row": {
        const [key, idx] = id.split(":"),
          doc = S().docs.find((r) => r.id === key),
          sheet = sheetData(doc?.body);
        if (!doc || !sheet) return true;
        const index = idx === undefined ? sheet.rows.length : Number(idx);
        if (
          !Number.isSafeInteger(index) ||
          index < 0 ||
          index > sheet.rows.length
        )
          return true;
        modal(
          idx === undefined ? "添加记录" : "编辑记录",
          sheet.cols
            .map(
              (c, i) =>
                "<label>" +
                E(c) +
                '<input maxlength="2000" name="c' +
                i +
                '" value="' +
                E(sheet.rows[index]?.[i] || "") +
                '"></label>',
            )
            .join(""),
          async (f) => {
            const row = sheet.cols.map((_, i) => String(f.get("c" + i)));
            if (!row.some((c) => c.trim())) throw Error("请至少填写一列");
            const rows = sheet.rows.slice();
            rows[index] = row;
            await cmd("doc.edit", {
              id: key,
              expectedRevision: doc.revision || 1,
              title: doc.title,
              body: sheetText(sheet.cols, rows, sheet.details),
            });
            tableView(
              S().docs.find((r) => r.id === key),
              { cols: sheet.cols, rows, details: sheet.details },
            );
          },
          "保存记录",
        );
        break;
      }
      case "files.work":
        if (!wk().some(w => w.id === id) && !(local() && S().repository?.id === id))
          throw Error("目录已不可用，请重新选择。");
        v.work = id;
        v.fq = "";
        v.dir = "";
        rememberLocation(v);
        v.tab = "files";
        v.selected = null;
        v.repoRows = null;
        v.repoError = "";
        render();
        if (isRepo()) await getRepo();
        break;
      case "files.grouping":
        v.grouped = !v.grouped;
        render();
        break;
      case "files.work-new":
        modal(
          "添加工作区",
          label("工作区名称", "title") + "<p>在 Daily 内组织资料。导入文件夹会保存副本，Git 仓库可另行绑定已提交快照。</p>",
          async (f) => {
            const key = await cmd("filedesk.workspace", {
              title: f.get("title"),
            });
            await act("files.work", key);
          },
          "添加",
        );
        break;
      case "files.work-tab":
        v.tab = id;
        render();
        break;
      case "files.memory":
        modal(
          "编辑工作区记忆",
          label("记忆", "text", w.memory || "", true),
          (f) =>
            cmd("filedesk.memory", {
              workspace: w.id,
              text: f.get("text"),
              previous: w.memory || "",
            }),
        );
        break;
      case "files.collapse":
      case "files.up":
        v.dir =
          op === "files.up" ? v.dir.split("/").slice(0, -1).join("/") : "";
        rememberLocation(v);
        v.fq = "";
        v.repoRows = null;
        render();
        if (isRepo()) await getRepo();
        break;
      case "files.search":
        v.tab = "files";
        render();
        document.getElementById("dfFileQuery")?.focus();
        break;
      case "files.new":
        modal(
          "新建",
          b(
            "files.file",
            "",
            "新建文件",
            I("docs") + " 新建文件",
            "df-navrow",
          ) +
            b(
              "files.folder",
              "",
              "新建文件夹",
              I("folder") + " 新建文件夹",
              "df-navrow",
            ) +
            b(
              "files.import",
              "",
              "导入文本文件夹",
              I("out") + " 导入文本文件夹副本",
              "df-navrow",
            ),
        );
        break;
      case "files.folder":
      case "files.file": {
        const file = op === "files.file";
        modal(
          file ? "新建文件" : "新建文件夹",
          label(file ? "文件名" : "文件夹名称", "name") +
            (file ? label("正文", "body", "", true) : ""),
          async (f) => {
            const path = [v.dir, f.get("name")].filter(Boolean).join("/");
            const key = await cmd(file ? "filedesk.file" : "filedesk.folder", {
              workspace: w.id,
              path,
              body: f.get("body"),
            });
            if (file) v.selected = { id: key, type: "doc" };
          },
          "创建",
        );
        break;
      }
      case "files.import": {
        const input = document.createElement("input");
        input.type = "file";
        input.webkitdirectory = true;
        input.multiple = true;
        const base = v.dir;
        input.onchange = async () => {
          try {
            const files = [...input.files];
            if (!files.length) return;
            await importTexts(files, sid, w.id, base);
            document.querySelector("#dialog")?.close();
          } catch (e) {
            toast(userError(e));
          }
        };
        input.click();
        break;
      }
      case "files.entry": {
        const e = entries().find((e) => id === e.type + ":" + e.id);
        if (!e) return true;
        if (e.type === "dir") {
          v.dir = e.path;
          rememberLocation(v);
          v.fq = "";
          v.repoRows = null;
          render();
          if (isRepo()) await getRepo();
        } else if (e.type === "repo") {
          v.selected = e;
          render();
          const p = new URLSearchParams({
              space: S().id,
              id: v.work,
              oid: e.id,
            }),
            r = await fetch("/api/workspace-snapshot?" + p),
            data = await r.json();
          if (v.selected !== e || v !== current()) return true;
          e.body = r.ok ? data.body : data.error;
          render();
        } else {
          v.selected = e;
          render();
        }
        break;
      }
    }
    return true;
  }
  function input(target) {
    const v = current();
    if (target.id === "dfLibraryQuery") {
      v.q = target.value;
      document.getElementById("dfResults").innerHTML = docsResults();
    } else if (target.id === "dfWorkQuery") {
      v.wq = target.value;
      document.getElementById("dfWorkRows").innerHTML = workspaceRows();
    } else if (target.id === "dfFileQuery") {
      v.fq = target.value;
      if (isRepo()) getRepo();
      else document.getElementById("dfTreeItems").innerHTML = visibleFiles();
    } else return false;
    return true;
  }
  return {
    clearViews() { views.clear(); repoSerial++; },
    side: (view) => (view === "docs" ? docsSide() : workspaceSide()),
    main: (view) => (view === "docs" ? docsMain() : workspaceMain()),
    act,
    input,
    reviewControls,
  };
}
