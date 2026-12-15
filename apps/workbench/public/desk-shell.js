import { teamStatus } from "./team-plans.js";
import { portrait } from "./bot-portrait.js";
import { deliveryPage } from "./delivery-pages.js";
import { createWebSourcePane } from "./web-source-pane.js";

export const places = [
  ["chat", "消息"],
  ["members", "成员"],
  ["docs", "资料库"],
  ["tasks", "会话"],
  ["items", "事项"],
  ["plugins", "插件"],
  ["workspace", "工作区"],
  ["automation", "自动化"],
  ["loops", "问题闭环"],
  ["graph", "企业图谱"],
];

const fieldPlaces = new Set(["loops", "graph"]);

export const glyphs = {
  appearance: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20 M12 2v20 M15 5v14 M18 7v10",
  overview: "M3 3h8v8H3z M15 3h6v5h-6z M3 15h8v6H3z M15 12h6v9h-6z",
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
  workspaceView,
  readerPrefs,
  unreadCount,
  roomThreads,
  statusName,
  run,
}) {
  const drawer = new Map();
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
    '</h2><small class="space-title"><i class="led"></i>' + esc(S().name) + '</small></div><div>' +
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
      const k = t.externalSession?.cwd || t.repository?.name || "默认工作区";
      if (!repos.has(k)) repos.set(k, []);
      repos.get(k).push(t);
    }
    if (!repos.size) repos.set(S().repository?.name || "默认工作区", []);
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
  const fieldData = () => Boolean(S().loops?.length || S().enterpriseGraph?.nodes?.length ||
    S().enterpriseGraph?.edges?.length || S().pendingProposals?.length ||
    S().assistants.some(assistant => assistant.fieldActions?.length));
  const managesFieldNavigation = () => ["owner", "admin"].includes(state().actorRole);
  const fieldNavigation = () => fieldData() || (managesFieldNavigation() && workspaceView().get("field-navigation"));
  function left(view) {
    return (
      '<button class="mark" data-act="spaces" aria-label="切换工作空间" aria-haspopup="dialog" aria-expanded="false" title="切换工作空间">' +
      icon("monitor") + '<small class="rail-space">' + esc(S().name) + '</small>' +
      '</button>' + button("工具", "quick-tools", "", "rail-tools") + '<div class="railitems">' +
      places
        .filter(([key]) => !fieldPlaces.has(key) || key === view || fieldNavigation())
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
        "my-settings",
        "",
        "me",
      ) +
      "</div>"
    );
  }
  function right(view) {
    const active = view === "chat" && messageView().thread ? "" : picked(view);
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
      toggle("overview", "全景", "overview") +
      (task() ? toggle("files", "文件和交付物", "folder") : "") +
      "<hr>" +
      toggle("browser", "浏览器", "compass") +
      "<hr>" +
      ib("grid", "应用与发布", "desk.apps") +
      '<div class="dockfoot">' +
      ib("meter", "用量", "usage.open") +
      ib("appearance", "外观", "desk.theme") +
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
    return '<section class="dock-browser"><label>静态 HTML 交付稿<select aria-label="交付网页" id="deskPreviewFile">' +
      choices.map((v) => '<option value="' + esc(v.id) + '"' + (v.id === pick.id ? ' selected' : '') +
        '>第 ' + esc(v.version) + ' 稿 · ' + esc(v.file.path) + '</option>').join("") +
      '</select></label>' + button("在右栏打开 HTML", "reader.html", pick.id + ":" + pick.version) +
      (canObserve ? button("登记验收观察", "fde.observePage", pick.id) : "") + '</section>';
  }
  async function openDeliveryPage(entry) {
    const page = deliveryPage(S(), entry.sourceTaskId, entry.sourceDocId, entry.sourceRevision, entry.pagePath);
    if (!page?.shared) throw Error("引用的交付网页当前不可用");
    selectedPreview.set(entry.sourceTaskId, entry.sourceDocId + ":" + page.index);
    drawer.set("tasks", "browser");
    await run("task", entry.sourceTaskId);
    await run("reader.html", entry.sourceDocId + ":" + page.index + ":" + entry.sourceRevision);
  }
  const webPane = createWebSourcePane({
    bridge: window.dailyDesktopKeys,
    identity: () => {
      const actor = state();
      return actor && [S().id, actor.actorId || "owner", actor.actorRole || "owner"].join(":");
    },
    context: () => {
      if (document.getElementById("shell").dataset.place !== "chat" || messageView().page !== "room") return;
      const current = room();
      if (!current) return;
      const root = id => current.messages.find(item => item.id === id && !item.withdrawn && !item.deleted);
      const thread = messageView().thread, source = root(thread)?.body;
      return { room: current.id, roomName: current.name, thread, hasRoot: id => Boolean(root(id)),
        title: thread ? (source || "当前话题").replace(/\s+/g, " ").slice(0, 60) : "" };
    },
    reveal: () => {
      const view = document.getElementById("shell").dataset.place;
      if (!view) return;
      messageView().thread = null;
      drawer.set(view, "browser");
      document.body.classList.toggle("inspectopen", innerWidth <= 1100);
      render();
    },
    esc,
  });
  function panel(view) {
    webPane.prepare();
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
    if (key === "browser") return header + (view === "tasks" ? deliveryPreview(task()) : "") + webPane.markup();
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
      case "desk.drawer": {
        const paneVisible = !(view === "chat" && messageView().thread) && picked(view) === id;
        if (id === "browser" && !paneVisible) webPane.rememberTopic();
        messageView().thread = null;
        drawer.set(view, paneVisible ? "" : id);
        document.body.classList.toggle(
          "inspectopen",
          !!picked(view) && innerWidth <= 1100,
        );
        break;
      }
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
            button("空间设置", "settings") +
            (managesFieldNavigation() && !fieldData()
              ? button(fieldNavigation() ? "隐藏现场工具" : "显示现场工具", "desk.fieldNavigation") : ""),
        );
      case "desk.fieldNavigation":
        if (!managesFieldNavigation() || fieldData()) return;
        if (fieldNavigation()) workspaceView().delete("field-navigation");
        else workspaceView().set("field-navigation", true);
        break;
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
  function input(target) {
    if (target.id === "deskPreviewFile" && task()) {
      selectedPreview.set(task().id, target.value);
      render();
      document.getElementById("deskPreviewFile")?.focus();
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
