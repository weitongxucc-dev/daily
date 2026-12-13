import { teamStatus } from "./team-plans.js";
import { portrait } from "./bot-portrait.js";
import { deliveryPage } from "./delivery-pages.js";

export const places = [
  ["chat", "消息"],
  ["tasks", "会话"],
  ["docs", "资料库"],
  ["members", "成员"],
  ["items", "事项"],
  ["plugins", "插件"],
  ["workspace", "工作区"],
  ["automation", "自动化"],
  ["loops", "问题闭环"],
  ["graph", "企业图谱"],
];

export const glyphs = {
  monitor: "M3 4h18v13H3z M12 17v4 M8 21h8",
  chat: "M21 11.4a9 9 0 0 1-9.2 9.3c-1.6 0-3-.3-4.3-.9l-5 1.2 1.3-4.6a9.2 9.2 0 1 1 17.2-5z",
  tasks: "M4 4h16v16H4z M7 8h10 M7 12h5 M8 16h1 M13 16h1",
  loops: "M20 9a8 8 0 0 0-14-3L3 9m0-5v5h5 M4 15a8 8 0 0 0 14 3l3-3m0 5v-5h-5",
  graph: "M12 6v5m-6 6v-6h12v6 M9 2h6v4H9z M3 17h6v4H3z M15 17h6v4h-6z",
  members:
    "M3 20v-2c0-4 12-4 12 0v2 M9 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 1 1 0-7 M16 4a3.5 3.5 0 0 1 0 7 M17 14q5 0 5 5",
  items: "M3 4h5v5H3z M12 7h9 M3 16l2 2 4-5 M12 16h9",
  plugins:
    "M9 4h3a3 3 0 1 1 5 0h3v5a3 3 0 1 0 0 5v6h-5a3 3 0 1 0-5 0H4v-6a3 3 0 1 0 0-5V4z",
  workspace:
    "M10 19H3V4h7l2 3h8v4 M10 11a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M12 13v7 M13 13l5 3 M18 16a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  automation: "M12 3a9 9 0 1 0 .01 0 M12 7v5l4 2",
  more: "M4 12h.2 M12 12h.2 M20 12h.2",
  bot: "M5 8h14q2 0 2 3v7q0 2-2 2H5q-2 0-2-2v-7q0-3 2-3z M12 4v4 M8 12v3 M16 12v3 M1 12v4 M23 12v4",
  network: "M10 3h4v4h-4z M12 7v3l-7 5 M12 10l7 5 M2 16h6v5H2z M16 16h6v5h-6z",
  compass: "M12 2a10 10 0 1 0 .01 0 M15.6 8.4l-2 5.2-5.2 2 2-5.2z",
  meter: "M3 19a10 10 0 1 1 18 0 M12 16l5-6",
  collapse: "M3 5h18v14H3z M9 5v14 M16 9l-3 3 3 3",
  inbox: "M3 13l3-8h12l3 8v6H3z M3 13h5l2 3h4l2-3h5",
  smile: "M12 3a9 9 0 1 0 .01 0 M8 10h.1 M16 10h.1 M8 14q4 5 8 0",
  image: "M3 4h18v16H3z M3 18l5-5 3 3 5-7 5 7 M7 8h.2",
};

