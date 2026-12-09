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
function sheetText(cols, rows) {
  const line = (row) => "| " + row.map(encodeCell).join(" | ") + " |";
  return [
    sheetMark,
    line(cols),
    line(cols.map(() => "---")),
    ...rows.map(line),
  ].join("\n");
}
function sheetData(body) {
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
  return {
    cols,
    rows: lines
      .slice(3)
      .filter((l) => l.startsWith("|"))
      .map(parse),
  };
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
  toast,
  sideHead,
}) {
  const views = new Map();
  const current = () => {
    const key = state().actorId + ":" + S().id;
    if (!views.has(key))
      views.set(key, {
        scope: "mine",
        cat: "recent",
        q: "",
        gallery: false,
        kind: "all",
        work: "default",
        wq: "",
        fq: "",
        dir: "",
        tab: "files",
        selected: null,
        grouped: false,
        repoRows: null,
      });
    return views.get(key);
  };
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
    toast("已导入 " + entries.length + " 个文件");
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
    ).catch((err) => toast(err.message));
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
  function libraryDocs() {
    const v = current(),
      actor = state().actorId,
      needle = v.q.trim().toLocaleLowerCase();
    return allDocs()
      .filter((d) => {
        const m = mark(d.id);
        if (Boolean(m.trash) !== (v.cat === "trash")) return false;
        if (v.kind !== "all" && kind(d) !== v.kind) return false;
        if (
          ![d.title, d.body].some((s) =>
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
                (p.active ? "在线" : "已撤回") +
                "</small>",
              "df-navrow",
            ),
          )
          .join("") || '<p class="df-note">暂无对外链接</p>'
      );
    }
    const ds = libraryDocs();
    return ds.length
      ? '<div class="df-records ' +
          (v.gallery ? "df-gallery" : "") +
          '">' +
          ds
            .map((d) => {
              const date = new Date(d.updated || d.created);
              return (
                '<article class="df-record">' +
                b(
                  "files.open",
                  d.id,
                  d.title,
                  '<span class="df-fileicon">' +
                    I(kind(d) === "table" ? "grid" : d.blob ? "clip" : "docs") +
                    '</span><span class="df-summary"><strong>' +
                    E(d.title) +
                    "</strong><small>" +
                    E(
                      (d.body || "")
                        .replace(sheetMark, "")
                        .replace(/\s+/g, " ")
                        .slice(0, 140),
                    ) +
                    "</small></span>",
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
          (v.q
            ? "没有匹配的文件"
            : v.cat === "recent"
              ? "最近打开的文件会出现在这里"
              : groupTitle() + "中暂无文件") +
          "</p>";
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
      b("files.filter", "", "筛选", I("settings") + " 筛选", "df-bordered") +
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
    const rows = wk().map((w) => ({ ...w, sub: "工作区 / " + w.name }));
    if (local() && r)
      rows.push({ ...r, sub: "Git · " + r.head.slice(0, 9), repo: true });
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
              E(w.name) +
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
            I("out") + " 从其他工具导入…",
            "df-navrow",
          )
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
      if (d.fileWorkspace === w.id || (w.id === "assistants" && d.task))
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
                  : "可以新建文件，或从电脑导入。",
            )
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
    if (sel.type === "doc" && !d) return empty("docs", "文件已不可用", "");
    return (
      "<header><h2>" +
      E(d?.title || sel.name) +
      "</h2>" +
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
    const memory = !repo && v.tab === "memory";
    return (
      '<section class="df-workspace"><div class="df-tree"><header><span class="df-pathicon">' +
      I("folder") +
      '</span><div class="df-summary"><h2>' +
      E(w.name) +
      "</h2><small>" +
      E(repo ? "Git · " + w.head.slice(0, 9) : "工作区 / " + w.name) +
      "</small></div>" +
      (!repo && writes() ? action("files.new", "新建", "plus") : "") +
      action("files.search", "搜索", "search") +
      '</header><div class="df-tabs">' +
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
    const seq = ++repoSerial;
    const id = v.work;
    if (!isRepo()) return;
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
      v.repoError = e.message;
      v.repoRows = null;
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
            (writes() ? "<th>操作</th>" : "") +
            "</tr></thead><tbody>" +
            records
              .map(
                ([idx, r]) =>
                  "<tr>" +
                  cols
                    .map((_, i) => "<td>" + E(r[i] || "") + "</td>")
                    .join("") +
                  (writes()
                    ? "<td>" +
                      b(
                        "files.edit-row",
                        d.id + ":" + idx,
                        "编辑记录 " + (idx + 1),
                        "编辑",
                        "df-help",
                      ) +
                      "</td>"
                    : "") +
                  "</tr>",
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
  async function act(op, id = "") {
    if (!op.startsWith("files.")) return false;
    const v = current(),
      d = S().docs.find((x) => x.id === id),
      w = work(),
      sid = S().id;
    switch (op) {
      case "files.help":
        modal(
          "资料库怎么用",
          "<p>新建文档、记录表格或上传文件。打开文件可以查看正文与版本，在文件操作中收藏、分组或移入个人回收站。</p>",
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
      case "files.filter":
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
            "</select></label>",
          (f) => {
            v.kind = f.get("type");
          },
          "应用筛选",
        );
        break;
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
        await cmd("filedesk.personal", { id, action: "opened" });
        if (S().id !== sid) return true;
        const fresh = S().docs.find((row) => row.id === id);
        if (!fresh) return true;
        const sheet = sheetData(fresh.body);
        if (sheet) tableView(fresh, sheet);
        else openDoc(id);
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
              body: sheetText(sheet.cols, rows),
            });
            tableView(
              S().docs.find((r) => r.id === key),
              { cols: sheet.cols, rows },
            );
          },
          "保存记录",
        );
        break;
      }
      case "files.work":
        v.work = id;
        v.fq = "";
        v.dir = "";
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
          label("工作区名称", "title"),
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
              I("out") + " 导入文本文件夹",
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
            toast(e.message);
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
    side: (view) => (view === "docs" ? docsSide() : workspaceSide()),
    main: (view) => (view === "docs" ? docsMain() : workspaceMain()),
    act,
    input,
  };
}