export function createShell({
  settingsModal,
  sizeChoices,
  S,
  state,
  icon,
  ib,
  esc,
  button,
  modal,
  render,
  go,
  room,
  task,
  messageView,
  readerPrefs,
  unreadCount,
  roomThreads,
  statusName,
  run,
}) {
  const drawer = new Map();
  const addressBook = new Map();
  const selectedPreview = new Map();
  const search = new Map();
  const folded = new Set();
  const openTabs = new Map();
  const q = (key) => search.get(S().id + key) || "";
  const picked = (view) =>
    drawer.has(view)
      ? drawer.get(view)
      : view === "tasks" ? "messages" : "";
  const sideHead = (title, actions = "") =>
    '<header class="desk-sidehead"><div><h2>' +
    esc(title) +
    '</h2><small><i class="led"></i>本机</small></div><div>' +
    actions +
    ib("collapse", "收起列表", "sidebar") +
    "</div></header>";
  const queryBox = (key, label) =>
    '<label class="desk-query">' +
    icon("search") +
    '<input type="search" id="desk-' +
    key +
    '" data-desk-query="' +
    key +
    '" value="' +
    esc(q(key)) +
    '" aria-label="' +
    esc(label) +
    '" placeholder="' +
    esc(label) +
    '"></label>';
  function face(name, id) {
    const profile = S().assistants.find(a => id ? a.id === id : a.name === name);
    return portrait(profile || { name });
  }
  function rooms(roomsList, selected) {
    return roomsList
      .map((c) => {
        const m = c.messages.at(-1);
        const original = c.team && m && !m.withdrawn &&
          (m.teamRun ? m : m.reply && c.messages.find(row => row.id === m.reply && !row.withdrawn));
        const taskId = m && !m.withdrawn && (m.relatedTask || m.task);
        const current = taskId && S().tasks.find(t => t.channel === c.id && t.id === taskId);
        const draft = m?.artifact && !m.withdrawn && S().docs.find(d => d.id === m.artifact && !d.deletedAt);
        const preview = current?.status === "waiting" ? "待答复 · " + (current.question?.text || "需要确认") :
          current?.status === "running" ? "处理中 · " + current.title :
          current?.status === "queued" ? "排队中 · " + current.title :
          draft?.body?.slice(0,140).replace(/^#+\s*/,"").replace(/\s+/g," ");
        const desc = original?.teamRun && (m === original || m.relatedTask)
          ? teamStatus(original.teamRun.status) + " · " + original.body
          : preview || m?.body ||
            S().assistants.find((a) => a.id === c.assistantId)?.role ||
            (c.team ? "协作群 · " + c.team.assistants.length + " 位助手" : "频道");
        return (
          '<button class="desk-room room ' +
          (c.id === selected ? "selected" : "") +
          '" data-act="room" data-id="' +
          esc(c.id) +
          '">' +
          (c.assistantId
            ? face(c.name, c.assistantId)
            : '<span class="room-hash">' + icon(c.team ? "members" : "hash") + "</span>") +
          "<span><b>" +
          esc(c.name) +
          "</b><small>" +
          esc(desc) +
          "</small></span>" +
          (m
            ? "<time>" +
              esc(
                new Date(m.at).toLocaleTimeString("zh-CN", {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              ) +
              "</time>"
            : "") +
          "</button>"
        );
      })
      .join("");
  }
  function chatSide() {
    const v = messageView(),
      reader = state().actorId || "owner";
    const match = q("chat").toLowerCase();
    const filtered = S()
      .channels.filter((c) => {
        const pref = readerPrefs(c, reader);
        return (
          !!pref.archived === (v.filter === "archive") &&
          (v.filter !== "dm" || c.assistantId) &&
          (v.filter !== "group" || c.team) &&
          (v.filter !== "channel" || !c.assistantId) &&
          (v.filter !== "unread" || unreadCount(c, reader) > 0) &&
          [c.name, ...c.messages.map((m) => m.body)].some((x) =>
            x?.toLowerCase().includes(match),
          )
        );
      })
      .sort(
        (a, b) =>
          Number(!!readerPrefs(b, reader).pinned) -
            Number(!!readerPrefs(a, reader).pinned) ||
          (b.messages.at(-1)?.at || "").localeCompare(
            a.messages.at(-1)?.at || "",
          ),
      );
    const topics = v.page === "topics";
    const tabs = [
      ["all", "全部"],
      ["dm", "私信"],
      ["group", "群聊"],
      ["topics", "话题"],
    ]
      .map(([k, n]) =>
        button(
          n,
          "desk.chatFilter",
          k,
          "desk-tab " +
            ((topics ? k === "topics" : v.filter === k) ? "active" : ""),
        ),
      )
      .join("");
    const threadRows = topics
      ? filtered
          .flatMap((c) =>
            [...roomThreads(c).threads]
              .filter(([, rows]) => rows.length > 1)
              .map(([root, rows]) =>
                button(
                  esc(rows[0].body.slice(0, 48)) +
                    "<small>" +
                    esc(c.name) +
                    " · " +
                    (rows.length - 1) +
                    " 条回复</small>",
                  "desk.topic",
                  c.id + ":" + root,
                  "desk-side-row",
                ),
              ),
          )
          .join("")
      : "";
    return (
      sideHead("消息", ib("plus", "发起聊天", "desk.newChat")) +
      queryBox("chat", "搜索消息") +
      (state().actorRole !== "viewer" ? '<div class="chat-start">' +
        button(icon("agents") + " 找助手", "assistant-open", "", "btn") +
        button(icon("members") + " 新建协作群", "crew-create", "", "btn") + '</div>' : "") +
      '<div class="desk-tabs">' +
      tabs +
      ib("more", "消息列表选项", "desk.chatMenu") +
      '</div><div class="desk-rooms">' +
      (topics ? threadRows : filtered.length ? rooms(filtered, room().id)
        : '<p class="chat-no-match">' + (match ? "没有匹配的对话" : v.filter === "group" ? "还没有群聊。新建协作群，邀请助手一起完成一件事。" : "这里暂时没有对话") + '</p>') +
      "</div>"
    );
  }
  function sessionsSide() {
    const match = q("session").toLowerCase();
    const rows = S()
      .tasks.filter(
        (t) =>
          t.status !== "archived" &&
          [t.title, t.repository?.name, t.externalSession?.cwd].some((x) =>
            x?.toLowerCase().includes(match),
          ),
      )
      .sort((a, b) => b.updated.localeCompare(a.updated));
    const line = (t) =>
      button(
        esc(t.title) + "<small>" +
          (t.externalSession ? "已导入" + (t.status === "ready" ? "" : " · ") : "") +
          (t.externalSession && t.status === "ready" ? "" : esc(statusName[t.status])) + "</small>",
        "task",
        t.id,
        "desk-taskline " + (task()?.id === t.id ? "selected" : ""),
      );
    const group = (id, name, content) =>
      "<section>" +
      button(
        icon(folded.has(id) ? "arrow" : "down") + esc(name),
        "desk.fold",
        id,
        "desk-group-toggle",
      ) +
      (folded.has(id) ? "" : content) +
      "</section>";
    const repos = new Map();
    for (const t of rows) {
      const k = t.externalSession?.cwd || t.repository?.name || "Default-Workspace";
      if (!repos.has(k)) repos.set(k, []);
      repos.get(k).push(t);
    }
    if (!repos.size) repos.set(S().repository?.name || "Default-Workspace", []);
    const recents = folded.has("allRecent") ? rows : rows.slice(0, 3);
    return (
      sideHead(
        "会话",
        ib("settings", "筛选会话", "session-filters") +
          ib("plus", "新会话", "assign"),
      ) +
      queryBox("session", "搜索会话和工作区 · Ctrl+K 去任何地方") +
      '<div class="desk-session-index">' +
      group(
        "recent",
        "最近",
        recents.map(line).join("") +
          (rows.length > 3
            ? button(
                folded.has("allRecent")
                  ? "收起"
                  : "＋ 还有 " + (rows.length - 3) + " 个",
                "desk.fold",
                "allRecent",
                "textbtn",
              )
            : ""),
      ) +
      group(
        "repos",
        "工作区",
        [...repos]
          .map(([k, v]) =>
            group(
              "repo-" + k,
              k,
              v.map(line).join("") ||
                '<small class="side-empty">无会话</small>',
            ),
          )
          .join(""),
      ) +
      "</div>" +
      (state().localClient
        ? '<div class="desk-discovery">' +
          button("扫描并导入本机对话", "discovery.open") + "</div>"
        : "")
    );
  }
  function left(view) {
    return (
      '<button class="mark" data-act="spaces" aria-label="切换工作空间" aria-haspopup="dialog" aria-expanded="false" title="切换工作空间">' +
      icon("monitor") +
      '</button><div class="railitems">' +
      places
        .map(
          ([k, n]) =>
            '<button class="railitem ' +
            (view === k ? "on" : "") +
            '" aria-label="' +
            n +
            '" title="' +
            n +
            '" data-act="tab" data-id="' +
            k +
            '">' +
            icon(k) + "<small>" + n + "</small></button>",
        )
        .join("") +
      ib("more", "更多", "desk.more") +
      '</div><div class="railfoot">' +
      ib("settings", "工作空间设置", "settings") +
      button(
        esc((state().actorName || "我").slice(0, 1)),
        "settings",
        "",
        "me",
      ) +
      "</div>"
    );
  }
  function right(view) {
    const active = picked(view);
    const toggle = (key, label, glyph) =>
      '<button class="iconbtn ' +
      (active === key ? "on" : "") +
      '" aria-label="' +
      label +
      '" aria-pressed="' +
      (active === key) +
      '" title="' +
      label +
      '" data-act="desk.drawer" data-id="' +
      key +
      '">' +
      icon(glyph) +
      "</button>";
    return (
      (view === "tasks"
        ? toggle("messages", "消息侧栏", "chat")
        : toggle("activity", "助手事项", "bot")) +
      toggle("overview", "全景", "network") +
      (task() ? toggle("files", "文件和交付物", "folder") : "") +
      "<hr>" +
      toggle("browser", "浏览器", "compass") +
      "<hr>" +
      ib("grid", "应用与发布", "desk.apps") +
      '<div class="dockfoot">' +
      ib("meter", "用量", "usage.open") +
      ib("settings", "外观", "desk.theme") +
      ib("panel", "切换列表", "sidebar") +
      "</div>"
    );
  }
  function deliveryPreview(t) {
    if (!t) return "";
    const docs = new Map(S().docs.filter((d) => d.task === t.id).map((d) => [d.id, d]));
    const choices = [...t.versions].reverse().flatMap((id) => {
      const d = docs.get(id);
      return (d?.files || []).flatMap((file, i) =>
        /\.html?$/i.test(file.path) && typeof file.text === "string"
          ? [{ id: id + ":" + i, docId: id, file, version: d.version }] : [])
        .sort((a, b) => Number(/(^|\/)index\.html?$/i.test(b.file.path)) - Number(/(^|\/)index\.html?$/i.test(a.file.path)));
    });
    if (!choices.length) return '<p class="dock-browser">本次会话还没有交付 HTML 网页。</p>';
    const pick = choices.find((v) => v.id === selectedPreview.get(t.id)) || choices[0];
    const canObserve = state().actorRole !== "viewer" &&
      deliveryPage(S(), t.id, pick.docId, pick.version, pick.file.path)?.shared;
    // A closed allowlist excludes links, forms, resources, CSS, event attributes and scripts.
    // On older browsers show the literal source, without parsing the submitted markup.
    const content = document.createElement("div");
    const supported = typeof content.setHTML === "function";
    if (supported) {
      content.setHTML(pick.file.text, { sanitizer: {
        elements: "main header footer nav section article aside div span h1 h2 h3 h4 h5 h6 p br hr blockquote pre code ul ol li dl dt dd table caption thead tbody tfoot tr th td b i strong em small sub sup mark figure figcaption".split(" "),
        attributes: [], replaceWithChildrenElements: ["a", "button", "label"],
      } });
    }
    const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'">' +
      '<body>' + (supported ? content.innerHTML : '<pre>' + esc(pick.file.text) + '</pre>') + '</body></html>';
    return '<section class="dock-browser"><label>交付网页<select aria-label="交付网页" id="deskPreviewFile">' +
      choices.map((v) => '<option value="' + esc(v.id) + '"' + (v.id === pick.id ? ' selected' : '') +
        '>第 ' + esc(v.version) + ' 稿 · ' + esc(v.file.path) + '</option>').join("") +
      '</select></label><small>' + (supported ? '静态预览仅显示正文、表格和排版结构。' : '当前浏览器显示网页源码。') +
      '</small>' + (canObserve ? button("登记验收观察", "fde.observePage", pick.id) : "") +
      '<iframe title="交付网页预览" sandbox="" referrerpolicy="no-referrer" srcdoc="' + esc(html) + '"></iframe></section>';
  }
  async function openDeliveryPage(entry) {
    const page = deliveryPage(S(), entry.sourceTaskId, entry.sourceDocId, entry.sourceRevision, entry.pagePath);
    if (!page?.shared) throw Error("引用的交付网页当前不可用");
    selectedPreview.set(entry.sourceTaskId, entry.sourceDocId + ":" + page.index);
    drawer.set("tasks", "browser");
    await run("task", entry.sourceTaskId);
    document.body.classList.toggle("inspectopen", innerWidth <= 1100);
  }
  const browser = window.dailyDesktopKeys?.browse;
  let browsing = "", webInfo = {}, currentSlot;
  function fitWeb() {
    if (!browsing) return;
    const box = currentSlot?.getBoundingClientRect();
    const hide = !box?.width || document.querySelector("dialog[open],#messageMenu:not([hidden]),#shell[data-reading]");
    browser("layout", hide ? null : { x:box.x,y:box.y,width:box.width,height:box.height });
  }
  const resizeWeb = new ResizeObserver(fitWeb);
  function syncWeb() {
    const slot = document.getElementById("webSlot");
    if (slot !== currentSlot) {
      resizeWeb.disconnect();
      currentSlot = slot;
      if (slot) resizeWeb.observe(slot);
    }
    if (browsing && (!slot || browsing !== S().id)) {
      browsing = "";
      webInfo = {};
      browser("close");
    }
    if (!browsing) return;
    const address = document.getElementById("browserAddress");
    if (address && document.activeElement !== address && webInfo.url) address.value = webInfo.url;
    const status = document.getElementById("webStatus");
    if (status) status.textContent = webInfo.error ? "网页加载失败，请检查地址或网络" : webInfo.loading ? "正在打开…" : "";
    for (const key of ["back","forward"]) {
      const btn = document.querySelector('[data-web="'+key+'"]');
      if (btn) btn.disabled = !webInfo[key];
    }
    fitWeb();
  }
  if (browser) {
    window.dailyDesktopKeys.onBrowser(value => { webInfo=value; syncWeb(); });
    const observer = new MutationObserver(syncWeb);
    observer.observe(document.getElementById("inspect"),{childList:true});
    observer.observe(document.getElementById("shell"),{attributes:true,attributeFilter:["data-reading"]});
    observer.observe(document.getElementById("dialog"),{attributes:true,attributeFilter:["open"]});
    document.addEventListener("click",event=>{
      if (event.target.closest("[data-external-web]")) {
        const form = document.getElementById("deskBrowserForm");
        const submit = document.createElement("button");
        submit.type = "submit";
        submit.hidden = true;
        submit.value = "system";
        form.append(submit);
        form.requestSubmit(submit);
        submit.remove();
        return;
      }
      const button = event.target.closest("[data-web]");
      if (button) browser(button.dataset.web);
      const link = event.target.closest('a[target="deskBrowser"]');
      if (link && !link.dataset.external) {
        event.preventDefault();
        const field = document.getElementById("browserAddress");
        if (field) { field.value=link.href; field.form.requestSubmit(); }
      }
      requestAnimationFrame(fitWeb);
    });
    window.addEventListener("resize",fitWeb);
    window.addEventListener("keydown",()=>requestAnimationFrame(fitWeb));
    window.addEventListener("scroll",fitWeb,true);
  }
  function panel(view) {
    const key = picked(view);
    const title = {
      activity: "全部助手事项",
      messages: "消息",
      overview: "全景",
      files: "文件和交付物",
      browser: "浏览器",
    }[key];
    if (!title) return "";
    const header =
      '<div class="inspecthead"><b>' +
      title +
      "</b>" +
      ib("close", "关闭侧栏", "desk.drawer", key) +
      "</div>";
    if (key === "browser") {
      const saved = addressBook.get(S().id) || { address: "", history: [] };
      return (
        header +
        (browsing === S().id ? "" : view === "tasks" ? deliveryPreview(task()) : "") +
        (browser ? '<div class="web-navigation"><button type="button" data-web="back" aria-label="后退" disabled>←</button>' +
         '<button type="button" data-web="forward" aria-label="前进" disabled>→</button>' +
         '<button type="button" data-web="reload" aria-label="重新加载">↻</button><span role="status" id="webStatus"></span><button type="button" data-external-web="" aria-label="在系统浏览器打开" title="在系统浏览器打开">↗</button></div>' : "") +
        '<form class="dock-browser" id="deskBrowserForm"><label>网址<input id="browserAddress" type="url" placeholder="https://" required value="' +
        esc(saved.address) +
        '"></label><button class="btn primary">' + (browser ? "打开" : "在系统浏览器打开") + '</button></form>' +
        (browsing === S().id ? '<div id="webSlot"></div>' : saved.history
          .map(
            (url) =>
              '<a class="desk-side-row" target="deskBrowser" rel="noopener noreferrer" href="' +
              esc(url) +
              '">' +
              esc(url) +
              "</a>",
          )
          .join(""))
      );
    }
    if (key === "files") return header + '<div id="reviewDockSlot"></div>';
    if (key === "messages")
      return (
        header +
        rooms(
          S().channels.filter((c) => c.assistantId),
          "",
        )
      );
    if (key === "overview")
      return (
        header +
        S()
          .assistants.map(
            (a) =>
              '<section class="desk-ig"><b>' +
              face(a.name, a.id) +
              esc(a.name) +
              "</b>" +
              S()
                .tasks.filter(
                  (t) => t.assistant === a.id && t.status !== "archived",
                )
                .map((t) => button(esc(t.title), "task", t.id, "desk-side-row"))
                .join("") +
              "</section>",
          )
          .join("")
      );
    const shown = new Set();
    const rows = [];
    const query = q("activity").toLowerCase();
    for (const t of S().tasks) {
      if (t.status === "archived") continue;
      if (!t.teamOrigin) {
        if (t.title.toLowerCase().includes(query))
          rows.push({ title:t.title, status:statusName[t.status], action:"task", id:t.id });
        continue;
      }
      if (shown.has(t.teamOrigin)) continue;
      const group = S().channels.find(c => c.id === t.channel);
      const origin = group?.messages.find(m => m.id === t.teamOrigin);
      if (!origin?.teamRun || origin.withdrawn) continue;
      const title = group.name + " · " + origin.body;
      if (!title.toLowerCase().includes(query) && !t.title.toLowerCase().includes(query)) continue;
      shown.add(t.teamOrigin);
      const summary = group.messages.find(m => m.reply === origin.id && m.teamSummary && !m.withdrawn);
      rows.push({ title:title.slice(0, 90), status:teamStatus(origin.teamRun.status),
        action:"found", id:group.id + ":" + (summary || origin).id });
    }
    return (
      header +
      queryBox("activity", "搜索助手事项") +
      (rows.length
        ? rows
            .map((t) =>
              button(
                esc(t.title) +
                  "<small>" +
                  esc(t.status) +
                  "</small>",
                t.action,
                t.id,
                "desk-side-row",
              ),
            )
            .join("")
        : '<div class="desk-ig"><b>' +
          (q("activity") ? "没有匹配的事项" : "还没有交给助手的活") +
          "</b><p>在任何对话里请助手办一件事，它就会出现在这里。点开能看到它的会话和讨论。</p></div>")
    );
  }
  function tabstrip(t) {
    let ids = openTabs.get(S().id) || [];
    ids = ids.filter((id) => S().tasks.some((x) => x.id === id));
    if (!ids.includes(t.id)) ids.push(t.id);
    openTabs.set(S().id, ids);
    return (
      '<div class="session-strip">' +
      icon("folder") +
      "<small>" +
      esc(t.repository?.name || "工作区") +
      "</small>" +
      ids
        .map((id) =>
          button(
            esc(S().tasks.find((x) => x.id === id)?.title),
            "task",
            id,
            "session-tab " + (id === t.id ? "active" : ""),
          ),
        )
        .join("") +
      ib("plus", "新建标签页", "assign") +
      ib("close", "关闭当前标签页", "desk.closeTab", t.id) +
      "</div>"
    );
  }
  async function act(name, id, view) {
    switch (name) {
      case "desk.closeTab": {
        const ids = openTabs.get(S().id).filter((x) => x !== id);
        openTabs.set(S().id, ids);
        if (ids.length) await run("task", ids.at(-1));
        else go("tasks");
        return;
      }
      case "desk.fold":
        if (folded.has(id)) folded.delete(id);
        else folded.add(id);
        break;
      case "desk.drawer":
        messageView().thread = null;
        drawer.set(view, picked(view) === id ? "" : id);
        document.body.classList.toggle(
          "inspectopen",
          !!picked(view) && innerWidth <= 1100,
        );
        break;
      case "desk.topic": {
        const [roomId, mid] = id.split(":");
        await run("room", roomId);
        return run("thread", mid);
      }
      case "desk.chatFilter":
        messageView().thread = null;
        messageView().filter = id === "topics" ? "all" : id;
        messageView().page = id === "topics" ? "topics" : "room";
        break;
      case "desk.chatMenu":
        return modal(
          "消息列表选项",
          button("收件箱", "mail.page", "inbox") +
            button("收藏", "mail.page", "saved") +
            [
              ["channel", "频道"],
              ["unread", "未读"],
              ["archive", "已归档"],
            ]
              .map(([k, v]) => button(v, "desk.chatFilter", k))
              .join(""),
        );
      case "desk.newChat":
        return modal(
          "发起聊天",
          (state().actorRole !== "viewer" ? button("新建协作群", "crew-create", "", "btn primary") : "") +
          rooms(S().channels, "") + button("新建频道", "channel"),
        );
      case "desk.more":
        return modal(
          "更多",
          button("发布", "tab", "globe") +
            button("全局搜索", "search") +
            button("空间设置", "settings"),
        );
      case "desk.apps":
        return modal(
          "应用",
          button("发布控制台", "tab", "globe") +
            button("插件", "tab", "plugins"),
        );
      case "desk.theme":
        return settingsModal(
          "外观",
          sizeChoices() + '<p>主题</p>' + ["light", "dark", "auto"]
            .map((v, i) =>
              button(["浅色", "深色", "跟随系统"][i], "desk.color", v),
            )
            .join(""),
        );
      case "desk.color":
        localStorage.theme = id;
        document.documentElement.dataset.theme = id;
        break;
    }
    if (document.querySelector("#dialog").open)
      document.querySelector("#dialog").close();
    render();
  }
  document.addEventListener("submit", (event) => {
    if (event.target.id !== "deskBrowserForm") return;
    event.preventDefault();
    const box = event.target.querySelector("input");
    let url;
    try {
      url = new URL(box.value);
    } catch {
      return;
    }
    if (url.protocol !== "https:" || url.username || url.password) {
      box.setCustomValidity("请输入不含账号密码的 HTTPS 网址");
      box.reportValidity();
      return;
    }
    const history = addressBook.get(S().id)?.history || [];
    addressBook.set(S().id, {
      address: url.href,
      history: [url.href, ...history.filter((a) => a !== url.href)].slice(
        0,
        10,
      ),
    });
    if (browser && event.submitter?.value !== "system") {
      browsing = S().id;
      webInfo = {url:url.href,loading:true};
      browser("open",url.href).catch(()=>{webInfo={error:true}; syncWeb();});
      render();
      syncWeb();
      return;
    }
    const link = document.createElement("a");
    link.href = url.href;
    link.dataset.external = "true";
    link.target = "deskBrowser";
    link.rel = "noopener noreferrer";
    link.click();
    render();
  });
  function input(target) {
    if (target.id === "deskPreviewFile" && task()) {
      selectedPreview.set(task().id, target.value);
      render();
      document.getElementById("deskPreviewFile")?.focus();
      return;
    }
    if (target.id === "browserAddress") {
      target.setCustomValidity("");
      addressBook.set(S().id, {
        address: target.value,
        history: addressBook.get(S().id)?.history || [],
      });
      return;
    }
    if (!target.dataset.deskQuery) return;
    search.set(S().id + target.dataset.deskQuery, target.value);
    render();
  }
  return {
    openDeliveryPage,
    picked,
    sideHead,
    chatSide,
    sessionsSide,
    left,
    right,
    panel,
    tabstrip,
    act,
    input,
    face,
  };
}
