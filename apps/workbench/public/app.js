import { userError, uncertain } from "./user-error.js";
import { documentIdentity, revisionOf } from "./document-identity.js";
import { writingReview } from "./writing-review.js";
import { deliveryFiles, deliveryVersions, incomingDelivery } from "./chat-deliveries.js";
import { editDraft, readerEditTarget } from "./draft-editor.js";
import { engineIdentity, identityMark } from "./model-identity.js";
import { mountUpload } from "./upload-reader.js";
import { documentTitle, openFileReader, readerHtml, readerVersion } from "./document-reader.js";
import { documentPresentation, documentTarget, fileName } from "./document-target.js";
import { messageTools } from "./message-tools.js";
import { plainReceipt } from "./messages.js";
import { announceChatPhases, chatActivity } from "./chat-activity.js";
import { notepadCheck } from "./notepad-check.js";
import { webSourceUI } from "./web-source-ui.js";
import { runningPreviewUI } from "./running-preview-ui.js";
import { refreshTraceWaits, traceKey, traceSelection } from "./chat-trace.js";
import { captureReading, restoreReading, returnToLatest, paintLiveReplies } from "./chat-scroll.js";
import { createChatModelPicker, modelDisplay, modelPickerScope, modelReceipt } from "./chat-model-picker.js";
import { routineSource, routineState, routineTrigger } from "./routine-ui.js";
import { firstModelState, turnRecovery } from "./first-routine.js";
import { pendingActions } from "./pending-actions.js";
import { teamMembers } from "./team-members.js";
import { createBotMotion } from "./bot-motion.js";
import { appearance, portrait, portraitEditor } from "./bot-portrait.js";
import { teamPlans } from "./team-plans.js";
import { places, glyphs, createShell } from "./desk-shell.js";
import { searchWorkspace } from "./workspace-search.js";
import { createFilesPages } from "./desk-files.js";
import { createMarketPages } from "./desk-market.js";
import { addedFieldActions, allowedFieldActions, fieldPermissions } from "./assistant-profile.js";
import { createPlanPages, parsePlan } from "./desk-plans.js";
import { createSpaceSwitcher } from "./space-switcher.js";
import { createScopedWorkspaceState } from "./workspace-view-state.js";
import { spaceNetworkUI } from "./space-network.js";
import { bridgesUI } from "./bridges.js";
import { toolboxUI } from "./tools-ui.js";
import { operationsUI } from "./operations.js";
import { usageUI } from "./usage.js";
import {
  readerPrefs,
  fieldEmotes,
  stickerImage,
  unreadCount,
  inboxEntries,
  isOwn,
  channelHandoff,
  assistantMentions,
  roomThreads,
  sharedContent,
} from "./messages.js";
import { createReview, markdownPreview } from "./review.js";
import { createPublisher } from "./publish.js";
import { createLibrary } from "./library.js";
import { planningUI } from "./planning.js";
import { pollsUI } from "./polls.js";
import { createLicenseUI } from "./license-ui.js";
import { loopPages } from "./fde-loops.js";
import { setupTranscription, transcribeAudio } from "./local-transcription.js";
import { sessionStudy } from "./session-study.js";
import { locationLabel, openOriginal } from "./original-evidence.js";
import { turnActivity, measuredRun, publicEventText, failureNotice } from "./agent-turn.js";
import { cropCapture } from "./session-capture.js";
import { graphPages } from "./enterprise-graph.js";
import { createDiscovery } from "./discovery.js";
const $ = (q) => document.querySelector(q);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const art = {
  brand: "M3 18V6l5 7 4-9 4 9 5-7v12",
  chat: "M4 4h16v12H9l-5 4z",
  tasks: "M4 5h16v14H4z M9 5v14 M15 5v14",
  agents:
    "M3 19c0-4 2-6 6-6s6 2 6 6 M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M16 6a3 3 0 0 1 0 6 M17 14c3 0 4 2 4 5",
  docs: "M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h6",
  clock: "M12 3a9 9 0 1 0 .01 0 M12 7v5l3 2",
  search: "M17 17l4 4 M10 17a7 7 0 1 0 0-14 7 7 0 1 0 0 14",
  settings: "M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6",
  plus: "M12 5v14 M5 12h14",
  down: "m6 9 6 6 6-6",
  arrow: "M5 12h14 m-6-6 6 6-6 6",
  hash: "M10 3 7 21 M17 3l-3 18 M4 9h17 M3 15h17",
  panel: "M3 4h18v16H3z M15 4v16",
  send: "M12 19V5 m-6 6 6-6 6 6",
  clip: "m8 14 7-7a2 2 0 0 1 3 3l-8 8a4 4 0 0 1-6-6l9-9",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  check: "m4 12 5 5L20 6",
  close: "M5 5l14 14 M19 5 5 19",
  menu: "M4 6h16 M4 12h16 M4 18h16",
  pin: "M6 3h12l-2 5v4l3 3H5l3-3V8z M12 15v6",
  folder: "M3 6h7l2 2h9v12H3z",
  globe: "M12 3a9 9 0 1 0 .01 0 M3 12h18 M12 3q-8 9 0 18 8-9 0-18",
  book: "M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3z",
  thumb: "M7 10H3v11h4V10l5-8c2 0 3 1 2 5l-.5 2H19a2 2 0 0 1 2 2l-2 8a2 2 0 0 1-2 2H7",
  forward: "M14 4l7 7-7 7v-4c-5 0-8 1-11 5 0-7 3-11 11-11z",
  copy: "M8 8h12v13H8z M15 5V3H3v13h2",
  star: "M12 3l3 6 6 1-4.5 4.5 1 6-5.5-3-5.5 3 1-6L3 10l6-1z",
  unread: "M11 5H3v14h18V12 M3 6l9 7 3-2 M18 3a3 3 0 1 0 .01 0",
  multi: "M9 4h12M9 12h12M9 20h12M2 4l1 1 3-3M2 12l1 1 3-3M2 20l1 1 3-3",
  trash: "M3 6h18M9 3h6M5 6l1 15h12l1-15M10 10v7M14 10v7",
  edit: "M4 15L16 3l5 5L9 20l-6 1zM13 6l5 5",
  bolt: "M14 2 4 14h7l-1 8L21 9h-8z",
  reply: "m9 6-6 6 6 6 M4 12h10q5 0 6 5",
  out: "M13 4h7v7 M20 4l-9 9 M10 5H4v15h15v-6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21c0-8 16-8 16 0",
  dot: "M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6",
};
function icon(key) {
  return (
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
    (glyphs[key] || art[key] || art.grid) +
    '"/></svg>'
  );
}
const tabNames = {
  ...Object.fromEntries(places),
  chat: "消息",
  tasks: "会话",
  agents: "助手",
  docs: "资料库",
  clock: "自动化",
  globe: "发布",
};
const statusName = {
  queued: "排队中",
  running: "执行中",
  waiting: "等你答复",
  paused: "已暂停",
  ready: "可续聊",
  review: "待验收",
  failed: "执行失败",
  accepted: "已验收",
  archived: "已归档",
};
const engineNames = {
  codex: "Codex",
  claude: "Claude Code",
  kimi: "Kimi Code",
  openai: "第三方模型",
  local: "本地归档",
};
function initialPlace() {
  const place = location.hash.slice(1);
  return places.some(([key]) => key === place) || place === "globe"
    ? place
    : "chat";
}
function recordPlace(view) {
  if (location.hash.slice(1) !== view) history.pushState(null, "", "#" + view);
}
let state,
  tab = initialPlace(),
  sid = localStorage.space || "",
  roomId = "",
  tid = "",
  docId = "",
  replyId = "",
  filter = "全部",
  online = false,
  disconnected = false,
  showInspect = true;
const workspaceViews = createScopedWorkspaceState(() => ({
  actor: messageReader(), role: state.actorRole, space: S().id, local: state.localClient,
}));
const drafts = {
  get: key => workspaceViews.forCurrent().get(key),
  set: (key, value) => workspaceViews.forCurrent().set(key, value),
  delete: key => workspaceViews.forCurrent().delete(key),
};
let assistantEntry;
const attachmentDrafts = new Map();
const attachmentVersions = new Map();
function rememberDocs(key, ids, confirmed = false) {
  const prior = attachmentVersions.get(key) || {};
  const versions = Object.fromEntries(ids.map(id => [id, (!confirmed && prior[id]) || (doc(id) ? revisionOf(doc(id)) : -1)]));
  if (ids.length) drafts.set("refs:" + key, versions);
  else drafts.delete("refs:" + key);
  attachmentDrafts.set(key, ids);
  attachmentVersions.set(key, versions);
}
function invalidReference(id, key = attachmentKey()) {
  const d = doc(id);
  return !d || d.deletedAt || (d.privateOwner && d.privateOwner !== room().privateOwner) ||
    attachmentVersions.get(key)?.[id] !== revisionOf(d);
}
function assertReferences(key, ids) {
  if (ids.some(id => invalidReference(id,key))) throw Error("引用已更新或失去访问权，请移除引用或重新选择。");
}
const attachmentKey = () => sid + ":" + room().id + ":" + messageReader() + ":" + state.actorRole;
function selectedDocs(key = attachmentKey()) {
  if (!attachmentDrafts.has(key)) {
    const saved = drafts.get("refs:" + key);
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      attachmentVersions.set(key, saved);
      attachmentDrafts.set(key, Object.keys(saved));
    }
  }
  return attachmentDrafts.get(key) || [];
}
function removeSentRefs(store, key, sent) {
  const kept = Object.entries(store.get("refs:" + key) || {}).filter(([id]) => !sent.includes(id));
  if (kept.length) store.set("refs:" + key, Object.fromEntries(kept));
  else store.delete("refs:" + key);
  attachmentDrafts.delete(key);
  attachmentVersions.delete(key);
}
let skillShelf = false;
const managesSkills = () =>
  ["owner", "admin"].includes(state.actorRole || "owner");
const messageViews = new Map();
let answers = [], answerSequence = 0;
const messageReader = () => state.actorId || "owner";
function messageView(space = sid) {
  if (!messageViews.has(space))
    messageViews.set(space, { filter: "all", page: "room", onlyNew: false });
  return messageViews.get(space);
}
function personalInbox() {
  const reader = messageReader();
  const name = S().members?.find?.((m) => m.id === reader)?.name;
  return inboxEntries(S(), reader, name);
}
const pendingSnapshots = new WeakMap();
function pendingFor(space) {
  const identity = messageReader() + ":" + state.actorRole;
  const cached = pendingSnapshots.get(space);
  if (cached?.identity === identity) return cached;
  const actions = pendingActions(space, { id: messageReader(), role: state.actorRole });
  const byOrigin = new Map();
  for (const action of actions) {
    if (!action.origin) continue;
    const key = action.channel + ":" + action.origin;
    if (!byOrigin.has(key)) byOrigin.set(key, []);
    byOrigin.get(key).push(action);
  }
  const result = { identity, actions, byOrigin };
  pendingSnapshots.set(space, result);
  return result;
}
function pendingButtons(channel, message) {
  const rows = pendingFor(S()).byOrigin.get(channel + ":" + message);
  return rows?.map(row => button(row.label, "pending.handle", row.key, "contextchip")).join("") || "";
}
function badge(n) {
  return n
    ? '<span class="unreadpill" aria-label="' +
        n +
        ' 条未读">' +
        (n > 99 ? "99+" : n) +
        "</span>"
    : "";
}
function S() {
  return state.spaces.find((s) => s.id === sid) || state.spaces[0];
}
function lastRoomKey() {
  return "daily.lastRoom:" + messageReader() + ":" + S().id;
}
function room() {
  const selected = roomId || localStorage.getItem(lastRoomKey());
  return S().channels.find((c) => c.id === selected) || S().channels[0];
}
function assistant(id) {
  return S().assistants.find((a) => a.id === id);
}
function task() {
  return S().tasks.find((t) => t.id === tid);
}
function doc(id) {
  return S().docs.find((d) => d.id === id);
}
const time = (v) =>
  new Date(v).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
const date = (v) =>
  new Date(v).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const button = (text, act, id = "", cls = "btn") =>
  '<button type="button" class="' +
  cls +
  '" data-act="' +
  act +
  '" data-id="' +
  esc(id) +
  '">' +
  text +
  "</button>";
const ib = (key, label, act, id = "") =>
  '<button type="button" class="iconbtn" aria-label="' +
  esc(label) +
  '" title="' +
  esc(label) +
  '" data-act="' +
  act +
  '" data-id="' +
  esc(id) +
  '">' +
  icon(key) +
  "</button>";
const status = (t) =>
  '<span class="status ' +
  esc(t.status) +
  '">' +
  esc(t.conversationWork && t.status === "review" ? "正文已写好" : statusName[t.status]) +
  "</span>";
const latest = (id) => '<button type="button" hidden class="chat-latest" data-return-latest data-act="chat.latest" data-id="' + id + '">回到最新</button>';
function avatar(name, color = "") {
  return (
    '<span class="avatar ' + color + '">' + esc([...name][0] || "M") + "</span>"
  );
}
function webRoomDraft(channel, reply = replyId) {
  return { channel: channel.id, reply };
}
function webThreadDraft(channel, thread, quoted = drafts.get("thread-target:" + thread)) {
  return { channel: channel.id, thread, reply: quoted || thread };
}
function activeWebDraft(requestedThread) {
  if (!state?.localClient || state.actorRole === "viewer" || !online || tab !== "chat" ||
      messageView().page !== "room" || task()) return null;
  const channel = room(), opened = messageView().thread;
  if (!channel || (requestedThread != null && (typeof requestedThread !== "string" || !requestedThread ||
      (opened && requestedThread !== opened)))) return null;
  const thread = requestedThread ?? opened;
  const root = thread && channel.messages.find(row => row.id === thread && !row.withdrawn && !row.deleted);
  if (thread && (!root || roomThreads(channel).rootOf.get(thread) !== thread)) return null;
  const scope = thread ? webThreadDraft(channel, thread) : webRoomDraft(channel);
  if (scope.reply && !channel.messages.some(row => row.id === scope.reply && !row.withdrawn && !row.deleted)) return null;
  return { ...scope, requestedThread, input: thread ? "threadReply" : "draft",
    key: JSON.stringify([S().id, messageReader(), state.actorRole, scope.channel, scope.thread, scope.reply]),
    label: thread ? channel.name + " · 话题 · " + root.body.slice(0, 60) : channel.name + " · 消息草稿" };
}
const noteCheck = notepadCheck({
  active: activeWebDraft, space: () => S().id, toast,
  available: () => state?.localClient && state.actorRole === "owner" && room()
    ? S().docs.filter(d => !d.blob && !d.task && !d.privateOwner && !d.deletedAt && typeof d.body === "string" && d.body.trim()) : [],
});
const noteControl = () => window.miraDeskReview?.grantRead && state.localClient && state.actorRole === "owner"
  ? button("记事本核对", "note.check", "", "textbtn") : "";
const webSources = webSourceUI({
  activeDraft: activeWebDraft, draftStore: () => workspaceViews.forCurrent(),
  currentMessage: id => online && state?.localClient && room()?.messages.find(row => row.id === id),
  restoreDraft(context) {
    if (context.thread) {
      messageView().thread = context.thread;
      showInspect = true;
      if (innerWidth <= 1100) document.body.classList.add("inspectopen");
    }
    render();
  },
  render, toast, esc, button,
});

const runningPreview = runningPreviewUI({
  bridge: window.dailyDesktopKeys?.runningPreview,
  active() {
    const context = activeWebDraft();
    return window.dailyDesktopKeys?.runningPreview && state?.actorRole === "owner" && context?.thread ? {
      key: JSON.stringify([S().id, state.actorId, context.channel, context.thread]),
      label: S().name + " · " + context.label,
      scope: { space: S().id, channel: context.channel, thread: context.thread },
    } : null;
  },
  modal, toast, esc, button,
  command: (op, params) => cmd("runningPreview." + op, params),
  dismiss(form) { if (!form || $("#modalForm") === form) $("#dialog").close(); },
});
const runningControl = () => window.dailyDesktopKeys?.runningPreview && state.localClient && state.actorRole === "owner"
  ? button("运行服务预览", "runningPreview.list", "", "textbtn") : "";

function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("visible");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $("#toast").classList.remove("visible"), 4200);
}
let stateRequest = 0;
let appliedStateRequest = 0;
function readerAutoOpenBlocked() {
  return reading || $("#dialog").open || !$("#messageMenu")?.hidden || window.getSelection()?.isCollapsed === false ||
    (messageView().thread && document.activeElement?.closest("#main")) || innerWidth <= 760;
}
async function load({ allowDelivery = true } = {}) {
  const priorContext = allowDelivery && online && state && tab === "chat" && messageView().page === "room" &&
    document.hasFocus() && document.visibilityState === "visible" && readerContext();
  const request = ++stateRequest;
  const res = await fetch("/api/state", { signal: AbortSignal.timeout(15000) });
  if (
    (res.status === 401 || res.status === 403) &&
    location.protocol === "https:"
  ) {
    if (state && !state.localClient) chatModels.clear([messageReader(), sid]);
    publishTraceSpace(null);
    announceChatPhases(null);
    webSources.cancel();
    location.replace("/pair");
    throw new Error("设备授权已结束");
  }
  if (!res.ok) throw new Error("宿主连接失败");
  const next = await res.json();
  if (request < appliedStateRequest || (state && next.revision < state.revision && request < stateRequest)) return;
  const identityChanged = state && (next.actorId !== state.actorId ||
    next.actorRole !== state.actorRole || next.localClient !== state.localClient);
  const spaceLost = state && !next.spaces.some(space => space.id === sid);
  if (!identityChanged && state && next.revision < state.revision) return;
  let settingsQuery;
  let reopenNetwork = false;
  if (identityChanged || spaceLost) {
    resetSpaceContext();
    render.rememberScroll = undefined;
    messageViews.clear();
    workspaceViews.clearMemory();
    filePages.clearViews();
    attachmentDrafts.clear(); attachmentVersions.clear();
    chatModels.clear(!state.localClient ? [messageReader(), sid] : undefined);
    spaceSwitcher.close();
    if (!spaceLost && state.actorId === next.actorId && $("#dialog").open) {
      settingsQuery = $("#settingsQuery")?.value;
      reopenNetwork = Boolean($("#dialog [data-network-panel]"));
    }
    $("#dialog").close();
    $("#dialogContent").replaceChildren();
  }
  if (!state && !next.localClient && next.actorRole === "viewer")
    chatModels.clear([next.actorId, next.spaces[0]?.id]);
  const previousSpace = priorContext && !identityChanged && !spaceLost ? S() : null;
  const previousAccess = state && !identityChanged && !spaceLost ? S() : null;
  const previousRoom = previousSpace && room();
  const readerWasBusy = previousRoom && readerAutoOpenBlocked();
  appliedStateRequest = request;
  state = next;
  if (previousAccess && $("#dialog").open && $("#dialog [name=docs],#dialog [name=grant],#dialog [name=doc]")) {
    const current = S();
    if (previousAccess.docs.some(d => {
      const now = current.docs.find(x => x.id === d.id);
      return (!now || now.deletedAt || revisionOf(now) !== revisionOf(d)) && !d.deletedAt &&
        [...$("#dialog").querySelectorAll("input,option")].some(el => el.value === d.id);
    })) {
      $("#dialog").close();
      $("#dialogContent").replaceChildren();
      toast("引用版本或权限已变化，请重新选择。");
    }
  }
  $("#shell").hidden = false;
  $("#spaceReconnect").hidden = true;
  polls.schedule();
  sid = S().id;
  localStorage.space = sid;
  roomId = room().id;
  render();
  if (previousRoom && priorContext === readerContext() && document.hasFocus() && document.visibilityState === "visible") {
    const target = incomingDelivery({ previous: previousSpace, current: S(), previousRoom, room: room(),
      roots: roomThreads(room()).rootOf, topic: messageView().thread });
    if (target) {
      if (readerWasBusy || readerAutoOpenBlocked())
        toast("新稿可从原消息打开");
      else openDoc(target.docId, { fileIndex: target.fileIndex, automatic: true });
    }
  }
  if (reopenNetwork) {
    mesh.panel();
    const input = $("#settingsQuery");
    input.value = settingsQuery ?? "";
    input.focus();
  } else if (settingsQuery !== undefined) {
    await operations.settings(settingsQuery);
  }
  planning.refreshDetail();
  publishTraceSpace(S());
}
async function cmd(op, p = {}) {
  const modelUse = nextModelUse(op, p);
  const requestId = crypto.randomUUID();
  const body = JSON.stringify({ op, params: { space: sid, ...p }, requestId });
  const send = () =>
    fetch("/api/command", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
  let res, result;
  try {
    res = await send();
    result = await res.json();
    if (!result || typeof result !== "object") throw Error();
  } catch { throw Error(uncertain); }
  if (!res.ok) {
    if (result.license) licenseUI.update(result.license);
    throw new Error(userError(result.error));
  }
  if (modelUse && !modelUse.groupPost) modelUse.accept(modelUse.ids);
  await load();
  if (modelUse?.groupPost) {
    const origin = state.spaces.find(space => space.id === modelUse.space)?.channels.find(channel => channel.id === p.channel)
      ?.messages.find(message => message.id === result.id);
    modelUse.accept(Object.keys(origin?.modelSelections || {}));
  }
  return result.id;
}
function modal(title, body, submit, label = "保存") {
  const d = $("#dialog");
  if (!d.open && !d.contains(document.activeElement)) {
    const trigger = document.activeElement;
    const action = trigger?.dataset.act, id = trigger?.dataset.id;
    d.onclose = () => {
      if (d.open) return;
      requestAnimationFrame(() => {
        if (d.open || document.activeElement !== document.body) return;
        const next = action && [...document.querySelectorAll("[data-act]")].find(el =>
          el.dataset.act === action && el.dataset.id === id && el.getClientRects().length);
        (trigger?.isConnected && trigger !== document.body ? trigger : next || $("#draft") || $("#rail button"))?.focus();
      });
    };
  }
  if (d.open) d.close();
  $("#dialogContent").innerHTML =
    '<form id="modalForm" aria-labelledby="dialogTitle"><header><h1 id="dialogTitle">' +
    esc(title) +
    "</h1>" +
    ib("close", "关闭", "dismiss") +
    "</header>" +
    body +
    (submit && !body.includes("data-form-error") ? '<p role="alert" data-form-error></p>' : "") +
    (submit
      ? '<span data-submit-status role="status" aria-live="polite"></span><footer><button type="button" data-act="dismiss" class="btn">取消</button><button class="btn primary">' +
        esc(label) +
        "</button></footer>"
      : "") +
    "</form>";
  $("#modalForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!submit) return;
    const form = e.currentTarget,
      btn = form.querySelector("footer .primary");
    if (btn.disabled) return;
    btn.disabled = true;
    const labelText = btn.textContent;
    const status = form.querySelector("[data-submit-status]");
    const slowSubmit = setTimeout(() => {
      if (btn.isConnected && btn.disabled) {
        btn.setAttribute("aria-busy", "true");
        btn.textContent = "正在处理…";
        status.textContent = btn.textContent;
      }
    }, 450);
    const error = form.querySelector("[data-form-error]");
    if (error) error.textContent = "";
    try {
      await submit(new FormData(form), e.submitter);
      if (d.open && document.getElementById("modalForm") === form) d.close();
      render();
    } catch (err) {
      if (!form.isConnected) return;
      if (error) {
        error.setAttribute("role", "alert");
        error.textContent = userError(err);
        error.tabIndex = -1;
        error.focus();
        error.scrollIntoView({block:"nearest"});
      } else toast(userError(err));
    } finally {
      clearTimeout(slowSubmit);
      status.textContent = "";
      if (btn.hasAttribute("aria-busy")) {
        btn.removeAttribute("aria-busy");
        btn.textContent = labelText;
      }
      btn.disabled = false;
    }
  };
  d.showModal();
  operations.reflectPermissions(d);
}
const field = (label, name, value = "", large = false) =>
  "<label>" +
  esc(label) +
  (large
    ? '<textarea name="' +
      name +
      '" required rows="4">' +
      esc(value) +
      "</textarea>"
    : '<input name="' +
      name +
      '" value="' +
      esc(value) +
      '" required maxlength="120">') +
  "</label>";
const select = (label, name, options, selected) =>
  "<label>" +
  esc(label) +
  '<select name="' +
  name +
  '">' +
  options
    .map(
      ([v, n]) =>
        '<option value="' +
        esc(v) +
        '" ' +
        (v === selected ? "selected" : "") +
        ">" +
        esc(n) +
        "</option>",
    )
    .join("") +
  "</select></label>";
const choices = () =>
  S().assistants.map((a) => [a.id, a.name + " · " + engineNames[a.engine]]);
const group = (title, content, add = "") =>
  '<section class="sidegroup"><div class="groupname">' +
  esc(title) +
  (add ? ib("plus", "新建" + title, add) : "") +
  "</div>" +
  content +
  "</section>";
function nav() {
  $("#rail").innerHTML = desk.left(tab);
  spaceSwitcher.bind($("#rail [data-act=spaces]"));
  $("#toolrail").innerHTML = desk.right(tab);
  const me = $("#rail .me");
  me?.setAttribute("aria-label", "我的设置与快捷键");
  const space = $("#rail .mark");
  if (space) space.title = S().name + " · 切换工作空间";
}
function sidebar() {
  const page = pages[tab];
  $("#side").innerHTML = page
    ? page.side(tab)
    : tab === "tasks"
      ? desk.sessionsSide()
      : tab === "chat"
        ? desk.chatSide()
        : desk.sideHead(tabNames[tab] || "更多");
}
function head(title, sub, action = "") {
  return (
    '<header class="panehead">' +
    ib("menu", "切换频道列表", "sidebar") +
    "<div><h1>" +
    esc(title) +
    "</h1><small>" +
    esc(sub) +
    '</small></div><div class="headright">' +
    action +
    ib("panel", "显示或隐藏详情", "inspector") +
    "</div></header>"
  );
}
function reflectChatSidebar() {
  const button = $("#shell[data-place=chat] #main .panehead [data-act=sidebar]");
  if (!button) return;
  const open = innerWidth <= 760 ? document.body.classList.contains("menuopen") :
    !document.body.classList.contains("collapsed");
  button.setAttribute("aria-controls", "side");
  button.setAttribute("aria-expanded", String(open));
}
function toggleSidebar() {
  const narrow = innerWidth <= 760;
  const toggled = document.body.classList.toggle(narrow ? "menuopen" : "collapsed");
  reflectChatSidebar();
  if (narrow && tab === "chat") {
    const target = toggled ? $("#desk-chat") : $("#main .panehead [data-act=sidebar]");
    target?.focus({ preventScroll: true });
  }
}
window.addEventListener("resize", reflectChatSidebar);

function empty(glyph, title, body, actions = "", picture = "") {
  return (
    '<div class="empty"><span class="emptyicon">' +
    (picture || icon(glyph)) +
    "</span><h2>" +
    esc(title) +
    "</h2><p>" +
    esc(body) +
    '</p><div class="actions">' +
    actions +
    "</div></div>"
  );
}
const botMotion = createBotMotion();
function taskCard(t) {
  return (
    '<button class="taskcard" data-act="task" data-id="' +
    esc(t.id) +
    '" data-motion="' + esc(t.status) + '" data-version="' + t.versions.length + '"><span class="cardtop">' +
    (t.pinned ? icon("pin") : "") + portrait(assistant(t.assistant)) +
    (t.pinned ? "已置顶 " : "") +
    (t.channelRole === "lead" ? "主责 " : t.channelRole === "reviewer" ? "复核 " : "任务 ") +
    status(t) +
    "</span><b>" +
    esc(t.title) +
    "</b><small>" +
    esc(assistant(t.assistant)?.name) +
    " · " +
    t.versions.length +
    " 版交付 " +
    icon("arrow") +
    "</small></button>"
  );
}
const expandedBodies = new Set();
const expandedTables = new Set();
const bubbleObserver = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    const container = target.parentElement;
    const toggle = container.nextElementSibling;
    const overflowing = target.getBoundingClientRect().height > container.clientHeight + 1;
    toggle.hidden = !overflowing && !container.classList.contains("expanded");
    container.classList.toggle("clipped", overflowing);
  }
});
function bubble(m) {
  const expanded = expandedBodies.has(m.id);
  const content = markdownPreview(m.body, (index, count) => {
    const key = m.id + ":" + index, open = expandedTables.has(key);
    return {
      visibleRows: open ? count : 6,
      controls: count > 6 ? button(open ? "收起表格" : "展开其余 " + (count - 6) + " 行",
        "table-toggle", key, "textbtn") : "",
    };
  });
  content.id = "msg-body-" + m.id;
  return '<div class="prose bubble' + (m.withdrawn ? " tombstone" : "") + '">' +
    '<div class="bubble-frame' + (expanded ? " expanded" : "") + '">' + content.outerHTML +
    '</div><button class="textbtn bubble-toggle" type="button" data-act="body-toggle" data-id="' + esc(m.id) +
    '" aria-controls="' + esc(content.id) + '" aria-expanded="' + expanded + '"' + (expanded ? "" : " hidden") +
    ">" + (expanded ? "收起全文 ⌃" : "展开全文 ⌄") + "</button></div>";
}
function dayLabel(value) {
  const d = new Date(value);
  return d.toLocaleDateString() === new Date().toLocaleDateString()
    ? "今天"
    : d.toLocaleDateString("zh-CN", { month: "long", day: "numeric" });
}
function conversationLinks(m) {
  let links = (m.lookup || []).map((hit) => hit.doc ? button(esc(hit.label), "doc", hit.doc) :
    button(esc(hit.label), "mail.found", hit.channel + ":" + hit.id)).join("");
  // Show model receipts in the task or team details instead of repeating them below the prompt.
  if (!m.teamRun && !m.task) links += chatModelReceipt(m.modelSelections);
  if (m.emote === "image") {
    const image = doc(m.docs?.[0]);
    if (stickerImage(image)) links += button(stickerThumbnail(image, 80), "doc", image.id);
  }
  if (m.consult) {
    let response = "等待答复";
    if (m.consult.status === "answered") response = button("已答复 · 查看", "jump", m.consult.answer);
    else if (m.consult.recipient === messageReader()) response = button("答复并回到原话题", "mail.consultAnswer", m.id);
    links += '<div class="contextchip">' + esc(m.consult.recipientName) + " · " + response + "</div>";
  }
  if (m.relatedTask && m.handoff) links += button("查看交接会话", "task", m.relatedTask);
  const delivery = messageDelivery(m);
  const run = delivery && S().tasks.find(t => t.id === delivery.task);
  for (const [index, cite] of (delivery?.citations || []).entries()) {
    if (!doc(cite.doc) || run?.revokedInputs?.includes(cite.doc)) continue;
    links += button(esc(cite.title + " · " + locationLabel(cite)), "chat.citation", delivery.id + ":" + index);
  }
  return links + planning.reviewAction(m);
}
function messageDelivery(m) {
  return !m.withdrawn && m.artifact ? doc(m.artifact) : null;
}
function visibleMessageBody(m) {
  const delivery = messageDelivery(m);
  return delivery?.markdownSource ? m.body : delivery?.body ?? m.body;
}
function stickerThumbnail(image, size) {
  return '<img loading="lazy" width="' + size + '" height="' + size +
    '" style="object-fit:contain" src="/media/' + encodeURIComponent(image.id) + '" alt="' + esc(image.title) + '">';
}
function emotePicker() {
  const writable = state.actorRole !== "viewer";
  const saved = (readerPrefs(S(), messageReader()).stickers || []).map(doc).filter(stickerImage);
  modal("表情", (writable ? '<h2>插入草稿</h2><div class="reactionbar">' +
    ["🙂", "👍", "🎉", "❤️", "✅", "👀", "🙌", "📌"].map((x) => button(x, "emoji-put", x)).join("") +
    '</div><h2>发送协作状态</h2><div class="checks">' +
    Object.entries(fieldEmotes).map(([key, title]) => button(esc(title), "emoji-send", key)).join("") + "</div>" : "") +
    '<h2>我的图片表情</h2>' + (saved.map((image) => {
      const allowed = !image.privateOwner || image.privateOwner === room().privateOwner;
      return '<div class="reactionbar">' + stickerThumbnail(image, 44) +
        (writable && allowed ? button("发送「" + esc(image.title) + "」", "emoji-image", image.id) :
          '<span>' + esc(image.title) + (allowed ? "" : " · 仅限本人私信") + "</span>") +
        button("移出收藏", "emoji-remove", image.id) + "</div>";
    }).join("") || "<p>在聊天图片的消息操作里可以收藏表情。</p>"));
}
const activityUI = chatActivity({ esc, assistant, button, drafts, reader: messageReader, writable: () => state.actorRole !== "viewer" });
const modelCatalog = () => S().modelCatalog || state.modelCatalog || [];
async function openModelSettings(view) {
  if (state.localClient && state.actorRole === "owner" && window.dailyDesktopKeys?.providerSettings)
    return operations.act(view === "directory" ? "ops.providers-directory" : "ops.providers");
  return operations.settings("模型供应商");
}
const chatModels = createChatModelPicker({
  catalog: modelCatalog,
  engines: () => state.engines || {},
  canManage: () => state.localClient && state.actorRole === "owner",
  openSettings: async view => {
    try { await openModelSettings(view); } catch (error) { toast(userError(error)); }
  },
});
function webMessageOptions(form, sources, channel, root) {
  const ask = sources.length && form.elements.namedItem("askWithSources")?.checked;
  const selection = !sources.length || ask ?
    chatModels.payload(modelContext(channel, root), undefined, !channel.assistantId) : {};
  if (!sources.length) return selection;
  return { webSources: sources, ...(ask && { askWithSources: true, ...selection }) };
}
function modelContext(r, reply = "", session) {
  if (!r || state.actorRole === "viewer") return;
  const root = reply ? roomThreads(r).rootOf.get(reply) || reply : "";
  const ids = session ? [session.assistant] : r.assistantId ? [r.assistantId] : r.team?.assistants || [];
  return {
    scope: modelPickerScope(messageReader(), S().id, r.id, root, session?.id),
    inherit: root || session ? [modelPickerScope(messageReader(), S().id, r.id)] : [],
    resetLabel: root || session ? "恢复对话默认" : undefined,
    label: session ? "仅当前工作会话 · 下一轮" : root ? "仅当前话题" : "仅当前对话",
    bots: ids.map(assistant).filter(Boolean),
  };
}
function nextModelUse(op, p) {
  if (!["message.post", "session.enqueue", "team.confirm"].includes(op) || !(p.modelSelection || p.modelSelections) ||
      (p.space && p.space !== sid)) return;
  const session = op === "session.enqueue" ? findTask(p.id) : undefined;
  const channel = S().channels.find(row => row.id === (session?.channel || p.channel));
  const context = modelContext(channel, op === "team.confirm" ? p.id : p.reply, session);
  if (!context?.bots.length) return;
  const selections = p.modelSelections || { [context.bots[0].id]: p.modelSelection };
  return { accept: chatModels.capture(context, selections), ids: Object.keys(selections), space: S().id,
    groupPost: op === "message.post" && !channel.assistantId };
}
function chatModelReceipt(selections) {
  return modelReceipt(modelCatalog(), selections, assistant).map(label =>
    '<small class="model-picker-receipt">' + esc(label) + '</small>').join("");
}
const teamActions = teamPlans({getSpace:S,reader:messageReader,writable:()=>state.actorRole!=="viewer",
  esc,button,modal,cmd,toast,locationLabel,trace:activityUI.trace, stream:activityUI.stream, question:activityUI.question,
  chatModels, modelContext, chatModelReceipt, modelCatalog});
function messageTraceEpoch(message, task, delivery) {
  return delivery?.runEpoch ?? message.runEpoch ??
    (task.replyMessage === message.id ? task.epoch : undefined);
}
function publishTraceSpace(space) {
  window.dispatchEvent(new CustomEvent("daily:trace-update", { detail: { space } }));
}
async function showTrace(control) {
  const id = control.dataset.id;
  const scope = sid, actor = state.actorId, role = state.actorRole;
  if (!traceSelection(S(), id) || (!online && !state.localClient)) throw Error("此过程已不可查看。");
  let panel;
  try { panel = await import("./trace-panel.js"); }
  catch { throw Error("过程面板暂不可用。"); }
  const sameScope = () => sid === scope && state.actorId === actor && state.actorRole === role &&
    (online || state.localClient);
  const target = sameScope() && traceSelection(S(), id);
  if (!target) throw Error("此过程已不可查看。");
  const anchor = control.closest("#dialog") ? document.activeElement : control;
  if (control.closest("#dialog")) $("#dialog").close();
  toolsUI.close();
  return panel.openTrace({ space: S(), ...target, focus: anchor, openDoc: (id, options) => {
    if (!sameScope() || !doc(id) || doc(id).deletedAt) throw Error("此文档已不可查看。");
    return openDoc(id, options);
  } });
}
function routineSourceRow(room, message) {
  const source = routineSource(S(), room, message);
  if (!source) return "";
  const { task, job, run, origin, isOrigin } = source;
  const canOpen = job && (run || job.lastTask === task.id);
  const label = (isOrigin ? "自动化计划" : "自动化回传") + " · " + routineTrigger(run, task);
  return '<div class="routine-source"><span>' + esc(label) + '</span>' +
    (canOpen ? button("查看来源计划", "ops.scheduleReceipt", task.id, "textbtn") : "") +
    (!isOrigin && origin ? button("回计划原话题", "ops.scheduleOrigin", room.id + ":" + origin.id, "textbtn") : "") +
    (job && !job.active ? '<small>' + esc(routineState(job)) + '</small>' : '') + '</div>';
}
function renderChatResult(m, delivery, place = "main") {
  const id = place === "main" ? m.id : "thread-" + m.id;
  if (m.runningObservation && !m.withdrawn && !m.deleted && !state.localClient)
    return bubble({ ...m, id }) + '<p class="muted">运行地址仅宿主可访问。可在此回看已发送的验收观察。</p>';
  if (!delivery) {
    const related = m.turnState && !m.withdrawn && !m.deleted && findTask(m.relatedTask);
    if (related?.replyMessage === m.id && !m.answered && ["queued", "running", "waiting"].includes(related.status)) {
      if (related.status === "waiting" && place === "main" &&
          messageView().thread && roomThreads(room()).rootOf.get(m.id) === messageView().thread)
        return bubble({ ...m, id });
      return activityUI.reply(related, place);
    }
    const choices = !m.withdrawn && !m.exportedDoc && state.actorRole !== "viewer" && m.exportActor === messageReader()
      ? (m.markdownChoices || []).map((choice, i) => button(esc(choice.path + " · v" + choice.version + " · " + date(choice.at)),
        "chat.export-choice", m.id + ":" + i, "btn")).join("") : "";
    if (m.turnState) {
      if (!related) return bubble({ ...m, id });
      if (related.replyMessage === m.id && ["failed", "paused"].includes(related.status)) {
        const repair = related.status === "failed" && state.actorRole !== "viewer" && !related.teamOrigin &&
          turnRecovery(m.body, related.modelSelection || related.modelBinding);
        const recovery = repair && (repair.action !== "routine.providers" || state.localClient && state.actorRole === "owner")
          ? button(repair.label, repair.action, related.id, "textbtn") : "";
        return bubble({ ...m, id }) + recovery + activityUI.reply(related, place);
      }
      const epoch = messageTraceEpoch(m, related);
      return bubble({ ...m, id }) + (m.turnState === "answer" && Number.isSafeInteger(epoch)
        ? activityUI.completePhase(related, epoch) +
          activityUI.trace(related, place, null, { completed: true, epoch, quiet: true, force: true }) : "");
    }
    return bubble({ ...m, id }) + (choices ? '<div class="actions">' + choices + '</div>' : "") + conversationLinks(m);
  }
  if (delivery.markdownSource) return deliveryCard(delivery);
  if (!delivery) return bubble({ ...m, id }) + conversationLinks(m);
  const fileRows = chatFileRows(delivery, m.author);
  if (delivery.markdownSource) return bubble({ id, body: "已保存原文。" }) + fileRows;
  const run = findTask(delivery.task);
  // The full report keeps the export appendix. In chat the same sources are clickable below.
  let body = delivery.body;
  if (m.teamSummary && run?.teamOrigin) {
    const appendix = body.lastIndexOf("\n\n### 贡献来源\n\n[1] ");
    if (appendix > 0) body = body.slice(0, appendix).replace(/^## 协作汇总\n\n/, "");
    if (run.engine === "local") {
      body = body.replace("\n\n### 分歧线索\n\n未见明确标记的分歧，仍需人工比对。", "")
        .replace("\n\n### 待决项\n\n请确认各稿是否满足原需求。", "");
    }
  }
  const intro = fileRows ? body.split(/\r?\n\s*\r?\n/)[0].trim() : body;
  const text = bubble({ id, body: fileRows && intro.length > 140 ? intro.slice(0, 139) + "…" : intro || "写好了。" }) +
    (run ? (Number.isSafeInteger(delivery.runEpoch) ? activityUI.completePhase(run, delivery.runEpoch) : "") +
      activityUI.trace(run, place, delivery, { quiet: true }) : "");
  if (run?.writing && delivery.changes) {
    const target = run.writing.saved || run.writing.source;
    return text + (doc(target) && !doc(target).deletedAt && delivery.changes.length
      ? button(run.writing.saved ? "打开已确认的正文" : "对照修改", "writing.review",run.id,"btn") : "");
  }
  const resultFiles = fileRows || button("打开本轮稿件 · 第 " + Number(delivery.version) + " 稿", "doc", delivery.id, "textbtn");
  const readingReceipt = attachmentStatus(delivery, { place });
  const plan = run?.teamOrigin && room().messages.find((message) => message.id === run.teamOrigin)?.teamRun;
  if (m.teamSummary)
    return '<div class="team-report">' + text + readingReceipt + resultFiles +
      (place === "main" && m.reply ? button("回原话题", "thread", m.reply, "textbtn") : "") +
      conversationLinks(m) + "</div>";
  if (!run?.teamOrigin || (plan && run.teamStep === plan.primary && !plan.steps.some((step) => step.key === "summary")))
    return text + readingReceipt + resultFiles + conversationLinks(m);
  const excerpt = delivery.body.replace(/^#+\s*/, "").replace(/\s+/g, " ").trim();
  const label = excerpt.slice(0, 46) + (excerpt.length > 46 ? "…" : "");
  return '<details class="team-draft turn-activity" data-log-view="' + esc(place + "-draft-" + m.id) +
    '"><summary>' + '查看原稿 · ' + esc(label) + '</summary>' + text + readingReceipt + resultFiles + conversationLinks(m) + "</details>";
}
function runFromSameGroup(parent, m) {
  return parent.teamRun && m.artifact && parent.teamRun.steps.some(step => step.result === m.artifact);
}
function assignedTo(m) {
  if (!m.task || m.withdrawn) return [];
  return S().tasks.filter(t => t.channel === room().id && !t.teamOrigin && !t.conversationWork && (t.origin === m.id || t.id === m.task));
}
const toolsUI = messageTools({esc,icon,ib,button,reader:messageReader,getSpace:S,getRoom:room,
  canWrite:()=>state.actorRole !== "viewer"});
function message(m, previous, topics) {
  if (plainReceipt(m))
    return '<article id="msg-' + esc(m.id) + '" class="message chat-receipt" aria-hidden="true"></article>';
  const r = room(), own = isOwn(m, messageReader()),
    assigned = assignedTo(m),
    replies = topics.get(m.id)?.length - 1,
    handoff = state.actorRole !== "viewer" && channelHandoff(r, m, messageReader(), assigned),
    parent = r.messages.find((x) => x.id === m.reply),
    delivery = messageDelivery(m);
  const sameAuthor = previous && (m.authorId ? m.authorId === previous.authorId :
    m.assistantId && m.assistantId === previous.assistantId);
  const tighter = sameAuthor && !m.withdrawn && !previous.withdrawn && m.reply === previous.reply &&
    !m.teamSummary && !previous.teamSummary && dayLabel(m.at) === dayLabel(previous.at) &&
    Date.parse(m.at) - Date.parse(previous.at) < 5 * 60 * 1000;
  return (
    '<article class="message' + (own ? " from-me" : " from-peer") + (r.assistantId ? " direct" : "") +
    (tighter ? " message-continuation" : "") +
    '" id="msg-' +
    m.id +
    '">' +
    (own ? (r.assistantId ? "" : avatar(m.author, "self"))
      : desk.face(m.author, m.assistantId || r.assistantId || (m.relatedTask && findTask(m.relatedTask)?.assistant))) +
    '<div class="msgbody"><div class="byline"><b>' +
    esc(m.author) +
    "</b><time>" +
    time(m.at) +
    "</time>" +
    (m.editedAt ? "<small>已编辑</small>" : "") +
    (m.resolved ? '<small class="msgresolved">已解决</small>' : "") +
    toolsUI.actions(m) +
    "</div>" +
    (parent && !(m.teamSummary || runFromSameGroup(parent, m)) && !((parent === previous && (m.quickReply || parent.answered || (r.assistantId && !delivery && !m.authorId))) || m.answered)
      ? button(
          icon("reply") + " " + esc(visibleMessageBody(parent).slice(0, 68)),
          "jump",
          parent.id,
          "quote",
        )
      : "") +
    (m.pinned ? "<small>已置顶</small>" : "") +
    (m.forward
      ? button(
          icon("reply") + " 转发自 " + esc(m.forward.author),
          "found",
          m.forward.channel + ":" + m.forward.id,
          "quote",
        )
      : "") +
    (m.bundle ? '<details><summary>来自 ' + esc(m.bundle.name) + ' · ' + m.bundle.ids.length +
      ' 条消息</summary>' + m.bundle.ids.map((key, index) =>
        button("定位原消息 " + (index + 1), "mail.found", m.bundle.channel + ":" + key)
      ).join("") + '</details>' : "") +
    routineSourceRow(r, m) + renderChatResult(m, delivery) + pendingButtons(r.id, m.id) + webSources.snapshot(m, "main", state.localClient) +
    polls.card(m) +
    bridges.card(m) +
    chatAttachments(m) +
    (assigned[0]?.channelRole ? assigned.reverse() : assigned).map(t => activityUI.current(t, "main")).join("") +
    (replies > 1 || assigned.length || m.teamRun
      ? button(icon("chat") + (replies > 0 ? replies + " 条回复" : "打开话题"), "thread", m.id, "textbtn open-topic")
      : "") +
    (handoff ? button(icon("agents") + (handoff.draft ? " 邀请另一位助手复核" : " 交给助手"),
      "channel-handoff", m.id, "contextchip") : "") +
    teamActions.card(r,m,"main",messageView().thread !== m.id) +
    planning.messageLink(r, m, true) +
    toolsUI.chips(m) +
    "</div></article>"
  );
}
function assistantsWithPrivateChat() {
  const rooms = new Map(S().channels.filter((channel) => channel.assistantId)
    .map((channel) => [channel.assistantId, channel]));
  return S().assistants.flatMap((profile) => {
    const channel = rooms.get(profile.id);
    return channel ? [{ profile, channel }] : [];
  });
}
function pickAssistant() {
  if (state.actorRole === "viewer") return;
  modal("按职责找助手",
    '<label>搜索助手或职责<input id="assistantPickerSearch" type="search" placeholder="例如写作、取证、归档" autofocus></label>' +
    '<div class="assistant-picker-results" role="group" aria-label="可私信的助手"></div>' +
    '<footer>' + button("取消", "dismiss") + '</footer>');
  const search = $("#assistantPickerSearch");
  const results = $("#modalForm .assistant-picker-results");
  const draw = () => {
    const terms = search.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    results.innerHTML = assistantsWithPrivateChat().filter(({ profile }) => {
      const haystack = (profile.name + " " + profile.role).toLocaleLowerCase();
      return terms.every((term) => haystack.includes(term));
    }).map(({ profile, channel }) => button(
      portrait(profile) + '<span><strong>' + esc(profile.name) + '</strong><small>' + esc(profile.role) + '</small></span>' +
      '<span class="assistant-picker-dm">发私信</span>',
      "assistant-choice", channel.id, "btn assistant-picker-row",
    )).join("") || '<p role="status">没有匹配的助手。试试其他名字或职责。</p>';
  };
  search.addEventListener("input", draw);
  search.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    const matches = results.querySelectorAll("button");
    if (matches.length === 1) {
      event.preventDefault();
      matches[0].click();
    }
  });
  draw();
}
function firstPrivateActions(channel, bot) {
  if (!bot || state.actorRole === "viewer" || licenseUI.blocked()) return "";
  const model = firstModelState({ bot, selection: chatModels.selection(modelContext(channel), bot),
    catalog: modelCatalog(), engines: state.engines || {} });
  return '<p class="first-model-state">' + esc(model.detail) + '</p>' +
    (model.choose ? button("查看可用模型", "routine.choose", "", "btn") : "") +
    (model.alternative ? button("换一位助手", "assistant-open", "", "textbtn") : "");
}
function chatView() {
  const r = room(),
    visibleMessages = r.messages.filter((m) => !m.deleted),
    topics = roomThreads(r).threads,
    inputDocs = selectedDocs(),
    a = assistant(r.assistantId),
    parent = r.messages.find((m) => m.id === replyId);
  const returnChannel = assistantEntry?.space === S().id && assistantEntry.target === r.id &&
    S().channels.find((channel) => channel.id === assistantEntry.source);
  const pending = a && state.actorRole !== "viewer"
    ? S().tasks.filter(t => t.channel === r.id && t.status === "waiting" && t.question && t.question.kind !== "handoff"
      && visibleMessages.some(m => m.id === t.origin && m.task && !m.withdrawn))
    : [];
  const showAssistantEntry = !visibleMessages.length && !a && !r.team && state.actorRole !== "viewer";
  if (messageView().page !== "room") return mailboxPage();
  const v = messageView();
  // A filtered-out conversation must never keep an active send box.
  if ((v.filter === "group" && !r.team) || (v.filter === "dm" && !a)) {
    const group = v.filter === "group";
    const title = group ? "群聊" : "私信";
    return head(title, "选择左侧对话继续") + '<section class="timeline scrollarea">' +
      empty(group ? "members" : "agents", group ? "和几位助手一起工作" : "单独和助手聊",
        group ? "选择一个群，或邀请助手加入新群。" : "选择一位助手，在私信里直接提问。",
        state.actorRole === "viewer" ? "" : button(group ? "新建协作群" : "找助手",
          group ? "crew-create" : "assistant-open", "", "btn primary")) + "</section>";
  }
  if (v.visit !== r.id) {
    v.visit = r.id;
    const pref = readerPrefs(r, messageReader());
    const first = r.messages
      .slice(pref.read || 0)
      .find(
        (m, i) =>
          !isOwn(m, messageReader()) ||
          (pref.read || 0) + i + 1 === pref.manual,
      );
    v.unreadStart = first?.id || "";
  }
  return (
    head(
      r.name,
      r.team ? r.team.assistants.length + " 位助手 · 群协调人 " + (assistant(r.team.lead)?.name || "未设置") :
        a ? a.engine === "local" ? "私信 · 本地归档" :
          (a.modelSelection || modelCatalog().length ? "私信" : "私信 · " + (engineNames[a.engine] || "助手")) :
          "频道 · 直接发送给成员，@ 助手请它回答",
      (r.team ? ib("members", "群成员", "crew-edit") : "") +
      (returnChannel ? button("返回原频道", "assistant-return", returnChannel.id, "textbtn") : "") +
        (v.unreadStart ? button("跳到未读", "jump", v.unreadStart, "textbtn") : "") +
        ib("inbox", "收件箱", "mail.page", "inbox") +
        (v.returnPending ? button("返回待我处理", "pending.back", v.returnPending, "textbtn") : "") +
        (!v.returnPending && v.returnInbox ? button("返回收件箱", "mail.page", "inbox", "textbtn") : "") +
        ib("search", "搜索当前对话", "mail.search") +
        ib("docs", "对话资料", "mail.info", r.id + ":files") +
        ib("settings", "对话选项", "mail.room", r.id),
    ) +
    (r.messages.some((m) => m.pinned)
      ? '<div class="pinned">' +
        icon("pin") +
        r.messages
          .filter((m) => m.pinned)
          .map((m) => button(esc(m.body.slice(0, 28)), "jump", m.id, "textbtn"))
          .join("") +
        "</div>"
      : "") +
    '<section class="timeline scrollarea">' +
    (visibleMessages.length
      ? visibleMessages.map(
            (m, i) =>
              (!i || dayLabel(m.at) !== dayLabel(visibleMessages[i - 1].at)
                ? '<div class="dayline">' + esc(dayLabel(m.at)) + "</div>"
                : "") +
              (v.unreadStart === m.id
                ? '<div class="maildivider">未读消息</div>'
                : "") +
              message(m, visibleMessages[i - 1], topics),
          )
          .join("")
      : empty(
          a ? "agents" : "hash",
          r.team ? "想让大家一起做什么？" : a ? "给" + a.name + "发条消息" : showAssistantEntry ? "要请哪位助手帮忙？" : r.name,
          r.team ? "确认分工后，助手分别交稿，由总控在这里汇总。" : a ? a.role : showAssistantEntry ? "想单独聊，选一位助手。需要几位一起完成，就建一个群。" : state.actorRole === "viewer" ? "当前仅可查看。成员发言后，消息会显示在这里。" : "在下方发送第一条消息，或点 @ 助手请它回答。",
          showAssistantEntry
            ? (assistantsWithPrivateChat().length
              ? button(icon("agents") + " 按职责找助手", "assistant-open", "", "btn primary") +
                button("新建协作群", "crew-create", "", "btn")
              : button("查看助手", "tab", "agents", "btn primary"))
            : firstPrivateActions(r, a),
          r.team ? r.team.assistants.slice(0,4).map(id => portrait(assistant(id))).join("") :
          a ? portrait(a) : showAssistantEntry ? portrait({ shape: "星环", tone: "墨黑" }) : "",
        )) +
    "</section>" + latest("main") +
    '<form class="composer" id="composer">' +
    licenseUI.banner() +
    (pending.length === 1 && !parent
      ? button(icon("reply") + " 回到待答复的问题", "question.focus", pending[0].id, "textbtn question-jump") : "") +
    (parent
      ? '<div class="contextchip">回复 ' +
        esc(parent.body.slice(0, 45)) +
        ib("close", "取消回复", "unreply") +
        "</div>"
      : "") +
    (inputDocs.length
      ? '<div class="contextchip">引用 ' +
        inputDocs.map(i => !invalidReference(i) ? esc(documentIdentity(S(),doc(i))) : "引用已失效，请重新选择").join("、") +
        ib("close", "移除引用", "unattach") +
        "</div>"
      : "") +
    webSources.chips(webRoomDraft(r), r.assistantId) +
    '<textarea id="draft" aria-label="消息或任务要求" rows="2" placeholder="' +
    (a
      ? (returnChannel || !visibleMessages.length
        ? "想请" + esc(a.name) + "做什么？"
        : "给" + esc(a.name) + "发消息…")
      : r.team ? "发消息给群成员…" : "给频道发消息，或 @ 一位助手提问…") +
    '">' +
    '\n' + esc(drafts.get(r.id) || "") +
    '</textarea><div id="draftMentions" class="checks" aria-label="提及助手" hidden></div><div class="composefoot">' +
    '<span id="messageModelPicker"></span><div class="compose-tools">' +
    ib("smile", "表情", "emoji-pick") +
    ib("image", "图片或视频", "mailUpload") +
    ib("plus", "引用资料", "attach") +
    (!a && state.actorRole !== "viewer"
      ? button("@ 助手", "mention.start", "", "textbtn") + button("投票", "poll.create", "", "textbtn")
      : "") +
    (!r.team || parent || state.actorRole === "viewer"
      ? button(icon("tasks") + " 派任务", "assign", "", "textbtn") : "") +
    '</div><div class="compose-actions">' +
    (r.team && !parent && state.actorRole !== "viewer" ? button("安排分工", "team.preview", "", "btn") : "") +
    '<button class="send" aria-label="发送" title="Enter 发送，Shift + Enter 换行">' +
    icon("send") +
    '</button></div>' +
    (r.team && !parent && state.actorRole !== "viewer"
      ? '<small class="compose-hint" data-group-send role="status" title="Shift + Enter 换行，安排分工需另行确认">' +
        esc(groupSendHint(r, drafts.get(r.id) || "")) + '</small>'
      : '<small class="compose-hint">Enter 发送 · Shift Enter 换行</small>') +
    "</div></form>"
  );
}
function mailboxPage() {
  const s = S(),
    v = messageView(),
    reader = messageReader();
  const inbox = v.page === "inbox",
    topics = v.page === "topics";
  const title = inbox ? "收件箱" : topics ? "话题" : "收藏的消息";
  const pending = inbox ? state.spaces.flatMap(space => pendingFor(space).actions) : [];
  const actionList = inbox && v.inboxMode === "pending";
  const participated = inbox && v.inboxMode === "participated";
  const items = [];
  if (inbox && !actionList) {
    const threadIndex = new Map();
    items.push(...personalInbox().filter(i => {
      if (v.onlyNew && !i.unseen) return false;
      if (!participated) return true;
      if (!threadIndex.has(i.room.id)) threadIndex.set(i.room.id, roomThreads(i.room));
      const { rootOf, threads } = threadIndex.get(i.room.id);
      return threads.get(rootOf.get(i.message.id))?.some(message => isOwn(message, reader) &&
        !message.withdrawn && !message.deleted);
    }));
  }
  else if (!inbox)
    for (const room of s.channels) {
      if (topics) {
        for (const rows of roomThreads(room).threads.values())
          if (rows.length > 1)
            items.push({
              room,
              message: rows[0],
              count: rows.length - 1,
              latest: rows.at(-1).at,
            });
      } else {
        const saved = new Set(readerPrefs(room, reader).saved || []);
        items.push(
          ...room.messages
            .filter((m) => saved.has(m.id))
            .map((message) => ({ room, message })),
        );
      }
    }
  items.sort((a, b) =>
    (b.latest || b.message.at).localeCompare(a.latest || a.message.at),
  );
  return (
    head(
      title,
      inbox
        ? "提及、回复及关注的关键词"
        : topics
          ? "按原始消息汇总回复"
          : "当前空间中你收藏的消息",
      inbox
        ? (actionList ? "" : button("关键词", "mail.keywords") + button("全部已读", "mail.seen"))
        : "",
    ) +
    (inbox
      ? '<div class="filters">' +
        button(
          "全部",
          "mail.inboxFilter",
          "all",
          "chip " + (!v.onlyNew && !actionList && !participated ? "active" : ""),
        ) +
        button(
          "未读",
          "mail.inboxFilter",
          "new",
          "chip " + (v.onlyNew && !actionList ? "active" : ""),
        ) +
        button("待我处理" + (pending.length ? " · " + pending.length : ""), "mail.inboxFilter", "pending",
          "chip " + (actionList ? "active" : "")) +
        button("我参与", "mail.inboxFilter", "participated", "chip " + (participated ? "active" : "")) +
        "</div>"
      : "") +
    '<div class="scrollarea listing">' +
    (actionList ? (pending.map(row => '<article class="record mailrecord pending-action"><div><small>' +
        esc([row.spaceName, row.room, row.assistant, row.label].filter(Boolean).join(" · ")) +
        '</small><p>' + esc(row.title) + '</p><small>' + esc(row.detail) + '</small></div>' +
        button(row.kind === "write" ? "核对写入" : row.origin ? "回原话题" : "查看待处理项", "pending.open", row.key, "btn") + '</article>').join("") ||
        empty("chat", "没有需要你处理的事项", "待答复、审批和待核对的回执会留在这里，处理后自动移除。")) :
      items.length
      ? items
          .map(
            (i) =>
              '<article class="record mailrecord">' +
              (i.room.assistantId ? desk.face(i.room.name, i.room.assistantId) : avatar(i.room.name, "iris")) +
              '<div><button class="recordlink" data-act="' +
              (topics ? "mail.topic" : "mail.found") +
              '" data-id="' +
              i.room.id +
              ":" +
              i.message.id +
              '">' +
              esc(i.message.body.slice(0, 100)) +
              "</button><small>" +
              esc(i.room.name) +
              " · " +
              esc(i.message.author) +
              (i.why ? " · " + esc(i.why) : "") +
              (messageDelivery(i.message) ? " · 有稿件" : i.message.docs?.some(id => doc(id) && !doc(id).deletedAt) ? " · 有原件" : "") +
              (topics ? " · " + i.count + " 条回复" : "") +
              " · " +
              date(i.latest || i.message.at) +
              "</small></div>" +
              (inbox && i.unseen
                ? button(
                    "标为已读",
                    "mail.seenOne",
                    i.room.id + ":" + i.message.id,
                    "textbtn",
                  )
                : "") +
              "</article>",
          )
          .join("")
      : empty(
          inbox ? "chat" : topics ? "reply" : "book",
          inbox ? "没有待查看的消息" : topics ? "还没有话题" : "还没有收藏",
          inbox
            ? "回复你的消息、提及和关键词命中会出现在这里。"
            : topics
              ? "回复一条频道或私信消息即可开始话题。"
              : "在消息的「更多」中收藏，稍后可从这里返回原位置。",
        )) +
    "</div>"
  );
}
let readTimer,
  readBusy = false,
  holdUnread = "";
function queueVisibleRead() {
  clearTimeout(readTimer);
  if (
    !state ||
    tab !== "chat" ||
    task() ||
    messageView().page !== "room" ||
    document.hidden ||
    !document.hasFocus() ||
    $("#dialog").open ||
    readerReturn?.destination === readerContext() ||
    holdUnread === sid + ":" + roomId
  )
    return;
  const timeline = $(".timeline");
  if (!timeline) return;
  readTimer = setTimeout(async () => {
    if (
      readBusy ||
      !timeline.isConnected ||
      document.hidden ||
      !document.hasFocus() ||
      $("#dialog").open
    )
      return;
    const r = room(),
      p = readerPrefs(r, messageReader()),
      bounds = timeline.getBoundingClientRect();
    const visible = [...timeline.querySelectorAll(".message")]
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.top < bounds.bottom && rect.bottom > bounds.top;
      })
      .at(-1);
    if (!visible) return;
    const id = visible.id.slice(4),
      index = r.messages.findIndex((m) => m.id === id);
    if (index + 1 <= (p.read || 0)) return;
    readBusy = true;
    try {
      await cmd("mailbox.read", { channel: r.id, id, epoch: p.epoch || 0 });
    } catch (e) {
      toast(userError(e));
    } finally {
      readBusy = false;
    }
  }, 350);
}
const boardFilters = new Map();
function boardOptions() {
  return (
    boardFilters.get(S().id) || {
      mode: "sessions",
      query: "",
      days: 0,
      engine: "",
      assistant: "",
    }
  );
}
function listView() {
  const s = S();
  if (tab === "tasks") {
    const opts = boardOptions();
    if (opts.mode === "items") return planning.board();
    const list = s.tasks
      .filter(
        (t) =>
          (filter === "全部"
            ? t.status !== "archived"
            : (t.conversationWork && t.status === "review" ? "可续聊" : statusName[t.status]) === filter) &&
          (!opts.engine || opts.engine === t.engine) &&
          (!opts.assistant || opts.assistant === t.assistant) &&
          (!opts.days ||
            Date.now() - Date.parse(t.updated) < opts.days * 86400000) &&
          (!opts.query ||
            [t.title, t.prompt, assistant(t.assistant)?.name, ...t.notes]
              .join(" ")
              .toLocaleLowerCase()
              .includes(opts.query.toLocaleLowerCase())),
      )
      .sort(
        (a, b) =>
          Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
          b.updated.localeCompare(a.updated),
      );
    const filters = [
      "全部",
      "排队中",
      "执行中",
      "等你答复",
      "可续聊",
      "待验收",
      "已暂停",
      "执行失败",
      "已验收",
      "已归档",
    ];
    return (
      head(
        "会话工作台",
        "跟踪执行、补充要求和验收交付",
        button("新任务", "assign", "", "btn primary"),
      ) +
      '<div class="filters">' +
      button(
        "会话全景",
        "session-board",
        "sessions",
        "chip " + (opts.mode === "sessions" ? "active" : ""),
      ) +
      button(
        "助手全景",
        "session-board",
        "agents",
        "chip " + (opts.mode === "agents" ? "active" : ""),
      ) +
      button("事项看板", "session-board", "items", "chip") +
      button(
        "筛选" +
          (opts.query || opts.engine || opts.days || opts.assistant
            ? " · 已启用"
            : ""),
        "session-filters",
        "",
        "chip",
      ) +
      '</div><div class="filters">' +
      filters
        .map((x) =>
          button(esc(x), "filter", x, "chip " + (filter === x ? "active" : "")),
        )
        .join("") +
      '</div><div class="scrollarea listing">' +
      (list.length
        ? opts.mode === "agents"
          ? s.assistants
              .map((a) => {
                const tasks = list.filter((t) => t.assistant === a.id);
                if (!tasks.length) return "";
                return (
                  '<section class="assistant-overview"><h3>' +
                  esc(a.name) +
                  "</h3><small>" +
                  tasks.length +
                  " 个会话 · " +
                  tasks.filter((t) => t.status === "running").length +
                  " 个执行中 · " +
                  tasks.reduce((sum, t) => sum + t.versions.length, 0) +
                  " 稿交付</small>" +
                  tasks.map(taskCard).join("") +
                  "</section>"
                );
              })
              .join("")
          : list.map(taskCard).join("")
        : empty(
            "tasks",
            "这里还没有" + (filter === "全部" ? "任务" : filter + "的任务"),
            "从频道派发的工作会显示在这里。",
          )) +
      "</div>"
    );
  }
  if (tab === "agents" && skillShelf) return skillsView();
  if (tab === "agents")
    return (
      head(
        "空间助手",
        "职责、工作方式与引擎",
        button("空间技能", "rules.library") +
          (managesSkills()
            ? button("新建助手", "agent", "", "btn primary")
            : ""),
      ) +
      '<div class="scrollarea listing">' +
      s.assistants
        .map(
          (a) =>
            '<article class="record">' +
            portrait(a) +
            "<div><b>" +
            esc(a.name) +
            "</b><p>" +
            esc(a.role) +
            "</p><small>" +
            esc(engineNames[a.engine]) +
            (a.skillIds?.length ? " · " + a.skillIds.length + " 项技能" : "") +
            '</small></div><div class="actions">' +
            button(
              "私信",
              "room",
              s.channels.find((c) => c.assistantId === a.id).id,
            ) +
            (managesSkills() ? button("编辑", "agent", a.id) : "") +
            "</div></article>",
        )
        .join("") +
      "</div>"
    );
  if (tab === "docs") return library.catalog();
  if (tab === "clock") return operations.scheduleView();
  return publisher.catalog();
}
const turnModes = new Map();
const steeringAvailable = t => online && state.actorRole !== "viewer" &&
  t.status === "running" && Number.isSafeInteger(t.steerEpoch) && t.steerEpoch === t.epoch;
function steerReceipt(t) {
  const status = t.steerReceipt?.status;
  const text = { pending: "等待引擎确认", accepted: "引擎已在本轮接收引导", queued: "本轮未接收 · 已排队",
    unknown: "本轮接收情况未知 · 等你决定" }[status];
  return text ? '<small class="steer-receipt" role="status">' + text + '</small>' : "";
}
function turnMode(t) {
  const selection = turnModes.get(t.id);
  if (!steeringAvailable(t) && selection === undefined)
    return t.status === "running" ? '<small>补充要求排在下一轮</small>' : "";
  const lost = selection !== undefined && (!steeringAvailable(t) || selection !== t.epoch);
  return '<select id="turnMode" aria-label="发送方式"><option value="queue">排在下一轮</option>' +
    '<option value="steer"' + (selection !== undefined ? ' selected' : "") + '>' +
    (lost ? "本轮引导已不可用" : "引导本轮") + '</option></select>';
}
function sessionSource(source) {
  const original = S().channels.find((room) => room.id === source.channel)?.messages
    .find((message) => message.id === source.id && !message.withdrawn);
  return original
    ? button("原消息 · " + esc(source.author), "found", source.channel + ":" + source.id, "quote")
    : '<small>' + esc(source.author + " · " + date(source.at)) + "</small>";
}
function sessionQueue(t) {
  const queue = t.followups || [];
  if (!queue.length && !t.queueHeld) return "";
  const writable = state.actorRole !== "viewer";
  const actions = (item, index) => {
    if (item.steerUncertain) return "<small>接收情况未知，等你决定</small>" + (writable ?
      button("重新排队", "session-requeueSteer", item.id, "textbtn") +
      button("撤回至输入框", "session-recall", item.id, "textbtn") : "");
    if (t.status === "running" && item.steerEpoch === t.epoch)
      return "<small>等待引擎确认</small>";
    if (!writable) return "";
    const moves = [];
    if (index) moves.push(button("上移", "session-up", item.id, "textbtn"));
    if (index + 1 < queue.length)
      moves.push(button("下移", "session-down", item.id, "textbtn"));
    if (["running", "queued", "review"].includes(t.status))
      moves.push(button("优先处理", "session-jump", item.id, "textbtn"));
    moves.push(button("撤回至输入框", "session-recall", item.id, "textbtn"));
    return moves.join("");
  };
  return (
    '<section class="session-queue"><div class="sectiontitle"><h3>待发送 · ' +
    queue.length +
    "</h3>" +
    (writable ? button(
      t.queueHeld ? "恢复队列" : "暂停队列",
      "session-hold",
      t.id,
      "textbtn",
    ) : "") +
    "</div>" +
    (t.queueHeld ? "<small>队列已暂停。当前轮次可以完成。</small>" : "") +
    "<ol>" +
    queue
      .map(
        (item, i) =>
          '<li><p class="prose">' +
          esc(item.text) +
          "</p>" +
          (item.modelSelection ? chatModelReceipt({ [t.assistant]: item.modelSelection }) : "") +
          (item.sourceMessage ? sessionSource(item.sourceMessage) : "") +
          '<div class="actions">' + actions(item, i) +
          "</div></li>",
      )
      .join("") +
    "</ol></section>"
  );
}
function assistantEngineField(value) {
  // A hosted route is selected separately. The assistant's legacy engine is used only without a model reference.
  const options = Object.entries(engineNames).filter(([id]) => id !== "openai");
  const legacy = select("执行引擎", "engine", discovery.engineOptions(options),
    options.some(([id]) => id === value?.engine) ? value.engine : "codex");
  return modelCatalog().length || value?.modelSelection
    ? "<details><summary>未选模型时的本机引擎</summary>" + legacy + "</details>" : legacy;
}
function modelFields(engine, value = {}) {
  const options = [
    ["", "引擎默认"],
    ["low", "低"],
    ["medium", "中"],
    ["high", "高"],
    ["xhigh", "很高"],
  ];
  if (engine === "claude") options.push(["max", "最高"]);
  return (
    '<label>模型名称（可留空）<input name="model" maxlength="120" placeholder="使用引擎默认模型" value="' +
    esc(value?.model) +
    '"></label>' +
    (engine === "kimi"
      ? ""
      : select("推理强度", "effort", options, value?.effort || ""))
  );
}
function attachmentStatus(d, { place } = {}) {
  if (!d.attachmentReadings?.length) return "";
  const run = findTask(d.task);
  const source = S().channels.find(c => c.id === run?.channel)?.messages.find(m => m.id === run?.origin);
  const mayContinue = !run?.teamOrigin && run?.status === "review" && run.versions.at(-1) === d.id && source && !source.withdrawn &&
    state.actorRole !== "viewer" && (messageReader() === "owner" || source.authorId === messageReader());
  const pending = d.attachmentReadings.filter(row => row.pending && !run?.revokedInputs?.includes(row.id) &&
    doc(row.id) && !doc(row.id).deletedAt).length;
  return (place ? '<details class="turn-activity attachment-status" ' + (pending ? 'open ' : '') +
    'data-log-view="' + esc(place + "-readings-" + d.id) + '"><summary>' +
    (pending ? "有 " + pending + " 份原件未读取" : "本轮原件读取情况") + '</summary>' :
    '<div class="attachment-status" role="group" aria-label="本轮附件读取情况">') +
    d.attachmentReadings.map(row => {
      const file = doc(row.id);
      const revoked = run?.revokedInputs?.includes(row.id);
      if (!file || file.deletedAt || revoked) return '<div>一份原件不可访问</div>';
      let actions = "";
      if (mayContinue && row.pending) {
        actions = button(file.original ? "查看转录" : "补充转录", "chat.recording", row.id + ":" + run.id);
        if (file.original) actions += button("用转录继续核对", "chat.useTranscript", d.id + ":" + row.id);
      }
      return '<div><span>' + esc(row.title) + " · " + esc(row.detail) + "</span>" + actions + "</div>";
    }).join("") + (place ? "</details>" : "</div>");
}
function chatDocumentCard({ name, path, format, revision, source, id, fileIndex, actionIcon = "docs" }) {
  const meta = [format.type, "v" + revision, source, format.mode].filter(Boolean).join(" · ");
  const attributes = fileIndex === undefined ? "" :
    'data-file-index="' + fileIndex + '" data-file-revision="' + revision + '" ';
  return button(icon(actionIcon) + '<span><strong>' + esc(name) + '</strong><small>' + esc(meta) + '</small>' +
    (path ? '<small class="chat-file-path">' + esc(path) + '</small>' : "") + '</span>' + icon("arrow"),
    "doc", id, "version delivery-link chat-file-row").replace("<button ", "<button " + attributes);
}
function chatAttachments(m) {
  if (m.withdrawn || m.deleted) return "";
  return (m.docs || []).map(doc).filter(d => d && !d.deletedAt).map(d => {
    const target = documentTarget(d), screenshot = m.runningObservation?.screenshot === d.id;
    return chatDocumentCard({ name: d.blob ? fileName(d.title) : d.title, id: d.id, revision: target.revision,
      format: documentPresentation(d.title, { mime: d.blob?.mime, body: !d.blob, screenshot }),
      source: screenshot ? "本机运行页" : "消息附件", actionIcon: "clip" });
  }).join("");
}
function chatFileRows(d, source = assistant(findTask(d.task)?.assistant)?.name || "会话交付") {
  return deliveryFiles(d).map(file => chatDocumentCard({
    name: file.name, path: file.showPath ? file.path : "", format: documentPresentation(file.path, {
      body: file.fileIndex === -1, editable: state.actorRole !== "viewer",
    }),
    revision: file.revision, id: file.docId, fileIndex: file.fileIndex, source,
  })).join("");
}
function deliveryCard(d) {
  if (d.markdownSource) return chatFileRows(d);
  return attachmentStatus(d) + button(icon("docs") + '<span><small>本轮交付 · 第 ' + Number(d.version) +
    ' 稿</small><strong>' + esc(documentTitle(d)) + '</strong></span>' +
    (d.files?.length ? '<small>' + d.files.length + ' 个文件</small>' : "") +
    icon("arrow"), "doc", d.id, "version delivery-link");
}
function activityDetails(key, title, entries, open = false) {
  if (!entries?.length) return "";
  return '<details class="desk-log turn-activity" data-log-view="' + esc(key) + '"' + (open ? " open" : "") +
    '><summary>' + esc(title) + ' · ' + entries.length + ' 条</summary><ol class="events">' +
    entries.map((e) => '<li id="session-event-' + e.index + '"><time>' + time(e.at) +
      '</time><span>' + esc(e.text) + '</span></li>').join("") + '</ol></details>';
}
function supplements(notes) {
  return notes.map((note) => '<div class="turn-input"><small>补充要求</small><p>' +
    esc(note) + '</p></div>').join("");
}
function sessionTurns(t, activity) {
  let previousNotes = 0;
  const turns = t.versions.map((id, index) => {
    const delivery = doc(id);
    if (!delivery) return "";
    const measurement = measuredRun(t, delivery);
    const additions = (delivery.notes || []).slice(previousNotes);
    previousNotes = delivery.notes?.length || 0;
    return (
      '<section class="desk-turn" id="turn-' +
      esc(id) +
      '" aria-label="第 ' +
      (index + 1) +
      ' 轮">' +
      supplements(additions) +
      "<header>" +
      desk.face(assistant(t.assistant)?.name || "助手", t.assistant) +
      "<b>" +
      esc(assistant(t.assistant)?.name) +
      "</b><span>第 " +
      (index + 1) +
      " 稿</span><time>" +
      date(delivery.created) +
      "</time></header>" +
      activityUI.trace(t, "session", delivery) +
      bubble({ id, body: delivery.body }) +
      (measurement && !t.conversationWork ? '<p class="turn-meter">' + esc(measurement) + '</p>' : "") +
      deliveryCard(delivery) +
      '<div class="desk-turn-actions">' +
      button("复制", "turn-copy", id, "textbtn") +
      (!t.conversationWork ? button("从此稿派生", "branch", id, "textbtn") : "") +
      (!t.conversationWork && state.actorRole !== "viewer" ? button("记为事项", "plan.fromDelivery", id, "textbtn") : "") +
      (state.actorRole !== "viewer" ? button("分享本轮", "study.share", id, "textbtn") : "") +
      "</div></section>"
    );
  });
  const rail =
    t.versions.length > 1
      ? '<nav class="turn-index" aria-label="轮次">' +
        t.versions
          .map(
            (id, i) =>
              '<button title="第 ' +
              (i + 1) +
              ' 轮" aria-label="第 ' +
              (i + 1) +
              ' 轮" data-act="turn-jump" data-id="' +
              esc(id) +
              '"></button>',
          )
          .join("") +
        "</nav>"
      : "";
  return rail + turns.join("") + supplements((t.notes || []).slice(previousNotes));
}
function runReceipt(t) {
  const current = t.usage?.find(run => run.epoch === t.epoch);
  const recent = current || (t.status !== "running" ? t.usage?.at(-1) : undefined);
  if (!recent) return "";
  const model = recent.reportedModel ? "实际模型 " + recent.reportedModel : "实际模型未上报";
  const usage = recent.counts ? "输入 " + recent.counts.input + " · 输出 " + recent.counts.output +
    (recent.counts.cacheRead == null ? "" : " · 缓存命中 " + recent.counts.cacheRead) + " token" : "用量未上报";
  return '<small class="session-usage">' + esc(model + " · " + usage) + '</small>';
}
function taskView() {
  const t = task(),
    s = S();
  const activity = turnActivity(t, t.versions.map(doc));
  if(t.teamOrigin) return head(t.title, "协作步骤 · 由原话题统一管理",
    button("回原消息", "origin", t.id) + button("查看过程", "trace.open", traceKey({ taskId: t.id }))) +
    '<div class="scrollarea detailview">'+status(t)+runReceipt(t)+'<p class="prose">'+esc(t.prompt)+'</p>'+
    t.inputs.map(d=>button(esc(d.title),"doc",d.id)).join("") + '<p>'+
    t.versions.map(id=>deliveryCard(doc(id))).join("")+'</p>'+
    activityDetails(t.id+"-team","会话动态",activity.history,true)+'</div>';
  const origin = s.channels.find((r) => r.id === t.channel);
  const author = origin?.messages.find((m) => m.id === t.origin)?.author;
  let controls = "";
  if (t.status === "review" && !t.conversationWork)
    controls =
      button("通过验收", "accept", t.id, "btn primary") +
      button("退回修改", "revise", t.id);
  if (["queued", "running"].includes(t.status))
    controls =
      button("暂停", "pause", t.id) +
      (t.status === "queued" ? button("移到队首", "prioritize", t.id) : "");
  if (["paused", "failed"].includes(t.status))
    controls = button("继续执行", "resume", t.id, "btn primary");
  if (t.status === "accepted") controls = button("归档", "archive", t.id);
  if (t.status === "waiting" && !t.conversationWork)
    controls = button(
      t.question?.kind === "handoff" ? "查看本人操作" : "答复问题",
      "answer",
      t.id,
      "btn primary",
    );
  if (t.conversationWork && t.status === "waiting")
    controls = button("到原消息答复", "origin", t.id, "btn primary");
  const replies = t.conversationWork ? origin?.messages.filter(row =>
    row.relatedTask === t.id && !row.withdrawn && !row.deleted && row.turnState === "answer") || [] : [];
  return (
    head(
      t.title,
      assistant(t.assistant)?.name +
        " · " +
        (t.modelSelection ? modelDisplay(modelCatalog(), t.modelSelection).label : t.model || engineNames[t.engine]) +
        (t.effort ? " · " + t.effort : "") +
        (state.localClient && t.repository?.head ? " · Git 快照 " + t.repository.name + " @" +
          (t.baseCommit || t.repository.head).slice(0, 9) : ""),
      button("回原消息", "origin", t.id) +
        button("查看过程", "trace.open", traceKey({ taskId: t.id })) +
        ib("settings", "会话操作", "session-menu", t.id),
    ) +
    '<div class="scrollarea detailview"><div class="sectiontitle"><span>' +
    (t.externalSession ? "首句摘要" : "工作要求") + "</span>" +
    status(t) +
    '</div><div class="turn-input turn-prompt"><small>' + esc([author, origin?.name].filter(Boolean).join(" · ") || "工作要求") +
    '</small><p class="prose" id="session-prompt">' +
    esc(t.prompt) +
    "</p></div>" +
    discovery.history(t) +
    (t.fde && s.loops.some((loop) => loop.id === t.fde.loopId)
      ? button("回问题闭环", "fde.open", t.fde.loopId) : "") +
    (t.messageSources?.length ? '<details class="fde-session-sources"><summary>投递来源（' +
      t.messageSources.length + '）</summary><ul class="fde-rows">' +
      t.messageSources.map((source) => "<li>" + sessionSource(source) + "</li>").join("") + "</ul></details>" : "") +
    (t.inputs.length
      ? "<h3>任务资料</h3>" +
        t.inputs
          .map((d) => button(icon("docs") + " " + esc(d.title), "doc", d.id) +
            (t.chatAttachments && doc(d.id)?.blob && state.actorRole !== "viewer" &&
              (messageReader() === "owner" || origin?.messages.find(m => m.id === t.origin)?.authorId === messageReader())
              ? button("撤回 " + esc(d.title) + " 的会话授权", "chat.revokeAttachment", t.id + ":" + d.id, "textbtn") : ""))
          .join("")
      : "") +
    (t.status === "waiting" ? '<div class="turn-attention"><strong>' +
      (t.question?.kind === "handoff" ? "需要本人操作" : "需要你决定") + "</strong><p>" +
      esc(t.question?.text || "请答复后继续执行。") + "</p></div>" : "") +
    (t.status === "failed" ? '<div class="turn-attention"><strong>执行中断</strong><p>' +
      esc(failureNotice(t.events.findLast((e) => e.kind === "error")?.body)) + "</p></div>" : "") +
    (t.diagnostic ? "<p>llama.cpp · " + esc(t.diagnostic.model) + " · 温度 " + t.diagnostic.temperature +
      " · 审查总预算 " + t.diagnostic.maxTokens + " token</p>" : "") +
    (t.budgetStop ? '<div class="turn-attention"><strong>审查已暂停</strong><p>' +
      esc(t.budgetStop) + "</p></div>" : "") +
    '<div class="actionrow">' +
    (state.actorRole === "viewer" ? "" : controls) +
    (["paused", "failed"].includes(t.status) && t.question?.kind !== "handoff" ?
      "<small>继续执行将从已保存的上下文开始一次新尝试。</small>" : "") +
    steerReceipt(t) + runReceipt(t) +
    pendingFor(S()).actions.filter(row => row.task === t.id).map(row =>
      button(row.label, "pending.handle", row.key, "contextchip")).join("") +
    (messageView().returnPending ? button("返回待我处理", "pending.back", messageView().returnPending, "textbtn") : "") +
    (!t.conversationWork && state.actorRole !== "viewer" ? button("派生任务", "fork", t.id) : "") +
    (!t.conversationWork && state.actorRole !== "viewer" &&
    ["running", "queued", "paused", "review", "failed"].includes(t.status)
      ? button("转交本人操作", "human-step", t.id)
      : "") +
    "</div>" +
    sessionQueue(t) +
    (t.conversationWork ? replies.map(row => bubble(row)).join("") + activityUI.stream(t) : planning.session(t)) +
    sessionTurns(t, activity) +
    activityDetails(t.id + "-history-" + t.status + "-" + Number(study.foldExecution(t)),
      "会话动态", activity.history, t.status === "running" && !study.foldExecution(t)) +
    "</div>" +
    (state.actorRole !== "viewer" && !["accepted", "archived"].includes(t.status)
      ? '<form id="noteform" class="composer">' + licenseUI.banner() +
        '<textarea id="note" aria-label="补充要求" rows="2" placeholder="' +
        (t.externalSession || t.conversationWork ? "继续这段对话…" : "补充要求…") + '">' +
        esc(drafts.get(study.draftKey(t.id)) || "") +
        '</textarea>' +
        '<div class="composefoot">' + turnMode(t) +
        (!t.modelSelection && !modelCatalog().length && t.engine !== "local" ? button("模型设置", "session-model", t.id, "textbtn") : "") +
        '<span id="sessionModelPicker"></span><button class="send" aria-label="提交补充"' +
        (licenseUI.blocked() ? " disabled" : "") + ">" +
        icon("send") +
        "</button></div></form>"
      : "")
  );
}
const publisher = createPublisher({
  getSpace: S,
  getState: () => state,
  esc,
  icon,
  head,
  empty,
  button,
  date,
  select,
  modal,
  cmd,
  toast,
  changeTab,
});
const library = createLibrary({
  getSpace: S,
  getState: () => state,
  esc,
  icon,
  head,
  empty,
  button,
  date,
  modal,
  cmd,
  toast,
  openDoc,
  finalDeliveryButton: publisher.finalDeliveryButton,
});
const reviewDock = createReview({ modal, toast, openDoc, getSpace: S });
// A push may rebuild a message, but must not move a selection onto changed text.
function messageSelection() {
  const selection = getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const root = range.startContainer.parentElement?.closest("#main article.message[id]");
  if (!root?.contains(range.endContainer)) return;
  const path = node => {
    const indices = [];
    while (node !== root) {
      indices.unshift([...node.parentNode.childNodes].indexOf(node));
      node = node.parentNode;
    }
    return indices;
  };
  const start = path(range.startContainer), end = path(range.endContainer);
  const before = range.toString(), startOffset = range.startOffset, endOffset = range.endOffset;
  return () => {
    const current = document.getElementById(root.id);
    const find = indices => indices.reduce((el,i) => el?.childNodes[i], current);
    const a = find(start), b = find(end);
    if (!a || !b) return;
    try {
      const copy = new Range();
      copy.setStart(a, startOffset);
      copy.setEnd(b, endOffset);
      if (copy.toString() === before) {
        selection.removeAllRanges();
        selection.addRange(copy);
      }
    } catch { /* Updated or withdrawn content is not reselected. */ }
  };
}
function render() {
  if (!state) return;
  webSources.contextChanged();
  runningPreview.contextChanged();
  queueMicrotask(noteCheck.mount);
  render.rememberScroll?.();

  const active = document.activeElement,
    focus = active?.id,
    sel = active?.selectionStart,
    end = active?.selectionEnd;
  const oldScope = active?.closest("#rail,#side,#main,#inspect")?.id;
  const oldAction = oldScope && active?.dataset.act;
  const draftField = active?.form?.id === "fde-diagnosis-form" ? active.name : "";
  const fdeScroll = new Map([...document.querySelectorAll("[data-fde-scroll]")]
    .map((pane) => [pane.dataset.fdeScroll, pane.scrollTop]));
  const oldId = active?.dataset.id ?? "";
  const reference = $("#main .session-reference");
  const referenceScroll = reference?.scrollTop || 0;
  const logs = new Map([...document.querySelectorAll("#main .turn-activity, #inspect .turn-activity")].map((el) => [el.dataset.logView, el.open]));
  const focusedLog = active?.closest(".turn-activity")?.dataset.logView;
  const priorThread = $(".threadpane");
  const priorThreadView = captureReading(priorThread);
  const area = $("#main .scrollarea"), priorView = captureReading(area);
  const key = JSON.stringify([messageReader(), state.actorRole, sid, tab, roomId, tid, messageView().page]),
    same = render.last === key;
  const restoreSelection = same && messageSelection();
  render.last = key;
  if (answers?.length) answers = answers.filter(a=>S().tasks.some(t=>t.id===a.id && t.status==="running" && t.epoch===a.epoch && !t.revokedInputs?.length));
  if (reading) {
    const visible = doc(reading.id);
    if (reading.context !== readerContext() || !visible || visible.deletedAt ||
        (reading.target && !currentReaderTarget(reading.target) && !readerPane.querySelector(".reader-draft-edit"))) closeReader(false);
    else reading.view?.updateMetadata(visible, readerFinalVersion(visible));
  }
  const view = messageView();
  if (roomId && tab === "chat" && view.page === "room") {
    const saved = drafts.get("recent-topic");
    if (view.thread === undefined && saved?.channel === roomId) view.thread = saved.id;
    if (view.thread && !room().messages.some(m => m.id === view.thread && !m.withdrawn && !m.deleted))
      view.thread = null;
    if (view.thread && (saved?.id !== view.thread || saved.channel !== roomId))
      drafts.set("recent-topic", {channel:roomId, id:view.thread});
    else if (!view.thread && saved) drafts.delete("recent-topic");
  }
  const shell = $("#shell");
  shell.dataset.place = tab;
  const panel = desk.picked(tab);
  const threadVisible =
    tab === "chat" && messageView().page === "room" && !!messageView().thread;
  shell.dataset.panel = panel;
  shell.dataset.hasInspector = String(!!panel || threadVisible);
  nav();
  sidebar();
  for (const led of document.querySelectorAll("#side .space-title .led")) {
    led.classList.toggle("off", !online);
    led.parentElement.append(document.createTextNode(online ? "" : " · 未连接"));
  }
  if (tab !== "plugins")
    $("#side").insertAdjacentHTML(
      "beforeend",
      '<div class="desk-resizer" role="separator" tabindex="0" aria-orientation="vertical" aria-label="调整列表宽度" aria-valuemin="200" aria-valuemax="490"></div>',
    );
  const content = task()
    ? desk.tabstrip(task()) + study.renderPair(task(), taskView())
    : tab === "chat"
      ? chatView()
      : tab === "members" && skillShelf
        ? skillsView()
        : pages[tab]
          ? pages[tab].main(tab)
          : listView();
  const main = $("#main");
  const typing = same && active?.matches("#main #draft") && main.moveBefore;
  if (typing) {
    // Keep Chromium's active text editor connected throughout the update, including IME composition.
    const old = [...main.childNodes];
    const fragment = document.createElement("template");
    fragment.innerHTML = content;
    const replacement = fragment.content.querySelector("#draft");
    if (replacement && !replacement.disabled && replacement.value === active.value) {
      main.append(fragment.content);
      replacement.parentNode.moveBefore(active, replacement);
      active.placeholder = replacement.placeholder;
      replacement.remove();
      for (const child of old) child.remove();
    } else main.replaceChildren(fragment.content);
  } else main.innerHTML = content;
  reflectChatSidebar();
  if (!$("#main .composer") && (task() || ["automation", "items", "tasks"].includes(tab))) {
    const notice = licenseUI.banner();
    if (notice)
      $("#main .scrollarea")?.insertAdjacentHTML("beforebegin", notice);
  }
  botMotion.sync(tab === "chat" && !task() && !threadVisible && messageView().page === "room" ? key : "");
  $("#inspect").innerHTML = desk.panel(tab);
  if (!task()) pages[tab]?.bind?.();
  if (task() && panel === "files")
    reviewDock.mount($("#reviewDockSlot"), S(), task());
  if (tab === "docs" && !task()) library.bindFilters();
  if (panel === "files" && task()?.skills?.length) {
    const section = document.createElement("section");
    section.className = "ig";
    section.innerHTML =
      "<h3>本次使用的技能</h3>" +
      task()
        .skills.map((s) =>
          button(
            esc(s.name) + " · v" + s.version,
            "rules.frozen",
            s.id,
            "textbtn",
          ),
        )
        .join("");
    $("#inspect").append(section);
  }
  renderThreadDock();
  const composerModel = modelContext(room(), replyId);
  if (composerModel) chatModels.mount($("#messageModelPicker"), { ...composerModel, compact: true });
  if (task() && !task().diagnostic && !task().teamOrigin)
    chatModels.mount($("#sessionModelPicker"),
      modelContext(S().channels.find(channel => channel.id === task().channel), "", task()));
  chatModels.finishRender();
  toolsUI.refresh();
  paintAnswers();
  bubbleObserver.disconnect();
  for (const body of document.querySelectorAll(".bubble-frame > .markdownPreview"))
    bubbleObserver.observe(body);
  operations.reflectPermissions($("#shell"));
  $("#rail .railitem.on")?.setAttribute("aria-current", "page");
  $("#side .room.selected")?.setAttribute("aria-current", "page");
  shell.classList.toggle("hiddenInspect", !panel && !threadVisible);
  const next = $("#main .scrollarea");
  const viewStorage = workspaceViews.forCurrent();
  const isTimeline = next?.classList.contains("timeline");
  const scrollKey = "scroll:" + key;
  if (same) {
    for (const el of document.querySelectorAll("#main .turn-activity, #inspect .turn-activity")) {
      if (logs.has(el.dataset.logView)) {
        el.open = logs.get(el.dataset.logView);
        el.querySelector(".trace-button")?.setAttribute("aria-expanded",String(!!el.open));
      }
      if (el.dataset.logView === focusedLog && active?.tagName === "SUMMARY")
        el.querySelector("summary").focus({ preventScroll: true });
    }
    const nextReference = $("#main .session-reference");
    if (reference && nextReference?.dataset.peer === reference.dataset.peer)
      nextReference.scrollTop = referenceScroll;
    for (const pane of document.querySelectorAll("[data-fde-scroll]"))
      pane.scrollTop = fdeScroll.get(pane.dataset.fdeScroll) || 0;
  }
  // Expanded activity rows affect the scroll range. Restore their height before
  // the reading anchor, otherwise a push clamps the reader to the collapsed list.
  if (next) {
    const last = same ? undefined : viewStorage.get(scrollKey);
    const saved = last === "end" ? { follow: true } : Number.isFinite(last) ? { top: last } : null;
    restoreReading(next, same ? priorView : saved, isTimeline);
  }
  const threadPane = $(".threadpane");
  const threadKey = threadPane && "thread-scroll:" + JSON.stringify([roomId, threadPane.dataset.root]);
  if (threadPane) {
    const sameThread = same && priorThread?.dataset.root === threadPane.dataset.root;
    const storedTop = viewStorage.get(threadKey);
    restoreReading(threadPane, sameThread ? priorThreadView :
      Number.isFinite(storedTop) ? { top: storedTop } : null, true);
  }
  webSources.mountReview();
  const rememberScroll = () => {
    if (shell.hidden) return;
    if (next?.isConnected) viewStorage.set(scrollKey,
      isTimeline && next.scrollHeight - next.scrollTop - next.clientHeight < 30 ? "end" : next.scrollTop);
    if (threadPane?.isConnected) viewStorage.set(threadKey, threadPane.scrollTop);
  };
  render.rememberScroll = rememberScroll;
  next?.addEventListener("scroll", rememberScroll, { passive: true });
  threadPane?.addEventListener("scroll", rememberScroll, { passive: true });
  reading?.writing?.refresh();
  if (isTimeline)
    next.addEventListener("scroll", queueVisibleRead, { passive: true });
  queueVisibleRead();
  if (same && draftField) {
    const field = document.getElementById("fde-diagnosis-form")?.elements.namedItem(draftField);
    field?.focus({ preventScroll: true });
    if (sel !== null && sel !== undefined) field?.setSelectionRange(sel, end);
  } else if (
    active?.matches("input[type=search],input[type=text],textarea") &&
    focus &&
    same
  ) {
    const el = document.getElementById(focus);
    if (el && el !== active) {
      el.focus({ preventScroll: true });
      el.setSelectionRange(sel, end);
    }
  } else if (same && focus === "libraryKind")
    document.getElementById(focus)?.focus({ preventScroll: true });
  else if (same && active?.classList.contains("document-source-anchor"))
    document.getElementById(active.id)?.focus({ preventScroll: true });
  else if (same && oldAction) {
    const buttons = [
      ...document.getElementById(oldScope).querySelectorAll("[data-act]"),
    ];
    (
      buttons.find(
        (b) => b.dataset.act === oldAction && (b.dataset.id ?? "") === oldId,
      ) || document.querySelector("#main .panehead button:last-child")
    )?.focus({ preventScroll: true });
  }
  if (restoreSelection) restoreSelection();
}
function changeTab(name) {
  if ($("#dialog").open) $("#dialog").close();
  if (name !== "agents") skillShelf = false;
  tab = { agents: "members", clock: "automation" }[name] || name;
  recordPlace(tab);
  if (tab === "plugins") document.body.classList.remove("menuopen");
  tid = "";
  docId = "";
  replyId = "";
  document.body.classList.remove("menuopen", "inspectopen");
  render();
}
function goRoom(id) {
  holdUnread = "";
  messageView().visit = null;
  if (id !== roomId) messageView().thread = null;
  const target = S().channels.find(c => c.id === id);
  const filter = messageView().filter;
  if ((filter === "dm" && !target?.assistantId) || (filter === "group" && !target?.team) ||
      (filter === "channel" && target?.assistantId)) messageView().filter = "all";
  messageView().page = "room";
  if (
    readerPrefs(S().channels.find((c) => c.id === id) || {}, messageReader())
      .archived
  )
    messageView().filter = "archive";
  else if (messageView().filter === "archive") messageView().filter = "all";
  roomId = id;
  localStorage.setItem(lastRoomKey(), id);
  changeTab("chat");
}
function goTask(id) {
  tid = id;
  tab = "tasks";
  recordPlace(tab);
  document.body.classList.remove("menuopen", "inspectopen");
  render();
}
function jump(id) {
  requestAnimationFrame(() =>
    (document.getElementById("thread-msg-" + id) || document.getElementById("msg-" + id))?.scrollIntoView({ block: "center" }),
  );
}
// Keep the reader mounted outside the live-updating message and thread trees.
const readerPane = $("#readerDock");
const activeReaderKey = "daily.reader.active";
let reading, readerReturn;
function readerContext() {
  return [sid, messageReader(), state.actorRole, tab, roomId, tid, messageView().thread || ""].join("|");
}
function readerFinalVersion(d) {
  const final = d.task ? S().docs.find(row => row.task === d.task && row.libraryFinal)?.libraryFinal : d.libraryFinal;
  return final?.revision ?? null;
}
function currentReaderTarget(target) {
  if (!target || reading?.target !== target || reading.context !== readerContext()) return null;
  const live = doc(target.docId);
  const next = live && !live.deletedAt && documentTarget(live, target.fileIndex);
  if (!next || next.revision !== target.revision || next.path !== target.path) return null;
  if (readerHtml(next.path) && (next.text !== target.text || findTask(live.task)?.revokedInputs?.length)) return null;
  return next;
}
function readerTrigger(trigger) {
  if (!trigger?.matches("[data-act]")) return null;
  const section = trigger.closest("article[id], #main, #inspect, #side");
  if (!section) return null;
  const selector = ["act", "id", "file-index"].filter(key => trigger.hasAttribute("data-" + key))
    .map(key => '[data-' + key + '="' + CSS.escape(trigger.getAttribute("data-" + key)) + '"]').join("");
  return { section: section.id, selector };
}
function focusReaderTrigger(target) {
  const trigger = target && document.getElementById(target.section)?.querySelector(target.selector);
  const fallback = messageView().thread ? $("#threadReply") : $("#draft");
  (trigger?.getClientRects().length ? trigger : fallback?.getClientRects().length ? fallback :
    $("#rail .railitem.on"))?.focus({ preventScroll: true });
}
function returnFromDocumentSourceButton() {
  return readerReturn && readerReturn.destination === readerContext()
    ? button("返回稿件", "reader.return", "", "textbtn") : "";
}
function documentSourceLocation(target) {
  const d = doc(target.docId);
  const t = d?.task && findTask(d.task);
  const channel = t && S().channels.find(row => row.id === t.channel);
  const visible = m => !m.deleted && !m.withdrawn;
  const message = channel?.messages.find(m => m.artifact === d.id && visible(m));
  const root = message && roomThreads(channel).rootOf.get(message.id);
  if (!root || !channel.messages.some(m => m.id === root && visible(m))) return null;
  return { channel: channel.id, message: message.id, root };
}
function visitDocumentSource() {
  const target = currentReaderTarget(reading?.target);
  const link = target && documentSourceLocation(target);
  if (!link) return toast("来源消息已撤回、删除或不可访问。");
  const view = messageView();
  const saved = {
    target: { docId: target.docId, fileIndex: target.fileIndex, revision: target.revision, path: target.path },
    trigger: reading.returnFocus,
    scope: [sid, messageReader(), state.actorRole].join("|"),
    place: tab, room: roomId, task: tid, reply: replyId,
    page: view.page, filter: view.filter, thread: view.thread,
    scroll: captureReading($("#main .scrollarea")), threadScroll: captureReading($(".threadpane")),
  };
  closeReader(false);
  roomId = link.channel;
  tid = "";
  tab = "chat";
  view.page = "room";
  view.filter = readerPrefs(room(), messageReader()).archived ? "archive" : "all";
  view.thread = link.root;
  showInspect = true;
  readerReturn = { ...saved, destination: readerContext(), message: link.message };
  recordPlace(tab);
  if (innerWidth <= 1100) document.body.classList.add("inspectopen");
  render();
  requestAnimationFrame(() => {
    if (readerReturn?.destination !== readerContext()) return;
    const message = document.getElementById("thread-msg-" + link.message);
    if (!message) return;
    message.focus({ preventScroll: true });
    message.scrollIntoView({ block: "center" });
  });
}
function returnFromDocumentSource() {
  const saved = readerReturn;
  if (!saved || saved.destination !== readerContext() ||
      saved.scope !== [sid, messageReader(), state.actorRole].join("|")) return;
  readerReturn = null;
  const d = doc(saved.target.docId);
  const target = d && !d.deletedAt && documentTarget(d, saved.target.fileIndex);
  const channel = S().channels.find(row => row.id === saved.room);
  if (!target || target.revision !== saved.target.revision || target.path !== saved.target.path || !channel ||
      (saved.task && !findTask(saved.task)) ||
      (saved.thread && !channel.messages.some(m => m.id === saved.thread && !m.withdrawn && !m.deleted))) {
    render();
    return toast("原稿或原入口已不可用。可从当前空间重新选择资料。");
  }
  roomId = saved.room;
  tab = saved.place;
  tid = saved.task;
  replyId = saved.reply;
  Object.assign(messageView(), { page: saved.page, filter: saved.filter, thread: saved.thread });
  document.body.classList.toggle("inspectopen", tab === "chat" && Boolean(saved.thread) && innerWidth <= 1100);
  recordPlace(tab);
  render();
  const pane = $("#main .scrollarea"), threadPane = $(".threadpane");
  if (pane) restoreReading(pane, saved.scroll);
  if (threadPane) restoreReading(threadPane, saved.threadScroll);
  openDoc(target.docId, { fileIndex: target.fileIndex, returnFocus: saved.trigger });
}
function restoreReader({ automatic = false } = {}) {
  let stored;
  try { stored = JSON.parse(sessionStorage.getItem(activeReaderKey)); }
  catch { sessionStorage.removeItem(activeReaderKey); }
  if (!stored && state.localClient) stored = drafts.get("active-reader");
  if (!stored) return;
  sessionStorage.removeItem(activeReaderKey);
  if (state.localClient) drafts.delete("active-reader");
  const { actor, role, space, place, room: sourceRoom, task: sourceTask, thread, id, index, revision, path } = stored;
  if (actor !== messageReader() || role !== state.actorRole || space !== S().id ||
      place !== tab || sourceRoom !== roomId) return;
  const visible = doc(id);
  const target = visible && !visible.deletedAt && documentTarget(visible, index);
  if (!target || target.revision !== revision || (path && target.path !== path)) return;
  if (thread && (tab !== "chat" || !room().messages.some(m => m.id === thread && !m.withdrawn && !m.deleted))) return;
  if (sourceTask) {
    if (tab !== "tasks" || !findTask(sourceTask)) return;
    tid = sourceTask;
  }
  if (thread) messageView().thread = thread;
  if (sourceTask || messageView().thread) render();
  openDoc(id, { fileIndex: index, automatic });
}
function preserveTimeline(change) {
  const list = $("#main .timeline");
  const end = list && list.scrollHeight - list.clientHeight - list.scrollTop < 12;
  const top = list?.getBoundingClientRect().top;
  const anchor = !end && list && [...list.querySelectorAll("article")].find(el => el.getBoundingClientRect().bottom > top);
  const y = anchor && anchor.getBoundingClientRect().top;
  change();
  if (end) list.scrollTop = list.scrollHeight;
  else if (anchor) list.scrollTop += anchor.getBoundingClientRect().top - y;
}
function closeReader(restore = true, keepSpaceReader = false) {
  if (!reading) return;
  const { returnFocus, threadTop } = reading;
  reading.writing?.reset();
  readerPane.readerLifetime?.abort();
  sessionStorage.removeItem(activeReaderKey);
  if (state.localClient && !keepSpaceReader) drafts.delete("active-reader");
  reading = null;
  preserveTimeline(() => {
    readerPane.hidden = true;
    readerPane.replaceChildren();
    readerPane.classList.remove("df-focus");
    delete $("#shell").dataset.reading;
    delete $("#shell").dataset.readerTopic;
  });
  const pane = $(".threadpane");
  if (pane && threadTop != null) pane.scrollTop = threadTop;
  if (restore) focusReaderTrigger(returnFocus);
}
function editInReader(title, html, submit, label) {
  $("#readerEditor")?.returnToReader(false);
  const original = readerPane.querySelector(".reader-scroll");
  const heading = $("#readerTitle");
  const priorTitle = heading.textContent;
  const comments = $("#readerComments");
  const commentDisabled = comments?.disabled;
  if (comments) comments.disabled = true;
  const form = document.createElement("form");
  form.id = "readerEditor";
  form.innerHTML = html + '<footer><button type="button" class="btn">返回阅读</button>' +
    (submit ? '<button type="submit" class="btn primary">' + esc(label) + '</button>' : "") + '</footer>';
  original.hidden = true;
  heading.textContent = title;
  readerPane.append(form);
  form.returnToReader = (focus = true) => {
    form.remove();
    original.hidden = false;
    heading.textContent = priorTitle;
    if (comments) comments.disabled = commentDisabled;
    if (focus && form.classList.contains("reader-draft-edit") && !currentReaderTarget(reading?.target)) {
      if (reading?.target) openDoc(reading.id, { fileIndex: reading.target.fileIndex });
      return;
    }
    if (focus) (form.classList.contains("reader-legacy-review")
      ? comments : original.querySelector('[data-act="reader.edit"]'))?.focus({preventScroll:true});
  };
  form.querySelector("footer button").onclick = () => form.returnToReader();
  if (submit) form.onsubmit = async e => {
    e.preventDefault();
    const send = form.querySelector("footer .primary");
    const error = form.querySelector("[data-form-error]");
    if (send.disabled) return;
    send.disabled = true;
    error.textContent = "";
    try { await submit(new FormData(form)); }
    catch (err) { error.textContent = userError(err); }
    finally { send.disabled = form.querySelector(".draft-conflict")?.hidden === false; }
  };
  return form;
}
function openLegacyReaderReview(target) {
  const opened = reading;
  const present = (title, html, submit, label) => {
    if (reading !== opened) return;
    const returnOrReview = editInReader(title, html + (html.includes("data-form-error") ? "" :
      '<p role="alert" data-form-error></p>'), submit, label);
    returnOrReview.classList.add("reader-legacy-review");
    returnOrReview.addEventListener("click", async event => {
      const action = event.target.closest("[data-act]");
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      try { await filePages.act(action.dataset.act, action.dataset.id, present); }
      catch (error) { returnOrReview.querySelector("[data-form-error]").textContent = userError(error); }
    });
    return returnOrReview;
  };
  return filePages.act("files.review", target.docId, present);
}
function openReaderDraft(target) {
  const source = doc(target.docId);
  if (!source || state.actorRole === "viewer" || !reading || reading.id !== target.docId ||
      $("#readerEditor")) return;
  const opened = reading, space = S().id, actorId = state.actorId;
  const editable = readerEditTarget(source, target.fileIndex, actorId);
  if (!editable || editable.path !== target.path) return toast("请重新打开选中的正文。");
  target = { ...target, inPlace: editable.inPlace };
  const name = target.path.split(/[\\/]/).at(-1) || source.title;
  reading.writing?.cancel();
  return editDraft({
    modal: editInReader, esc, target, name, space, actorId,
    async save(base, title, body, requestId) {
      if (S().id !== space || actorId !== state.actorId || state.actorRole === "viewer" || reading !== opened)
        throw Error("请使用当前身份重新打开资料。");
      const params = { space, id: base.docId, fileIndex: base.fileIndex, path: base.path,
        expectedRevision: base.revision, expectedInPlace: Boolean(base.inPlace), title, body };
      let response;
      try {
        response = await fetch("/api/command", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "doc.revise", params, requestId }) });
      } catch {
        throw Error("宿主未响应。草稿仍在此设备，可重新连接后再保存。");
      }
      const result = await response.json();
      if (!response.ok) throw Object.assign(Error(result.error), { draftConflict: result.draftConflict });
      return result.id;
    },
    async onSaved(id) {
      try {
        await load();
        if (reading === opened && S().id === space && state.actorId === actorId) openDoc(id);
      } catch {
        toast("版本已保存。恢复连接后，可从资料库打开。");
      }
    },
  });
}
function openDoc(id, options = "") {
  const { recordingTask = "", fileIndex, automatic = false, startExport = false, trigger, returnFocus } = typeof options === "string" ? { recordingTask: options } : options;
  const d = doc(id);
  if (!d || d.deletedAt) return toast("资料不存在");
  if (recordingTask && findTask(recordingTask)?.revokedInputs?.includes(id)) return toast("本会话已撤回录音授权");
  if ($("#dialog").open) $("#dialog").close();
  const show = (title, html, header = "") => {
    const opener = trigger || document.activeElement;
    const focus = returnFocus || (readerPane.contains(opener) ? reading?.returnFocus : readerTrigger(opener));
    reading?.writing?.reset();
    readerPane.readerLifetime?.abort();
    sessionStorage.removeItem(activeReaderKey);
    if (state.localClient) drafts.delete("active-reader");
    reading = { id, context: readerContext(), threadTop: reading?.threadTop ?? $(".threadpane")?.scrollTop,
      returnFocus: focus };
    preserveTimeline(() => {
      readerPane.classList.remove("df-focus");
      readerPane.innerHTML = '<header><h2 id="readerTitle"></h2>' + header +
        ib("close", "关闭预览", "reader.close") + '</header><div class="reader-scroll">' + html + '</div>';
      readerPane.querySelector("#readerTitle").textContent = title;
      readerPane.hidden = false;
      $("#shell").dataset.reading = "true";
      $("#shell").dataset.readerTopic = String(tab === "chat" && !!messageView().thread);
      if (!automatic) document.body.classList.remove("menuopen");
    });
    operations.reflectPermissions(readerPane);
    if (!automatic) readerPane.querySelector('[data-act="reader.close"]').focus({preventScroll:true});
    return readerPane;
  };
  if (d.blob) {
    const src = "/media/" + encodeURIComponent(d.id),
      mime = d.blob.mime;
    const screenshot = S().channels.some(channel => channel.messages.some(m =>
      !m.withdrawn && !m.deleted && m.runningObservation?.screenshot === d.id));
    const format = documentPresentation(d.title, { mime, screenshot });
    const source = screenshot ? "本机运行页" : "上传原件";
    const recordingSource = recordingTask && findTask(recordingTask);
    const tag = mime.startsWith("image/")
      ? "img"
      : mime.startsWith("audio/")
        ? "audio"
        : mime.startsWith("video/")
          ? "video"
          : null;
    const preview =
      tag === "img"
        ? '<img class="op-media" alt="' + esc(d.title) + '" src="' + src + '">'
        : tag
          ? "<" +
            tag +
            ' class="op-media" controls src="' +
            src +
            '"></' +
            tag +
            ">"
          : "";
    show(
      d.title,
      '<p class="reader-object" data-reader-object>' + esc([format.type, format.mode, source].join(" · ")) + '</p>' +
        (tag ? preview : '<div id="uploadPreview"></div>') +
        (tag === "audio" ? (d.original ? '<details><summary>时间戳转录 · ' +
          (d.original.source === "faster-whisper" ? "本地转写" : "手动转录") + ' v' + d.revision + '</summary><p class="prose">' +
          esc(d.original.entries.map((entry) => entry.stamp + (entry.endStamp ? " – " + entry.endStamp : "") +
            " " + entry.quote).join("\n")) + "</p></details>" : "") +
          (state.localClient ? button(d.original ? "重新本地转写" : "本地转写", "transcribeAudio", d.id + ":" + recordingTask) : "") +
          (state.actorRole !== "viewer" ?
          button(d.original ? "修改时间戳转录" : "添加时间戳转录", "editTranscript", d.id) : "") : "") +
        '<footer><a class="btn" href="' +
        src +
        '?download" download>下载原文件</a></footer>',
      '<span class="docmeta reader-version">' + esc(readerVersion(d).label) + '</span>' +
        '<button type="button" class="reader-tool" disabled title="此原件暂不支持评论">评论</button>' +
        '<button type="button" class="reader-tool" data-act="reader.focus" aria-pressed="false">专注</button>' +
        '<details class="reader-controls"><summary>更多</summary><div class="reader-more">' +
        '<p class="docmeta">原件 · ' + esc(format.type) + " · " + (d.blob.size / 1024).toFixed(1) + " KiB</p>" +
        (recordingSource ? button("打开来源会话", "files.source", recordingSource.id) : "") + "</div></details>",
    );
    const indicator = readerPane.querySelector("[data-reader-object]");
    const unavailable = () => {
      if (indicator.isConnected) indicator.textContent = [format.type, "仅下载", source].join(" · ");
    };
    if (!tag) void mountUpload(d, S().id, $("#uploadPreview"), unavailable);
    else readerPane.querySelector(".op-media").addEventListener("error", event => {
      if (!indicator.isConnected) return;
      unavailable();
      const note = document.createElement("p");
      note.textContent = "此原件暂无法显示。";
      event.currentTarget.replaceWith(note);
    }, { once: true });
    return;
  }

  const t = d.task && findTask(d.task),
    previous = t && d.version > 1 ? doc(t.versions[d.version - 2]) : null;
  const meta =
      (d.task ? "第 " + d.version + " 稿 · " : "") +
      date(d.created) +
      (d.commit ? " · " + esc(d.commit.slice(0, 8)) : "");
  const controls =
      (t
        ? button(
            previous ? "对照上一稿" : "查看首次交付差异",
            "delivery-compare",
            d.id,
          )
        : library.controls(d)) +
      (d.reviewedSource ? button("查看来源方案", "plan.detail", d.reviewedSource.solution) +
        (S().publications || []).filter(p => p.clientDelivery && p.versions.some(v => v.doc === d.id))
          .map(p => button("查看客户交付与签收 · v" + p.current, "pub-history", p.id)).join("") : "") +
      filePages.reviewControls(d) +
      '<footer>' + (d.files?.length
        ? '<a class="btn" href="/files/' + d.id + '" download>下载交付说明</a>' : "") +
      (d.commit
        ? '<a class="btn" href="/bundles/' + d.id + '" download>下载 ZIP</a>'
        : "") +
      (t &&
      d.id !== t.versions.at(-1) &&
      ["review", "accepted", "archived"].includes(t.status)
        ? button("恢复此稿", "restore", d.id)
        : "") +
      (d.privateOwner
        ? "<small>私信资料</small>"
        : button("本机发布", "publish", d.id)) +
      "</footer>";
  const editableReader = d.files?.length || d.task || /\.(?:md|markdown|mdown)$/i.test(d.title);
  const canEdit = Boolean(editableReader && state.actorRole !== "viewer");
  const view = openFileReader(d, {
      show, meta, controls, fileIndex, canEdit, space: S().id, actor: messageReader(), toast, startExport,
      sourceAction: t ? button("定位交付消息", "reader.origin", "", "btn") : "",
      finalRevision: readerFinalVersion(d),
      sourceLabel: t ? (S().channels.find(channel => channel.id === t.channel)?.name || "会话交付") :
        d.editSource || d.annotationDraft ? "私人修订稿" : "资料库",
      versionsFor: target => deliveryVersions(target, (t && findTask(t.id)?.versions || []).map(doc), readerFinalVersion(d)),
      openVersion: variant => openDoc(variant.docId, { fileIndex: variant.fileIndex, returnFocus: reading?.returnFocus }),
      currentTarget: currentReaderTarget,
      exportSpace: () => state.localClient || online ? S() : null,
      verifyExportSpace: async () => {
        if (state.localClient) return S();
        const space = S().id, actor = state.actorId, role = state.actorRole;
        const response = await fetch("/api/state", { cache: "no-store" });
        if (!response.ok) return null;
        const latest = await response.json();
        return latest.actorId === actor && latest.actorRole === role
          ? latest.spaces.find(row => row.id === space) : null;
      },
      canComment: (_target, writing) => Boolean(writing?.onComment),
      onComment: target => reading.writing?.onComment(target),
      onTarget: target => {
        const source = t && { task: t.id, channel: t.channel, message: t.origin };
        reading.writing = undefined;
        reading.target = target;
        reading.document = { space: S().id, source, role: state.actorRole, canEdit };
        const saved = {
          actor: messageReader(), role: state.actorRole, space: S().id,
          place: tab, room: roomId, task: tab === "tasks" ? tid : "", thread: tab === "chat" ? messageView().thread : null,
          id: target.docId, index: target.fileIndex, revision: target.revision, path: target.path,
        };
        sessionStorage.setItem(activeReaderKey, JSON.stringify(saved));
        if (state.localClient) drafts.set("active-reader", saved);
        readerPane.dispatchEvent(new CustomEvent("daily:document-target", {
          detail: { ...reading.document, target },
        }));
      },
      attachWriting:(pane,file,bom,target,isMarkdown,htmlView)=>{
        const actor = messageReader();
        const readOnly = state.actorRole === "viewer";
        const personal = !d.privateOwner || d.privateOwner === actor;
        const team = S().channels.find(r => d.privateOwner === "team:" + r.id && r.team?.members.includes(actor));
        const legacyReview = !htmlView && file === null && ((!readOnly && personal) || d.comments?.length)
          ? () => openLegacyReaderReview(target) : undefined;
        if ((!personal && !team) || (readOnly && !legacyReview)) return;
        const bots = readOnly ? [] : S().assistants.filter(a=>a.engine !== "local" &&
          (team ? team.team.assistants.includes(a.id) : S().channels.some(r=>r.assistantId===a.id && r.privateOwner===actor)));
        const openReviewDoc = htmlView ? (id, options = {}) => {
          if (options.fileIndex !== undefined || target.fileIndex === -1) return openDoc(id, options);
          const index = doc(id)?.files?.findIndex(entry => entry.path === target.path);
          if (index == null || index < 0) return toast("新稿缺少原选文件，请在文件列表中核对。");
          return openDoc(id, { ...options, fileIndex: index });
        } : openDoc;
        return reading.writing = writingReview({pane,file,bom,target,bots,source:target.docId,cmd,openDoc:openReviewDoc,toast,externalComment:true,
          readOnly,legacyReview,htmlView,canRewrite:canEdit && personal && isMarkdown && !!target.text && bots.length > 0,
          preferred:room()?.assistantId,task:findTask,doc});
      },
      canQuote: editableReader && tab === "chat" && !task() && room()?.assistantId && room().privateOwner === d.privateOwner &&
        !messageView().thread && state.actorRole !== "viewer" });
  if (!view) return toast("找不到指定文件，请重新选择");
  reading.view = view;
}
function handoffMessage(r, id) {
  const space = S(), entry = r.messages.find(m => m.id === id);
  const plan = channelHandoff(r, entry, messageReader(), space.tasks.filter(t => t.origin === id));
  if (!plan || state.actorRole === "viewer") return toast("请重新查看原话题");
  const candidates = space.assistants.filter(a => a.id !== plan.lead?.assistant);
  if (!candidates.length) return toast("请先在成员页添加一位助手");
  const attachments = plan.draft ? [] : (entry.docs || []).map(doc).filter(d => d && !d.privateOwner);
  const revisions = Object.fromEntries(attachments.map(d => [d.id, d.version || d.revision || 1]));
  modal(plan.draft ? "邀请另一位助手复核" : "交给助手",
    '<p class="handoff-preview">' + esc(plan.lead?.prompt || entry.body) + "</p>" +
    select(plan.draft ? "复核助手" : "主责助手", "assistant",
      [["", "请选择助手"], ...candidates.map(a => [a.id, a.name + " · " + engineNames[a.engine]])], "") +
    '<p id="handoff-role" aria-live="polite"></p>' +
    (plan.draft ? '<p>分享原要求和' + esc(assistant(plan.lead.assistant)?.name) + "的第 " + plan.lead.versions.length +
      " 稿。稿件可能包含引文，不另发原件，不变更主责。</p>" :
      attachments.length ? '<div class="checks"><b>只分享这条消息和勾选的附件</b>' +
        attachments.map(d => '<label><input type="checkbox" name="docs" value="' + esc(d.id) + '">' +
          esc(documentIdentity(S(),d)) + "</label>").join("") + "</div>" :
        "<p>仅转交这条消息正文。</p>") +
    "<p>结果回到「" + esc(r.name) + "」原话题，频道成员可见。不会创建事项。</p>" +
    '<p data-form-error role="alert"></p>',
    async form => {
      const selected = candidates.find(a => a.id === form.get("assistant"));
      if (!selected) throw Error("请选择助手");
      if (space.id !== S().id) throw Error("空间已切换，请重新确认");
      await cmd("message.handoff", {
        channel: r.id, id, assistant: selected.id, profileRevision: selected.profileRevision || 0,
        expectedRevision: entry.editRevision || 0, docs: form.getAll("docs"), revisions, draft: plan.draft,
      });
    }, plan.draft ? "确认复核" : "确认交办");
  const picker = $('#modalForm select[name="assistant"]');
  picker.required = true;
  picker.onchange = () => {
    const selected = candidates.find(a => a.id === picker.value);
    $("#handoff-role").textContent = selected?.engine === "local"
      ? "本地归档只整理材料，无法作出判断。如需分析，请选择已配置模型的助手。"
      : selected?.role || "";
  };
  picker.focus();
}
function assign(origin) {
  if (licenseUI.blocked()) {
    if (state.localClient) return licenseUI.open();
    toast(licenseUI.notice());
    return;
  }
  const r = room(),
    assignedStore = workspaceViews.forCurrent(), keyOfDraft = attachmentKey(),
    inputDocs = selectedDocs(keyOfDraft),
    m = origin ? r.messages.find((x) => x.id === origin) : null;
  const body =
    select(
      "交给谁",
      "assistant",
      choices().filter(([id]) => !r.team || r.team.assistants.includes(id)),
      r.team?.lead || r.assistantId || S().assistants[0].id,
    ) +
    field("工作要求", "text", m?.body || drafts.get(r.id) || "", true) +
    (S().docs.length
      ? '<label>引用资料（可多选）<select name="docs" multiple size="3">' +
        S()
          .docs.filter(
            (d) => !d.deletedAt && (!d.privateOwner || d.privateOwner === r.privateOwner),
          )
          .map(
            (d) =>
              '<option value="' +
              d.id +
              '" ' +
              ((m?.docs || inputDocs).includes(d.id) && (m || !invalidReference(d.id,keyOfDraft)) ? "selected" : "") +
              ">" +
              esc(documentIdentity(S(),d)) +
              "</option>",
          )
          .join("") +
        "</select></label>"
      : "");
  modal(
    "派发任务",
    body,
    async (f) => {
      const key = await cmd("task.create", {
        channel: r.id,
        assistant: f.get("assistant"),
        text: f.get("text"),
        docs: f.getAll("docs"),
        origin,
      });
      assignedStore.delete(r.id);
      removeSentRefs(assignedStore, keyOfDraft, inputDocs);
      goTask(key);
    },
    "确认派发",
  );
}
function search() {
  modal(
    "搜索工作空间",
    '<label>去哪里，或找什么<input id="query" autofocus type="search" placeholder="页面、助手、事项、原文或现场证据"></label><div id="results"></div>',
  );
  const q = $("#query"),
    out = $("#results");
  function update() {
    out.innerHTML = searchWorkspace(S(), q.value)
      .map(({ action, id, kind, label, excerpt }) =>
        button("<small>" + esc(kind) + "</small> " + esc(label.slice(0, 80)) +
          (excerpt ? " · " + esc(excerpt) : ""), action, id, "searchresult"))
      .join("") || "没有匹配记录";
    const first = out.querySelector("button");
    if (first) first.dataset.firstResult = "true";
  }
  q.oninput = update;
  q.onkeydown = (event) => {
    if (event.isComposing || !["ArrowDown", "Enter"].includes(event.key)) return;
    event.preventDefault();
    const first = out.querySelector("button");
    if (event.key === "ArrowDown") first?.focus();
    else first?.click();
  };
  update();
}
function mentionToken(box) {
  const prefix = box.value.slice(0, box.selectionStart);
  return /(?:^|[\s,，、;；:：!?！？。(（])@([^\s@,，、;；:：!?！？。]*)$/u.exec(prefix);
}
function groupSendHint(room, text) {
  const plain = "Enter 发群消息 · @ 指名请助手答复";
  if (!room.team || !text.includes("@")) return plain;
  try {
    const recipients = [...new Set(assistantMentions(text, S().assistants).map(span => span.assistant))];
    if (recipients.some(bot => !room.team.assistants.includes(bot.id))) return "只能点名群内助手";
    if (recipients.length > 1) return "已点名多位助手 · 请点「安排分工」";
    return recipients[0] ? "Enter 发到群里，并请「" + recipients[0].name + "」答复" : plain;
  } catch (error) {
    return userError(error);
  }
}
function suggestMentions(box) {
  const hint = box.id === "draft" && document.querySelector("[data-group-send]");
  if (hint) {
    const text = groupSendHint(room(), box.value);
    if (hint.textContent !== text) hint.textContent = text;
  }
  const choices = document.getElementById(box.id + "Mentions");
  if (!choices) return;
  const token = mentionToken(box);
  const matches = token && !room().assistantId ?
    S().assistants.filter((a) => (!room().team || room().team.assistants.includes(a.id)) && a.name.toLocaleLowerCase().includes(token[1].toLocaleLowerCase())).slice(0, 8) : [];
  choices.innerHTML = matches.map((a) => button("@" + esc(a.name), "mention.pick", box.id + ":" + a.id)).join("");
  choices.hidden = !matches.length;
}
function resetSpaceContext({ keepSpaceReader = false } = {}) {
  readerReturn = null;
  webSources.cancel();
  roomId = "";
  tid = "";
  docId = "";
  replyId = "";
  assistantEntry = undefined;
  answers = [];
  answerSequence++;
  closeReader(false, keepSpaceReader);
  turnModes.clear();
  publishTraceSpace(null);
  announceChatPhases(null);
}

function enterSpace(id) {
  if (!state.spaces.some(space => space.id === id)) throw Error("此空间已不可访问。");
  $("#dialog").close();
  $("#dialogContent").replaceChildren();
  resetSpaceContext({ keepSpaceReader: state.localClient });
  sid = id;
  localStorage.space = id;
  roomId = room().id;
  messageView().page = "room";
  changeTab("chat");
  restoreReader({ automatic: true });
  publishTraceSpace(S());
  void receiveAnswer();
}
const spaceSwitcher = createSpaceSwitcher({
  snapshot: () => state, current: () => sid,
  connection: () => online ? "已连接" : disconnected ? "连接中断" : "",
  select: async id => {
    try { await load(); }
    catch { throw Error("空间切换失败，已留在当前空间。请检查 Daily 宿主连接。"); }
    enterSpace(id);
  },
  run: act, toast,
});

async function sourceRecordAction(name, key) {
  const [messageId, sourceId, offset] = key.split(":");
  const scope = sid + ":" + room().id + ":" + messageReader();
  if (name === "sourceRecords.original") {
    if (!online) return toast("查看原件需要连接 Daily 服务。已保存的摘录可在消息中回看。");
    await load({ allowDelivery: false });
    if (scope !== sid + ":" + room().id + ":" + messageReader()) return;
  }
  const message = room().messages.find(row => row.id === messageId && !row.withdrawn && !row.deleted);
  const source = message?.sourceRecords?.find(entry => entry.id === sourceId && !entry.unavailable);
  if (!source) return toast("来源已失效或不再获授权。");
  if (name === "sourceRecords.page") return webSources.showPage(message, source, Number(offset));
  const d = doc(source.doc);
  if (!d || d.deletedAt) return toast("原件已不可访问。");
  if (source.kind === "library" && !d.task && (d.revision || 1) !== source.revision)
    return library.history(d, source.revision);
  if (source.sha ? d.blob?.sha !== source.sha : (d.task ? d.version : d.revision || 1) !== source.revision)
    return toast("固定原版本已变化，可回看消息中的摘录。");
  if (offset === undefined) return openDoc(d.id);
  const excerpt = source.excerpts[Number(offset)];
  if (!excerpt || excerpt.clipped || !["audio", "sheet"].includes(source.kind)) return;
  return openOriginal({ ...excerpt, quote: excerpt.text, doc: source.doc, title: source.title,
    revision: source.revision, kind: source.kind, sha: source.sha }, S(), { modal, esc, back: "" });
}

async function pendingAction(name, key, fromIsland = false) {
  await load({ allowDelivery: false });
  if (!online) throw Error("请先连接 Daily 服务，再核对待处理项。");
  if (name === "pending.back") {
    if (key !== sid) enterSpace(key);
    messageView().returnPending = "";
    messageView().inboxMode = "pending";
    return mailAction("mail.page", "inbox");
  }
  const target = state.spaces.find(space => pendingFor(space).actions.some(row => row.key === key));
  const row = target && pendingFor(target).actions.find(action => action.key === key);
  if (!row) throw Error("这条待处理项已处理或不再可访问。");
  const back = sid;
  if (target.id !== sid) enterSpace(target.id);
  if (row.kind === "write") {
    goRoom(row.channel);
    if (!fromIsland) messageView().returnPending = back;
    await planning.act("plan.detail", row.issue);
    const card = document.querySelector('#dialog [data-review-write="' + CSS.escape(row.item) + '"]');
    if (card) { card.tabIndex = -1; card.focus(); card.scrollIntoView({ block: "center" }); }
    return;
  }
  if (name === "pending.open" && row.origin) {
    goRoom(row.channel);
    const view = messageView();
    if (!fromIsland) view.returnPending = back;
    view.thread = row.topic;
    render();
    jump(row.origin);
    requestAnimationFrame(() => {
      const origin = document.getElementById("thread-msg-" + row.origin);
      [...(origin?.querySelectorAll('[data-act="pending.handle"]') || [])]
        .find(control => control.dataset.id === key)?.focus({ preventScroll: true });
    });
    return;
  }
  if (name === "pending.approve" || name === "pending.reject") {
    if (row.kind !== "approval") return;
    return enterprisePages.act(name === "pending.approve" ? "graph.confirm" : "graph.reject", row.item);
  }
  if (row.kind === "approval") return modal("核对企业图谱提案",
    "<p><strong>" + esc(row.title) + "</strong></p><p>" + esc(row.detail) + "</p><footer>" +
    button("驳回提案", "pending.reject", key) + button("查看并确认合入", "pending.approve", key, "btn primary") + "</footer>");
  if (row.kind === "receipt") {
    goTask(row.task);
    return modal("核对引导回执", "<p>引擎可能已接收此引导。先查看本轮过程核对，再决定撤回成草稿或确认下一轮重新发送。</p>" +
      button("查看本轮过程", "trace.open", traceKey({ taskId: row.task, epoch: row.epoch })) + "<footer>" +
      button("撤回至输入框", "session-recall", row.item) +
      button("重新排队", "session-requeueSteer", row.item) + "</footer>");
  }
  if (row.kind === "question" || row.kind === "handoff") return act("answer", row.task);
}

async function act(name, id, trigger) {
  if (name.startsWith("pending.")) return pendingAction(name, id);
  if (name === "routine.choose") return $("#messageModelPicker .model-picker-model")?.click();
  if (name === "routine.providers" && state.localClient && state.actorRole === "owner") return openModelSettings();
  if (name === "routine.repair" && state.actorRole !== "viewer") {
    const failed = findTask(id);
    if (!failed || failed.channel !== room().id || failed.status !== "failed" || failed.modelSelection || failed.modelBinding) return;
    goTask(id);
    return act("session-model", id);
  }
  if (name.startsWith("runningPreview.")) return runningPreview.act(name.slice("runningPreview.".length), id);
  if (name === "note.check") {
    if ($("#dialog").open) $("#dialog").close();
    return noteCheck.start();
  }
  if (name.startsWith("sourceRecords.")) return sourceRecordAction(name, id);
  if (name === "webSource.reopen") {
    await load({ allowDelivery: false });
    return webSources.reopen(id);
  }
  if (name === "webSource.remove") {
    const [place, index] = id.split(":");
    const thread = messageView().thread;
    const scope = place === "thread" ? thread && webThreadDraft(room(), thread) : webRoomDraft(room());
    return webSources.remove(scope, Number(index));
  }
  if (name === "chat.latest") return returnToLatest(id === "thread" ? $(".threadpane") : $("#main .scrollarea"));
  if (name === "chat.export-choice") {
    const [question, index] = id.split(":");
    return cmd("message.exportMarkdown", { channel: room().id, id: question, index: Number(index) });
  }
  if (name === "writing.review") {
    const run = findTask(id), w = run?.writing;
    if (!w) return;
    openDoc(w.saved || w.source, w.saved || w.file == null ? {} : { fileIndex: w.file });
    if (!w.saved && reading?.id === w.source)
      reading?.writing?.resume(id);
    return;
  }
  if (name === "reader.close") return closeReader();
  if (name === "reader.html") {
    const [docId, fileIndex, revision] = id.split(":");
    const target = documentTarget(doc(docId), Number(fileIndex));
    if (!target || !readerHtml(target.path) || String(target.revision) !== revision)
      return toast("原件稿次已变化，请重新打开。");
    return openDoc(docId, { fileIndex: target.fileIndex });
  }
  if (name === "reader.focus") {
    const focused = readerPane.classList.toggle("df-focus");
    readerPane.querySelector('[data-act="reader.focus"]')?.setAttribute("aria-pressed", String(focused));
    return;
  }
  if (name === "reader.quote") {
    const target = currentReaderTarget(reading?.target);
    const d = target && doc(target.docId);
    if (!d || target.fileIndex !== -1 || state.actorRole === "viewer" || !room()?.assistantId ||
        d.privateOwner !== room().privateOwner || !$("#draft") || messageView().thread) return;
    rememberDocs(attachmentKey(), [...new Set([...selectedDocs(),d.id])]);
    render();
    $("#draft")?.focus();
    return;
  }
  if (reading && ["thread","desk.drawer","inspector"].includes(name)) closeReader(false);
  if (name === "my-settings") return modal("我的设置与快捷键",
    button("工作空间设置", "settings") + button("外观与字号", "desk.theme") + button("键盘快捷键", "key-help"));
  if (name === "quick-tools") {
    const tools = [...document.querySelectorAll("#toolrail button[data-act]")];
    return modal("快捷工具", '<div class="op-nav">' + tools.map(el =>
      button(esc(el.getAttribute("aria-label") || el.title), "quick-open", el.dataset.act + ":" + (el.dataset.id || ""))).join("") + "</div>");
  }
  if (name === "quick-open") {
    const [action, key] = id.split(":");
    if (![...document.querySelectorAll("#toolrail button[data-act]")].some(el =>
      !el.disabled && el.dataset.act === action && (el.dataset.id || "") === key)) return;
    $("#dialog").close();
    return act(action, key);
  }
  if (name === "retry-load") return connectWorkspace();
  if (name === "font.choose" && fontSizes.some(([size]) => size === id)) {
    localStorage.fontSize = id;
    applyFontSize();
    for (const b of document.querySelectorAll('#dialog [data-act="font.choose"]')) {
      b.classList.toggle("primary", b.dataset.id === id);
      b.setAttribute("aria-pressed", String(b.dataset.id === id));
    }
    return;
  }
  if (name === "mention.start") {
    const box = $("#draft");
    box.focus();
    if (!mentionToken(box)) {
      const space = box.selectionStart && !/\s$/.test(box.value.slice(0, box.selectionStart));
      box.setRangeText(space ? " @" : "@", box.selectionStart, box.selectionEnd, "end");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return suggestMentions(box);
  }
  if (name === "mention.pick") {
    const [inputId, key] = id.split(":");
    const box = document.getElementById(inputId);
    const name = assistant(key)?.name;
    const token = box && mentionToken(box);
    if (name && token) {
      const end = box.selectionStart;
      box.setRangeText("@" + name + " ", end - token[1].length - 1, end, "end");
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.focus();
    }
    return;
  }
  if (name === "license.open") return licenseUI.open();
  if (licenseUI.blocked() && ["plan.dispatch", "ops.run", "channel-handoff", "team.open", "team.preview", "team.retry"].includes(name)) {
    if (state.localClient) return licenseUI.open();
    toast(licenseUI.notice());
    return;
  }
  if (name.startsWith("desk.")) return desk.act(name, id, tab);
  if (name.startsWith("fde.")) return fdePages.act(name, id);
  if (name.startsWith("study.")) return study.act(name, id);
  if (name.startsWith("graph.")) return enterprisePages.act(name, id);
  if (name.startsWith("market.")) return marketPages.act(name, id);
  if (name.startsWith("files.")) return filePages.act(name, id, undefined, trigger);
  if (name.startsWith("plans.")) return planPages.act(name, id);
  if (name.startsWith("usage.")) return usage.act(name, id);
  if (name.startsWith("tool.") || name.startsWith("ext."))
    return toolbox.route(name, id);
  if (name.startsWith("mesh.")) return mesh.act(name, id);
  if (name.startsWith("cross.")) return bridges.act(name, id);
  if (name.startsWith("poll.")) return polls.act(name, id);
  if (name.startsWith("library.")) return library.action(name, id);
  if (name.startsWith("plan.")) return planning.act(name, id);
  if (name === "publish" || name.startsWith("pub-"))
    return publisher.action(name, id);
  if (name.startsWith("ops.")) return operations.act(name, id);
  const s = S(),
    r = room(),
    t = task(),
    d = $("#dialog");
  if (["room", "task", "found"].includes(name) && d.open) d.close();
  if (name.startsWith("mail.")) return mailAction(name, id);
  if (name.startsWith("rules.")) return rulesAction(name, id);
  switch (name) {
    case "team.preview": {
      if (!r.team || replyId || state.actorRole === "viewer") return;
      const raw = $("#draft").value;
      const key = attachmentKey();
      const docs = selectedDocs(key), currentDrafts = workspaceViews.forCurrent();
      if (!raw.trim()) {
        $("#draft").focus();
        return toast("先写一句想让大家一起做的事");
      }
      assertReferences(key, docs);
      return teamActions.preview(r, { body: raw.trim(), docs }, () => {
        if (currentDrafts.get(r.id) === raw) currentDrafts.delete(r.id);
        removeSentRefs(currentDrafts, key, docs);
      });
    }
    case "team.open":
    case "team.retry":
    case "team.cancel":
    case "team.revoke":
      return teamActions.act(name,id,r);
    case "channel-handoff":
      return handoffMessage(r, id);
    case "assistant-open":
      return pickAssistant();
    case "assistant-choice": {
      if (state.actorRole === "viewer" || !d.open || !$("#assistantPickerSearch") ||
          !assistantsWithPrivateChat().some(({ channel }) => channel.id === id)) return;
      assistantEntry = r.assistantId || r.team ? undefined : { space: s.id, source: r.id, target: id };
      goRoom(id);
      $("#draft")?.focus();
      return;
    }
    case "assistant-return":
      if (assistantEntry?.space === s.id && assistantEntry.target === r.id &&
          assistantEntry.source === id && s.channels.some((channel) => channel.id === id)) {
        assistantEntry = undefined;
        goRoom(id);
        $("#draft")?.focus();
      }
      return;
    case "discovery.open":
      return discovery.open();
    case "turn-jump":
      document.getElementById("turn-" + id)?.scrollIntoView({ block: "start" });
      return;
    case "turn-copy":
      if (doc(id)?.task === t?.id) {
        await navigator.clipboard.writeText(doc(id).body);
        toast("已复制本轮交付");
      }
      return;
    case "body-toggle": {
      const control = document.querySelector('.bubble-toggle[data-id="' + CSS.escape(id) + '"]');
      if (!control) return;
      const expanded = !expandedBodies.has(id);
      if (expanded) expandedBodies.add(id);
      else expandedBodies.delete(id);
      control.previousElementSibling.classList.toggle("expanded", expanded);
      control.setAttribute("aria-expanded", String(expanded));
      control.textContent = expanded ? "收起全文 ⌃" : "展开全文 ⌄";
      return;
    }
    case "table-toggle":
      if (expandedTables.has(id)) expandedTables.delete(id);
      else {
        expandedTables.add(id);
        expandedBodies.add(id.split(":")[0]);
      }
      render();
      return;
    case "emoji-pick":
      emotePicker();
      return;
    case "emoji-image":
    case "emoji-send":
      await cmd("message.emote", { channel: r.id, reply: replyId,
        ...(name === "emoji-image" ? { doc: id } : { kind: id }) });
      replyId = "";
      d.close();
      render();
      return;
    case "emoji-remove":
      await cmd("mailbox.sticker", { doc: id, value: false });
      emotePicker();
      return;
    case "emoji-put": {
      d.close();
      const box = $("#draft");
      if (!box) return;
      box.setRangeText(id, box.selectionStart, box.selectionEnd, "end");
      drafts.set(r.id, box.value);
      box.focus();
      return;
    }
    case "delivery-compare": {
      const version = doc(id);
      if (version) reviewDock.compare(findTask(version.task), version.id);
      return;
    }
    case "session-board":
      boardFilters.set(s.id, { ...boardOptions(), mode: id });
      render();
      return;
    case "session-filters": {
      const opts = boardOptions(),
        engines = [["", "所有引擎"], ...Object.entries(engineNames)];
      modal(
        "筛选会话",
        '<label>关键词<input name="query" type="search" value="' +
          esc(opts.query) +
          '"></label>' +
          select(
            "执行助手",
            "assistant",
            [["", "全部助手"], ...s.assistants.map((a) => [a.id, a.name])],
            opts.assistant,
          ) +
          select("引擎", "engine", engines, opts.engine) +
          select(
            "最近活动",
            "days",
            [
              ["0", "全部时间"],
              ["1", "近 24 小时"],
              ["7", "近 7 天"],
              ["30", "近 30 天"],
            ],
            String(opts.days),
          ) +
          button("清空筛选", "session-clear", "", "textbtn"),
        (f) => {
          boardFilters.set(s.id, {
            ...opts,
            ...Object.fromEntries(f),
            days: Number(f.get("days")),
            query: String(f.get("query")).trim(),
          });
        },
        "应用",
      );
      return;
    }
    case "session-clear":
      boardFilters.set(s.id, {
        mode: boardOptions().mode,
        query: "",
        days: 0,
        engine: "",
        assistant: "",
      });
      d.close();
      render();
      return;
    case "session-menu":
      if (state.actorRole === "viewer") {
        modal("会话操作", sessionReadingTools() + sessionExportTools(t));
        return;
      }
      modal(
        "会话操作",
        field("会话名称", "title", t.title) +
          '<div class="actionrow">' +
          sessionReadingTools() + button("同题模型对照", "compare-model", t.id) +
          button(t.pinned ? "取消置顶" : "置顶会话", "session-pin", t.id) +
          sessionExportTools(t) +
          (t.conversationWork ? button("派生任务", "fork", t.id) +
            (["running", "queued", "paused", "review", "failed"].includes(t.status) ? button("转交本人操作", "human-step", t.id) : "") : "") +
          (t.fde || t.diagnostic || t.delegatedItem ? button("核查提示", "study.check", t.id) : "") +
          "</div>",
        (f) => cmd("session.rename", { id: t.id, title: f.get("title") }),
        "保存名称",
      );
      return;
    case "compare-model": {
      modal("同题模型对照", '<p>用相同工作要求、输入资料和助手职责启动另一会话，两个结果并排查看。</p>' +
        select("对照引擎", "engine", Object.entries(engineNames), t.engine) +
        '<label>模型名称<input name="model" maxlength="120" placeholder="使用所选引擎的默认模型"></label>',
        async (f) => {
          const id = await cmd("task.fork", { id: t.id, compareModel: true, model: f.get("model"), engine: f.get("engine") });
          study.pair(t.id, id);
        }, "启动对照会话");
      return;
    }
    case "session-pin":
      await cmd("session.pin", { id: t.id, pinned: !t.pinned });
      d.close();
      toast(t.pinned ? "已取消置顶" : "会话已置顶");
      return;
    case "session-markdown": {
      const sections = ["# " + t.title, "## 工作要求\n\n" + t.prompt];
      if (t.notes.length) sections.push("## 后续补充\n\n" + t.notes.join("\n\n"));
      for (const version of t.versions.map(doc).filter(Boolean)) {
        sections.push("## 第 " + version.version + " 稿 · " + version.title + "\n\n" + version.body);
      }
      if (t.events.length) sections.push("## 执行记录\n\n" +
        t.events.filter(publicEventText).map((event) => "- " + event.at + " " + publicEventText(event)).join("\n"));
      await navigator.clipboard.writeText(sections.join("\n\n"));
      toast("已复制当前会话 Markdown");
      return;
    }
    case "session-export": {
      const blob = new Blob(
        [
          JSON.stringify(
            {
              format: "miradesk-session/1",
              task: t,
              versions: t.versions.map(doc),
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      );
      const url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = "session-" + t.id + ".json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    case "session-hold":
      await cmd("session.holdQueue", { id: t.id, hold: !t.queueHeld });
      return;
    case "session-up":
    case "session-down": {
      await cmd("session.move", {
        id: t.id,
        item: id,
        delta: name === "session-up" ? -1 : 1,
      });
      const controls = [
        ...document.querySelectorAll(".session-queue [data-id]"),
      ].filter((el) => el.dataset.id === id);
      (controls.find((el) => el.dataset.act === name) || controls[0])?.focus({
        preventScroll: true,
      });
      const position =
        (task()?.followups || []).findIndex((item) => item.id === id) + 1;
      if (position) toast("已移至队列第 " + position + " 项");
      return;
    }
    case "session-recall": {
      const entry = (t.followups || []).find((entry) => entry.id === id);
      if (!entry) return;
      const targetDrafts = workspaceViews.forCurrent();
      const draftKey = study.draftKey(t.id);
      const actor = messageReader(), role = state.actorRole, space = sid;
      const form = $("#modalForm");
      await cmd("session.recall", { id: t.id, item: id });
      if (actor !== messageReader() || role !== state.actorRole) return;
      targetDrafts.set(draftKey, [targetDrafts.get(draftKey), entry.text].filter(Boolean).join("\n"));
      if (space !== sid) return;
      if ($("#dialog").open && $("#modalForm") === form) $("#dialog").close();
      render();
      if (task()?.id === t.id) $("#note")?.focus();
      return;
    }
    case "session-jump":
      modal("优先处理此要求", "<p>当前执行会保留，这条要求会排到后续队列前面。</p>",
        () => cmd("session.jump", { id: t.id, item: id }), "确认排序");
      return;
    case "session-requeueSteer":
      modal("重新排队此次引导", "<p>引擎此前可能已接收这条引导。核对本轮过程后，如仍需再次发送，确认将它排入后续轮次。</p>",
        () => cmd("session.requeueSteer", { id: t.id, item: id }), "确认重新排队");
      return;
    case "session-model":
      modal(
        "会话模型",
        modelFields(t.engine, t),
        (f) => cmd("session.model", { id: t.id, ...Object.fromEntries(f) }),
        "用于后续轮次",
      );
      return;
    case "tree": {
      const endpoint = "/api/tree?space=" + s.id + "&task=" + id;
      modal(
        "工作区文件",
        '<label>按路径筛选<input id="treeQuery" type="search" autofocus></label><div id="treeResults"></div>',
      );
      const input = $("#treeQuery"),
        results = $("#treeResults");
      let seq = 0;
      async function update() {
        const current = ++seq;
        const data = await (
          await fetch(endpoint + "&q=" + encodeURIComponent(input.value))
        ).json();
        if (current !== seq) return;
        if (data.error) {
          results.textContent = data.error;
          return;
        }
        results.innerHTML =
          "<small>匹配 " +
          data.total +
          " 个文件，最多显示 250 个</small>" +
          data.files
            .map((f) =>
              button(esc(f.path), "blob", id + ":" + f.oid, "searchresult"),
            )
            .join("");
      }
      input.oninput = () => update().catch((e) => toast(userError(e)));
      await update();
      return;
    }
    case "blob": {
      const [key, oid] = id.split(":");
      const data = await (
        await fetch("/api/tree?space=" + s.id + "&task=" + key + "&blob=" + oid)
      ).json();
      if (data.error) throw new Error(data.error);
      modal(
        data.path,
        '<pre class="docbody">' +
          esc(data.body) +
          "</pre>" +
          button("返回文件列表", "tree", key),
      );
      return;
    }
    case "dismiss":
      d.close();
      return;
    case "sidebar":
      return toggleSidebar();
    case "inspector":
      return desk.act("desk.drawer", task() ? "files" : "activity", tab);
    case "tab":
      if (innerWidth <= 760 && tab === id && id !== "plugins") {
        return toggleSidebar();
      }
      changeTab(id);
      return;
    case "room":
      goRoom(id);
      return;
    case "task":
      goTask(id);
      return;
    case "found": {
      const [rid, mid] = id.split(":");
      if (!forwardOriginAvailable(rid, mid)) return;
      goRoom(rid);
      jump(mid);
      return;
    }
    case "filter":
      filter = id;
      changeTab("tasks");
      return;
    case "reply":
      replyId = id;
      render();
      $("#draft")?.focus();
      return;
    case "pin": {
      const m = r.messages.find((m) => m.id === id);
      await cmd("message.pin", { channel: r.id, id, pinned: !m.pinned });
      if (d.open) d.close();
      return;
    }
    case "question.focus": {
      const control = document.querySelector('#main .chat-question form[data-task="' + CSS.escape(id) + '"] :is(textarea,select)');
      control?.scrollIntoView({ block: "center" });
      control?.focus();
      return;
    }
    case "reader.edit": {
      if (reading?.id !== id || state.actorRole === "viewer") return;
      const target = currentReaderTarget(reading.target);
      if (!target) return toast("请重新打开选中的正文。");
      if (typeof target.text !== "string" || target.text.length > 200000) return toast("只支持编辑 20 万字以内的正文。");
      return openReaderDraft(target);
    }
    case "thread.quote":
    case "thread.unquote": {
      const key = "thread-target:" + messageView().thread;
      if (name === "thread.quote") drafts.set(key,id);
      else drafts.delete(key);
      renderThreadDock();
      $("#threadReply")?.focus();
      return;
    }
    case "thread.locate":
      await mailAction("mail.closeThread", id);
      jump(id);
      return;
    case "thread": {
      messageView().thread = roomThreads(r).rootOf.get(id);
      showInspect = true;
      if (innerWidth <= 1100) document.body.classList.add("inspectopen");
      render();
      $("#threadReply")?.focus();
      return;
    }
    case "jump":
      jump(id);
      return;
    case "unreply":
      replyId = "";
      render();
      return;
    case "unattach":
      rememberDocs(attachmentKey(), []);
      render();
      return;
    case "origin":
      goRoom(t.channel);
      jump(t.origin);
      return;
    case "spaces":
      return spaceSwitcher.open($("#rail [data-act=spaces]"));
    case "space.inbox":
      if (state.spaces.some(space => pendingFor(space).actions.length)) messageView().inboxMode = "pending";
      return act("mail.page", "inbox");
    case "space.version": {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (!res.ok) throw Error("无法读取宿主版本。");
      const { version } = await res.json();
      return modal("版本信息", "<p>Daily 宿主 · " + esc(version || "版本未提供") + "</p>");
    }
    case "space.new":
      if (!state.localClient || state.actorRole !== "owner") return;
      modal("新建空间", field("新空间名称", "name"), async (f) =>
        enterSpace(await cmd("space.create", { name: f.get("name") })), "创建空间");
      return;
    case "repository":
      modal(
        "绑定本地代码仓库",
        field("Git 仓库绝对路径", "path") +
          "<p>填写已有提交的目录绝对路径。绑定会保存该仓库当前 HEAD 的快照。工作区只读该提交，各会话从独立工作目录执行。</p>" +
          (s.repository ? "<p>当前绑定 <strong>" + esc(s.repository.name) + "</strong> · <code>" +
            esc(s.repository.head) + "</code></p>" + button("解除现有绑定", "detachRepo") : ""),
        (f) => cmd("workspace.attach", { path: f.get("path") }),
        "绑定快照",
      );
      return;
    case "detachRepo":
      return modal("解除工作区绑定", "<p>确认解除与“" + esc(s.repository?.name || "当前目录") +
        "”的关联？后续任务将不再默认使用此目录。不会删除磁盘上的文件。</p>", () => cmd("workspace.detach"), "确认解除");
    case "crew-create":
    case "crew-edit":
      return teamMembers({ space:s, actor:{id:state.actorId,role:state.actorRole}, modal, cmd, goRoom, esc },
        name === "crew-edit" ? r : null, id);
    case "channel":
      modal("新建频道", field("频道名称", "name"), async (f) =>
        goRoom(await cmd("channel.create", { name: f.get("name") })),
      );
      return;
    case "agent": {
      const a = assistant(id);
      if (id && (!a || !["owner", "admin"].includes(state.actorRole))) return;
      const look = appearance(a || { id: crypto.randomUUID() });
      const taken = new Set(S().assistants.map(row => row.name));
      let number = 1;
      while (taken.has("新助手 " + number)) number++;
      const suggested = "新助手 " + number;
      const canConfigure = state.localClient && state.actorRole === "owner" && window.dailyDesktopKeys?.providerSettings;
      const originalPermissions = a ? allowedFieldActions(a) : [];
      const profileSpace = S().id, profileActor = messageReader(), profileRole = state.actorRole;
      let selectedDefault = a?.modelSelection || null, defaultChanged = false, resetLegacyModel = false;
      const defaultBot = { ...a, ...look, id: a?.id || "new", name: a?.name || "新助手", engine: a?.engine || "codex" };
      const legacyFields = (engine, value) => engine === "local" || modelCatalog().length ? "" : modelFields(engine, value);
      function describeDefault() {
        const picker = $("#assistantDefaultModel .model-picker-model");
        const manual = $('#assistantModelFields [name="model"]');
        const target = selectedDefault || modelCatalog().length || !manual ? picker : manual;
        for (const control of [picker, manual].filter(Boolean)) {
          if (control === target) control.dataset.settingField = "assistant.defaultModel";
          else delete control.dataset.settingField;
        }
        const { invalid, row } = modelDisplay(modelCatalog(), selectedDefault);
        const local = !selectedDefault && defaultBot.engine === "local";
        const engine = selectedDefault?.engine || defaultBot.engine;
        const reachable = selectedDefault ? Boolean(row?.available && !invalid) : local || Boolean(state.engines?.[engine]);
        const summary = $("#assistantExecution");
        summary.innerHTML = identityMark(engineIdentity(engine).mark, "manage") + "<b>" + esc(engineNames[engine] || engine) + "</b>";
        $("#assistantReadiness").textContent = local ? "只归档材料，不调用模型。" :
          invalid ? "请先检查模型来源。" :
          selectedDefault ? "将使用下面选定的模型来源。" :
          reachable ? "已检测到本机引擎，登录状态以实际调用为准。" :
          state.localClient ? "本机未检测到引擎。可先保存助手，或选择已连接的模型。" : "可先保存，执行能力由工作台所在设备提供。";
        const trial = $("#assistantTrial");
        if (trial) trial.disabled = !reachable;
        $("#assistantDefaultStatus").textContent = invalid
          ? invalid.replace(/，请在新消息中重新选择模型。?$/, "").replace(/[。！]$/, "") +
            "。请选择可用来源，或点击「仅恢复模型默认值」。"
          : "";
      }
      const configureSources = anchor => operations.openProvidersFromDraft(anchor, () => {
        bindDefaultModel();
        return $("#assistantDefaultModel .model-picker-model");
      });
      const bindDefaultModel = () => {
        chatModels.mount($("#assistantDefaultModel"), {
          scope: modelPickerScope(messageReader(), S().id, "assistant", defaultBot.id),
          label: "助手默认模型 · 保存配置后生效", title: "选择助手默认模型",
          resetLabel: "恢复引擎默认", bots: [defaultBot],
          get: () => selectedDefault,
          ...(canConfigure && { openSettings: () => configureSources($("#assistantDefaultModel .model-picker-model")) }),
          set: (_, value) => {
            selectedDefault = value;
            defaultChanged = true;
            resetLegacyModel = value === null;
            if (resetLegacyModel)
              for (const input of $("#assistantModelFields").querySelectorAll('[name="model"],[name="effort"]')) input.value = "";
            describeDefault();
            $("#modalForm [data-dirty]").textContent = "改动还没保存";
          },
        });
        describeDefault();
      };
      (a ? settingsModal : modal)(
        a ? "编辑助手 · " + a.name : "新建助手",
        '<div class="assistant-content"><section class="assistant-identity">' +
          '<div class="assistant-purpose"><label>名字<input name="name" maxlength="48" ' +
          (a ? 'required value="' + esc(a.name) + '"' : 'placeholder="' + suggested + '" aria-describedby="assistantNameHint"') + '></label>' +
          (a ? "" : '<small id="assistantNameHint">留空时使用「' + suggested + '」，之后可改。</small>') +
          '<label>职责<textarea name="role" required maxlength="3000" rows="2" placeholder="例如，核对材料并整理每周进展">' +
          esc(a?.role) + '</textarea></label></div>' + portraitEditor(look) + '</section>' +
          '<div class="assistant-columns"><fieldset data-setting-group><legend>默认模型</legend>' +
          '<div id="assistantExecution" class="model-provider-identity"></div><small id="assistantReadiness"></small>' +
          assistantEngineField(a) +
          '<span id="assistantDefaultModel"></span>' +
          '<div id="assistantModelFields">' +
          legacyFields(a?.engine || "codex", a) +
          '</div><p id="assistantDefaultStatus" role="status"></p>' +
          '<div class="assistant-actions">' + (canConfigure
            ? '<button type="button" class="textbtn" id="assistantSourceSettings">管理模型供应商</button>' : "") +
          '<button type="button" class="textbtn" id="agentDefaults">仅恢复模型默认值</button></div>' +
          '<small>仅用于此空间内此助手的新消息。临时选择和已排队消息保留原来源。</small></fieldset>' +
          '<section class="assistant-scope"><h2>权限与记忆</h2>' +
          '<small>仅在「' + esc(S().name) + '」生效。模型设置不会更改授权。</small>' +
          '<details class="assistant-field"' + (a ? " open" : "") + '><summary>现场操作权限 <span id="assistantGrantCount"></span></summary>' +
          '<fieldset><legend>授权范围</legend>' + Object.entries(fieldPermissions).map(([key, label]) =>
            '<label class="mk-permission"><input type="checkbox" name="fieldAction" value="' + key + '"' +
            (originalPermissions.includes(key) ? " checked" : "") + '>' + label + '</label>').join("") +
          '<small>新任务按此授权。收回权限后，已排队和运行中的任务也会在写入前重新检查。</small>' +
          '<button type="button" class="btn" id="resetFieldActions">关闭全部现场权限</button>' +
          '<div id="fieldGrant" hidden><p data-added-permissions></p><label class="mk-permission"><input type="checkbox" name="confirmGrant">' +
          '确认授予所列新增权限</label></div></fieldset></details>' +
          '<details class="assistant-context"' + (a ? " open" : "") + '><summary>长期记忆与经验 · 对空间成员可见</summary><label>空间背景（长期记忆）<textarea name="memory" maxlength="8000" rows="3">' +
          esc(a?.memory) +
          "</textarea></label>" +
          '<label>工作经验（已确认的纠正）<textarea name="lessons" maxlength="8000" rows="3">' +
          esc(a?.lessons) + '</textarea></label><small>背景和经验对空间成员可见，供新任务使用。</small></details>' +
          rulesSelection(a) +
          '</section></div></div><p data-dirty role="status"></p><p data-form-error role="alert"></p>',
        async (f, submitter) => {
          const tryChat = !a && submitter?.id === "assistantTrial";
          if (!a && !f.get("name").trim()) f.set("name", suggested);
          if (S().id !== profileSpace || messageReader() !== profileActor || state.actorRole !== profileRole)
            throw Error("空间或身份已变化，请重新打开助手配置");
          const fieldActions = f.getAll("fieldAction"), added = addedFieldActions(originalPermissions, fieldActions);
          if (added.length && f.get("confirmGrant") !== "on") throw Error("请核对新增现场权限并确认授权");
          const { confirmGrant, fieldAction, ...values } = Object.fromEntries(f);
          const saved = await cmd("assistant.save", {
            id,
            ...values,
            expectedRevision: a?.profileRevision || 0,
            ...(defaultChanged && { modelSelection: selectedDefault }),
            ...(resetLegacyModel && !f.has("model") && { model: "", effort: "" }),
            fieldActions,
            ...(added.length && { confirmFieldActions: added }),
            skillIds: f.getAll("selectedSkill"),
          });
          if (S().id !== profileSpace || messageReader() !== profileActor || state.actorRole !== profileRole) return;
          const dm = tryChat && S().channels.find(channel => channel.assistantId === saved);
          if (dm) {
            const example = values.engine === "local" && !selectedDefault
              ? "请归档这条记录，周五下午核对本周的观察结果。"
              : "请用一句话介绍你的职责，并告诉我需要准备什么材料。";
            if (!drafts.get(dm.id)) drafts.set(dm.id, example);
            goRoom(dm.id);
            requestAnimationFrame(() => { if (roomId === dm.id) $("#draft")?.focus(); });
          } else if (tab === "members") await marketPages.act("market.assistant", saved);
        },
      );
      if (!a) {
        const primary = $("#modalForm footer .primary");
        primary.insertAdjacentHTML("afterend", '<button class="btn" type="submit" id="assistantTrial" aria-describedby="assistantTrialHint">保存并试聊</button>');
        $("#modalForm footer").insertAdjacentHTML("beforebegin", '<small id="assistantTrialHint">试聊只填写私信草稿，由你发送。</small>');
      }
      bindDefaultModel();
      const sourceSettings = $("#assistantSourceSettings");
      if (sourceSettings) sourceSettings.onclick = () => configureSources(sourceSettings);
      const profileForm = $("#modalForm");
      function reflectGrant() {
        const current = new FormData(profileForm).getAll("fieldAction");
        $("#assistantGrantCount").textContent = current.length ? "已选 " + current.length + " 项" : "未授权";
        const added = addedFieldActions(originalPermissions, current);
        const grant = profileForm.querySelector("#fieldGrant");
        grant.hidden = !added.length;
        grant.querySelector("input").checked = false;
        grant.querySelector("[data-added-permissions]").textContent = added.length ?
          `新增${added.map(key => fieldPermissions[key]).join("、")}。保存后仅本空间此助手的新任务可用，图谱提案仍需人工确认。` : "";
      }
      reflectGrant();
      if (!a) profileForm.elements.role.focus({ preventScroll: true });
      profileForm.addEventListener("change", event => { if (event.target.name === "fieldAction") reflectGrant(); });
      $("#resetFieldActions").onclick = () => {
        for (const input of profileForm.querySelectorAll('[name="fieldAction"]')) input.checked = false;
        reflectGrant();
        profileForm.querySelector("[data-dirty]").textContent = "现场权限将在保存后关闭";
      };
      $("#modalForm").addEventListener("input", () => { $("#modalForm [data-dirty]").textContent = "改动还没保存"; }, { once: true });
      $("#modalForm").addEventListener("change", (event) => {
        if (!["shape", "tone"].includes(event.target.name)) return;
        const form = event.currentTarget.elements;
        $("#portraitPreview").innerHTML = portrait({shape: form.shape.value, tone: form.tone.value});
        botMotion.preview();
      });
      $("#agentDefaults").onclick = () => {
        const form = $("#modalForm");
        for (const input of form.querySelectorAll('[name="model"],[name="effort"]')) input.value = "";
        selectedDefault = null;
        defaultChanged = true;
        resetLegacyModel = true;
        bindDefaultModel();
        form.querySelector("[data-dirty]").textContent = "模型将在保存后恢复默认值";
      };
      $('#modalForm select[name="engine"]').onchange = (e) => {
        defaultBot.engine = e.target.value;
        if (defaultBot.engine === "local") {
          selectedDefault = null;
          defaultChanged = true;
          $("#assistantDefaultModel").replaceChildren();
        }
        $("#assistantModelFields").innerHTML =
          legacyFields(e.target.value);
        if (defaultBot.engine !== "local") bindDefaultModel();
        else describeDefault();
      };
      return;
    }
    case "assign":
      return assign();
    case "convert":
      return assign(id);
    case "search":
      search();
      return;
    case "key-help": {
      const shortcut = await window.dailyDesktopKeys?.windowShortcut();
      settingsModal("键盘快捷键", "<dl><dt>Alt + Shift + I（桌面版）</dt><dd>聚焦已启用的灵动岛，Esc 返回</dd><dt>Ctrl / ⌘ + K</dt><dd>查找页面、资料、消息与现场证据</dd>" +
        (shortcut ? "<dt>" + esc(shortcut.key.replace("Control", "Ctrl")) + "</dt><dd>" +
          (shortcut.registered ? "从其他应用唤起或收起 Daily" : "全局唤起未能注册，请检查系统按键占用") + "</dd>" : "") +
        (shortcut ? "<dt>" + esc(shortcut.captureKey.replace("Control", "Ctrl")) + "</dt><dd>" +
          (shortcut.captureRegistered ? "截取指针所在屏幕，圈选后加入指定对话草稿" : "截图快捷键已被占用") + "</dd>" : "") +
        "<dt>Ctrl / ⌘ + F</dt><dd>查找当前会话或聊天</dd><dt>Ctrl / ⌘ + T</dt><dd>保存当前会话分组</dd>" +
        "<dt>Ctrl / ⌘ + B</dt><dd>展开或收起列表</dd><dt>Enter</dt><dd>发送，搜索时打开首条结果</dd>" +
        "<dt>Shift + Enter</dt><dd>输入框换行</dd><dt>Esc</dt><dd>关闭当前弹窗</dd></dl>");
      return;
    }
    case "newdoc":
      modal(
        "新建资料",
        field("标题", "title") + field("正文", "body", "", true),
        async (f) => {
          await cmd("doc.save", Object.fromEntries(f));
          toast("资料已保存");
        },
      );
      return;
    case "import":
    case "mailUpload": {
      const file = document.createElement("input"),
        key = name === "mailUpload" ? attachmentKey() : null;
      if (key && d.open) d.close();
      file.type = "file";
      file.multiple = true;
      file.onchange = () => importMessageFiles(file.files, s.id, key);
      file.click();
      return;
    }
    case "attach": {
      const key = attachmentKey(),
        inputDocs = selectedDocs(key);
      modal(
        "引用资料",
        button("上传本地文件", "mailUpload") + noteControl() +
          "<p>也可以将文件拖入输入框，或粘贴图片。</p>" +
          (s.docs.length
            ? '<div class="checks">' +
              s.docs
                .filter(
                  (d) => !d.deletedAt && (!d.privateOwner || d.privateOwner === r.privateOwner),
                )
                .map(
                  (d) =>
                    '<label><input name="docs" type="checkbox" aria-label="' + esc(d.title) +
                    '" aria-describedby="ref-' + esc(d.id) + '" value="' + esc(d.id) +
                    '" ' +
                    (inputDocs.includes(d.id) && !invalidReference(d.id,key) ? "checked" : "") +
                    ">" +
                    '<span id="ref-' + esc(d.id) + '">' + esc(documentIdentity(s,d)) +
                    "</span></label>" + (d.body && !d.blob ? '<details class="reference-preview"><summary>预览文字</summary><p>' +
                      esc(d.body.slice(0, 500)) + '</p></details>' : ""),
                )
                .join("") +
              "</div>"
            : ""),
        (f) => {
          const ids = f.getAll("docs");
          if (key !== attachmentKey() || ids.some(id => !doc(id) || doc(id).deletedAt ||
            revisionOf(doc(id)) !== revisionOf(s.docs.find(d => d.id === id))))
            throw Error("资料已变化，请关闭后重新选择。");
          rememberDocs(key, ids, true);
        },
        "确定",
      );
      return;
    }
    case "chat.citation": {
      const [draft, offset] = id.split(":");
      const delivery = doc(draft), cite = delivery?.citations?.[Number(offset)];
      const run = S().tasks.find(t => t.id === delivery?.task);
      if (!cite || !run || run.revokedInputs?.includes(cite.doc)) return toast("本会话无法访问该原件");
      await openOriginal(cite, S(), { modal, esc, back: "" });
      return;
    }
    case "chat.useTranscript": {
      const [draft, file] = id.split(":");
      const delivery = doc(draft), recording = doc(file);
      const run = findTask(delivery?.task);
      if (!run || !recording?.original || run.revokedInputs?.includes(file)) return toast("本会话无法使用该转录");
      const receiver = assistant(run.assistant)?.name || "原助手";
      modal("授权转录并继续核对", "<p>将《" + esc(recording.title) + "》的第 " + recording.revision +
        " 版转录交给" + esc(receiver) + "，结合会话中仍获授权的资料核对，结果回到原话题。</p><p>" +
        (run.engine === "local" ? "本轮只在本机整理。" : "转录文字将交给当前配置的 " + esc(run.engine) + " 引擎处理。") +
        '</p><details><summary>核对转录原文</summary><p class="prose">' + esc(recording.body) +
        '</p></details><p role="alert" data-form-error></p>', async () => {
          await cmd("session.useTranscript", { id: run.id, doc: file, expectedRevision: recording.revision, expectedVersion: draft });
          toast("已交给" + receiver + "，结果将回到原话题");
        }, "授权并继续");
      return;
    }
    case "chat.revokeAttachment": {
      const [session, source] = id.split(":");
      await cmd("session.revokeAttachment", { id: session, doc: source });
      toast("附件已从本会话后续轮次移除");
      return;
    }
    case "reader.origin":
      return visitDocumentSource();
    case "reader.return":
      return returnFromDocumentSource();
    case "doc":
      openDoc(id, { trigger });
      return;
    case "chat.recording": {
      const [file, session] = id.split(":");
      if (session && findTask(session)?.revokedInputs?.includes(file)) throw Error("本会话已撤回录音授权");
      return openDoc(file, session);
    }
    case "asr.setup":
      return setupTranscription({ modal, esc, button, select }, id);
    case "transcribeAudio": {
      const [file, session = ""] = id.split(":");
      return transcribeAudio({ modal, cmd, button, openDoc, space: sid }, doc(file), session);
    }
    case "editTranscript": {
      const recording = doc(id);
      const duration = document.querySelector("#modalForm audio")?.duration;
      modal("录音时间戳转录", '<label>每行填写时间戳和对应原话<textarea required rows="7" maxlength="60000" name="text" placeholder="00:12 主管原话">' +
        esc(recording.original ? recording.body : "") + '</textarea></label><p role="alert" data-form-error></p>', async (form) => {
        const text = form.get("text");
        if (Number.isFinite(duration) && text.trim().split(/\r?\n/).some((line) =>
          line.trim().split(/\s/)[0].split(":").reduce((n, part) => n * 60 + Number(part), 0) >= duration))
          throw Error("有时间戳超过录音时长，请核对原件");
        await cmd("doc.transcript", { id, text, expectedRevision: recording.revision || 1 });
        openDoc(id);
      }, "保存转录");
      return;
    }
    case "archive":
      return modal("归档会话", "<p>“" + esc(t.title) + "”将移入已归档，仍可在会话筛选中查找历史记录。</p>",
        () => cmd("task.archive", { id, expectedVersion: t.versions.at(-1) }), "确认归档");
    case "accept":
    case "pause":
    case "resume":
    case "prioritize":
      await cmd("task." + name, { id, expectedVersion: t?.versions.at(-1) });
      return;
    case "revise": {
      const expectedVersion = t.versions.at(-1);
      modal(
        "退回修改",
        field("修改意见", "text", "", true),
        (f) => cmd("task.revise", { id, expectedVersion, text: f.get("text") }),
        "提交修改意见",
      );
      return;
    }
    case "restore": {
      const v = doc(id),
        owner = findTask(v.task),
        expectedVersion = owner.versions.at(-1);
      modal(
        "恢复第 " + v.version + " 稿",
        "<p>将此稿及当时的修改意见恢复为新版本，重新进入验收。已有版本仍可查看。</p>",
        async () => {
          await cmd("task.restore", {
            id: owner.id,
            version: id,
            expectedVersion,
          });
          goTask(owner.id);
        },
        "恢复为新稿",
      );
      return;
    }
    case "human-step":
      modal(
        "转交本人操作",
        field("需要本人在外部应用完成什么", "step", "", true),
        (f) => cmd("session.handoff", { id, step: f.get("step") }),
        "暂停并交接",
      );
      return;
    case "human-done":
    case "human-later": {
      const [taskId, question] = id.split(":");
      await cmd("task.handback", {
        id: taskId,
        question,
        outcome: name === "human-done" ? "done" : "pause",
      });
      d.close();
      return;
    }
    case "answer": {
      const q = findTask(id).question;
      if (q?.kind === "handoff") {
        const mayConfirm =
          state.actorRole !== "viewer" &&
          (state.actorId === "owner" || state.actorId === q.assignee);
        modal(
          "等待本人操作",
          '<p class="prose">' +
            esc(q.text) +
            "</p><p>请在对应应用完成操作，返回此处确认即可。</p>" +
            (mayConfirm
              ? "<footer>" +
                button("暂缓处理", "human-later", id + ":" + q.id) +
                button(
                  "已完成，继续执行",
                  "human-done",
                  id + ":" + q.id,
                  "btn primary",
                ) +
                "</footer>"
              : "<p>等待发起人或所有者确认。</p>"),
        );
        return;
      }
      modal(
        "助手需要你的决定",
        q.options.length
          ? select(
              q.text,
              "text",
              q.options.map((x) => [x, x]),
            )
          : field(q.text, "text", "", true),
        (f) => cmd("task.answer", { id, question: q.id, text: f.get("text") }),
        "答复并继续",
      );
      return;
    }
    case "fork":
    case "branch": {
      const base = name === "branch" ? doc(id) : null;
      const parent = base ? findTask(base.task) : findTask(id);
      modal(
        "派生任务",
        field("新任务要求", "text", parent.prompt, true),
        async (f) =>
          goTask(
            await cmd("task.fork", {
              id: parent.id,
              version: base?.id,
              text: f.get("text"),
            }),
          ),
        "开始新任务",
      );
      return;
    }
    case "settings":
      return operations.settings();
    case "appearance":
      settingsModal(
        "外观 · 此设备",
        select(
          "外观",
          "theme",
          [
            ["auto", "跟随系统"],
            ["light", "浅色"],
            ["dark", "深色"],
          ],
          localStorage.theme || "auto",
        ) + select("界面字号 · 此设备", "fontSize", fontSizes, selectedFontSize()) +
          "<p>外观和字号保存在此设备的当前客户端，切换空间时继续使用。</p>" +
          (state.localClient ? button("查看本机引擎状态", "engine.settings") : ""),
        (f) => {
          localStorage.fontSize = f.get("fontSize");
          applyFontSize();
          localStorage.theme = f.get("theme");
          document.documentElement.dataset.theme = f.get("theme");
        },
      );
      return;
    case "engine.settings":
      if (!state.localClient) return;
      settingsModal("本机引擎 · 此宿主", '<div data-engine-status>正在检测本机引擎…</div>' +
        '<p>未发现的引擎可在宿主安装或登录后重新检测。使用托管模型时，可在助手配置中改选已获授权的来源。</p>' +
        button("重新检测本机引擎", "engine.settings") +
        (state.actorRole === "owner" && window.dailyDesktopKeys?.providerSettings ? button("打开模型供应商", "ops.providers") : ""));
      return discovery.settings($("[data-engine-status]"), true);
  }
}
function forwardOriginAvailable(rid, mid) {
  const original = S().channels.find(c => c.id === rid)?.messages.find(m => m.id === mid);
  if (original && !original.withdrawn && !original.deleted) return true;
  toast("原消息已撤回、删除或不再可见，已留在当前页面。");
  return false;
}

function forwardDialog(space, source, id, batch) {
  const reader = messageReader();
  const messages = source.messages.filter(m => !m.deleted && !m.withdrawn && !plainReceipt(m));
  const first = messages.find(m => m.id === id);
  if (!first) return toast("消息已不再可用");
  const scope = first.privateOwner || source.privateOwner;
  const destinations = space.channels.filter(c => c.id !== source.id && (!scope || c.privateOwner === scope));
  if (!destinations.length) {
    return toast(source.team ? "群消息只在原群可见，不能转发到群外。" : "没有其他相同可见范围的对话。");
  }
  function destinationLabel(c) {
    if (c.team) return "群聊 · " + c.name + "（" + c.team.members.length + " 人，" + c.team.assistants.length + " 位助手）";
    return (c.privateOwner ? "我的私信 · " : "共享频道 · ") + c.name;
  }
  const filesOf = rows => [...new Set(rows.flatMap(m => [...(m.docs || []), ...(m.artifact ? [m.artifact] : [])]))];
  const fileLabel = d => d.title + (d.version ? " · 第 " + d.version + " 稿" : " · v" + (d.revision || 1));
  const choices = batch ? '<fieldset class="checks"><legend>按原顺序转发 2 至 20 条消息</legend>' +
    messages.map(m => '<label><input type="checkbox" name="ids" value="' + esc(m.id) + '"' +
      (m.id === id ? " checked" : "") + '> ' + esc(m.author) + " · " + esc(m.body.slice(0, 120)) + "</label>").join("") +
    "</fieldset>" : "";
  function selected(f) {
    if (!batch) return [first];
    const ids = new Set(f.getAll("ids"));
    return messages.filter(m => ids.has(m.id));
  }
  modal(batch ? "合并转发消息" : "转发消息",
    select("接收对话", "to", [["", "请选择接收对话"], ...destinations.map(c => [c.id, destinationLabel(c)])], "") +
    '<p data-forward-audience aria-live="polite"></p>' + choices +
    '<section data-forward-preview aria-label="转发预览"></section>' +
    '<small>转发不会启动助手。撤回原消息不会删除转发的正文。附件仍引用原件。</small><p role="alert" data-form-error></p>',
    async f => {
      const rows = selected(f);
      if (batch && (rows.length < 2 || rows.length > 20)) throw Error("请选择 2 至 20 条消息");
      const target = destinations.find(c => c.id === f.get("to"));
      if (!target || S().id !== space.id || reader !== messageReader()) throw Error("请重新确认接收对话");
      const latest = S().channels.find(c => c.id === target.id);
      if (!latest || destinationLabel(target) !== destinationLabel(latest) ||
          (target.team?.revision || 0) !== (latest.team?.revision || 0))
        throw Error("接收范围已变更，请重新选择");
      if (filesOf(rows).some(key => {
        const file = doc(key);
        const original = space.docs.find(d => d.id === key);
        return !file || !original || file.deletedAt || fileLabel(original) !== fileLabel(file) ||
          (file.privateOwner && file.privateOwner !== target.privateOwner);
      }))
        throw Error("附件已变更、不可见或不能分享至所选对话，请重新核对");
      await cmd(batch ? "message.forwardBatch" : "message.forward", {
        channel: source.id, to: target.id, ...(batch ? { ids: rows.map(m => m.id) } : { id }),
        forwardCheck: { teamRevision: target.team?.revision || 0, edits: rows.map(m => m.editRevision || 0) },
      });
      toast("已转发到" + destinationLabel(target));
    }, "确认转发");
  const form = $("#modalForm");
  form.elements.to.required = true;
  function update() {
    const rows = selected(new FormData(form));
    const target = destinations.find(c => c.id === form.elements.to.value);
    form.querySelector("[data-forward-audience]").textContent = !target ? "请先核对接收范围" :
      target.team ? "群成员可见，后续加入的成员也可查看历史。当前成员有" +
        target.team.members.map(key => key === reader ? "我" : key === "owner" ? "空间所有者" :
          space.members?.find(m => m.id === key)?.name || "群成员").join("、") + "。" :
      target.privateOwner ? "这条私信仅你可见。" : "此频道对空间成员可见。";
    const keys = filesOf(rows);
    const files = keys.map(key => {
      const d = space.docs.find(file => file.id === key);
      return d && !d.deletedAt ? esc(fileLabel(d)) : "附件不可用";
    });
    const body = rows.map(m => (batch ? m.author + " · " + date(m.at) + "\n" : "") + m.body).join("\n\n");
    form.querySelector("[data-forward-preview]").innerHTML =
      "<strong>将发送 " + rows.length + " 条消息 · " + keys.length + " 份附件</strong>" +
      (files.length ? "<ul>" + files.map(name => "<li>" + name + "</li>").join("") + "</ul>" : "") +
      '<div class="handoff-preview">' + esc(body) + "</div>";
    form.querySelector("footer .primary").disabled = !target || (batch && (rows.length < 2 || rows.length > 20));
  }
  form.addEventListener("change", update);
  update();
}

function showMessageMenu(anchor, id) {
  const r = room(), s = S(), reader = messageReader();
  const m = r.messages.find(row => row.id === id);
  if (!m || m.withdrawn || m.deleted) return;
  const prefs = readerPrefs(r, reader);
  const writable = state.actorRole !== "viewer";
  const sourceRun = findTask(m.relatedTask || messageDelivery(m)?.task || m.task);
  const content = !m.withdrawn && !m.deleted && messageDelivery(m);
  const bodyDoc = content && !deliveryFiles(content).length ? content.id : undefined;
  const trace = m.teamRun ? traceKey({ origin: m.id }) : sourceRun && (m.turnState || content)
    ? traceKey({ taskId: sourceRun.id, epoch: messageTraceEpoch(m, sourceRun, content) }) : "";
  const extra = (trace ? button("查看过程", "trace.open", trace) : "") +
    (m.docs || []).map(doc).filter(stickerImage).map(image => {
    const saved = readerPrefs(s, reader).stickers?.includes(image.id);
    return button((saved ? "移出个人表情" : "收藏为表情") + " · " + esc(image.title),
      saved ? "mail.stickerRemove" : "mail.stickerSave", image.id);
  }).join("") + (writable ?
    planning.messageLink(r, m) + button("发给会话", "mail.toSession", id) +
    (!m.task && !m.relatedTask ? button("转为任务", "convert", id) : "") +
    (["owner","admin"].includes(state.actorRole) && m.body && !m.withdrawn
      ? button("设为自动化", "mail.schedule", id) : "") +
    (!r.privateOwner && !m.privateOwner && !r.assistantId &&
      (reader !== "owner" || s.members?.some(person => person.role !== "viewer")) ?
        button("请同事补充", "mail.consult", id) : "") +
    mesh.dispatch(m) + bridges.shareButton(m) +
    "<hr>" + button("以此创建问题", "mail.newLoop", id) + button("发给问题闭环", "mail.toLoop", id) +
    button(m.resolved ? "重新打开" : "标为已解决", "mail.resolve", id) : "");
  toolsUI.show(anchor,m,{saved:prefs.saved?.includes(id),owned:writable && isOwn(m,reader),source:sourceRun?.id, bodyDoc, extra});
}

async function mailAction(name, id) {
  const s = S(),
    r = room(),
    reader = messageReader(),
    view = messageView(),
    dialog = $("#dialog");
  const roomById = (key) => s.channels.find((c) => c.id === key);
  const msg = (rid, mid) => roomById(rid)?.messages.find((m) => m.id === mid);
  const hide = () => {
    if (dialog.open) dialog.close();
  };
  switch (name) {
    case "mail.filter":
      view.filter = id;
      render();
      return;
    case "mail.page":
      view.page = id;
      view.returnInbox = false;
      view.returnPending = "";
      holdUnread = "";
      changeTab("chat");
      return;
    case "mail.inboxFilter":
      view.onlyNew = id === "new";
      view.inboxMode = id;
      render();
      return;
    case "mail.search": {
      modal(
        "搜索当前对话",
          '<label>搜索内容<input id="mailQuery" type="search" autofocus placeholder="正文、发言人或文件名"></label>' +
          select(
            "范围",
            "mode",
            [
              ["all", "全部消息"],
              ["pinned", "已置顶"],
              ["resolved", "已解决"],
              ["file", "附件与交付物"],
              ["saved", "我的收藏"],
            ],
            "all",
          ) +
          '<div id="mailHits"></div>',
      );
      const query = $("#mailQuery"),
        mode = $("#modalForm select");
      function update() {
        const str = query.value.trim().toLowerCase(),
          saved = new Set(readerPrefs(r, reader).saved || []);
        const hits = [...r.messages]
          .reverse()
          .filter((m) => {
            if (m.deleted || m.withdrawn) return false;
            const delivery = messageDelivery(m);
            const names = (m.docs || []).map(doc).filter(d => d && !d.deletedAt).map(d => d.title);
            const searchText = [m.author, visibleMessageBody(m), ...names, delivery?.title,
              ...deliveryFiles(delivery).map(file => file.name)].join(" ").toLowerCase();
            return searchText.includes(str) &&
              (mode.value === "all" ||
                (mode.value === "pinned" && m.pinned) ||
                (mode.value === "resolved" && m.resolved) ||
                (mode.value === "file" && (m.artifact || m.docs?.length)) ||
                (mode.value === "saved" && saved.has(m.id)));
          });
        $("#mailHits").innerHTML =
          "<small>" +
          hits.length +
          " 条结果</small>" +
          hits
            .slice(0, 100)
            .map((m) =>
              button(
                "<small>" +
                  esc(m.author) +
                  " · " +
                  date(m.at) +
                  "</small> " +
                  esc(visibleMessageBody(m).slice(0, 120)),
                "mail.found",
                r.id + ":" + m.id,
                "searchresult",
              ),
            )
            .join("");
      }
      query.oninput = update;
      mode.onchange = update;
      update();
      return;
    }
    case "mail.room": {
      const c = roomById(id),
        p = readerPrefs(c, reader),
        last = c.messages.at(-1);
      modal(
        c.name + " · 对话选项",
        '<div class="checks">' +
          [
            ["pinned", p.pinned ? "取消置顶" : "置顶对话"],
            ["muted", p.muted ? "恢复提醒" : "开启免打扰"],
            ["archived", p.archived ? "移出归档" : "归档对话"],
          ]
            .map(([key, label]) => button(label, "mail.pref", c.id + ":" + key))
            .join("") +
          button("查看对话资料", "mail.info", c.id + ":files") +
          (last
            ? button("标为未读", "mail.unread", c.id + ":" + last.id) +
              button("全部标为已读", "mail.read", c.id + ":" + last.id)
            : "") +
          "</div>",
      );
      return;
    }
    case "mail.info": {
      const [rid, key] = id.split(":"),
        c = roomById(rid),
        content = sharedContent(s, c);
      const types = {
        media: "媒体",
        files: "文件",
        links: "链接",
        pins: "置顶",
      };
      const tabs = Object.entries(types)
        .map(([group, label]) =>
          button(
            label + " " + content[group].length,
            "mail.info",
            rid + ":" + group,
            group === key ? "btn primary" : "btn",
          ),
        )
        .join("");
      const rows = content[key]
        .map(({ message: m, doc: d, url }) => {
          const title = d?.title || url || m.body;
          return (
            '<article class="mailshared"><header><b>' +
            esc(title) +
            "</b><small>" +
            esc(m.author) +
            " · " +
            date(m.at) +
            "</small></header><div>" +
            (d
              ? button("打开资料", "doc", d.id)
              : url
                ? button("复制链接", "mail.copyUrl", url)
                : "") +
            button("定位消息", "mail.found", rid + ":" + m.id) +
            "</div></article>"
          );
        })
        .join("");
      modal(
        c.name + " · 对话资料",
        '<div class="mailinfotabs">' +
          tabs +
          "</div>" +
          (rows || '<p class="mailnone">暂无' + types[key] + "</p>"),
      );
      return;
    }
    case "mail.copyUrl": {
      try {
        await navigator.clipboard.writeText(id);
        toast("链接已复制");
      } catch {
        modal(
          "复制链接",
          '<label>选中后复制<input readonly value="' + esc(id) + '"></label>',
        );
        $("#modalForm input").select();
      }
      return;
    }
    case "mail.pref": {
      const [rid, key] = id.split(":"),
        c = roomById(rid),
        value = !readerPrefs(c, reader)[key];
      await cmd("mailbox.pref", { channel: rid, key, value });
      hide();
      if (
        key === "archived" &&
        value &&
        view.page === "room" &&
        roomId === rid
      ) {
        const next = S().channels.find(
          (c) => c.id !== rid && !readerPrefs(c, reader).archived,
        );
        if (next) goRoom(next.id);
        else {
          view.page = "inbox";
          changeTab("chat");
        }
      } else render();
      return;
    }
    case "mail.read":
    case "mail.unread": {
      const [rid, mid] = id.split(":");
      if (name === "mail.unread") holdUnread = sid + ":" + rid;
      await cmd(name === "mail.read" ? "mailbox.read" : "mailbox.unread", {
        channel: rid,
        id: mid,
      });
      view.visit = null;
      hide();
      render();
      return;
    }
    case "mail.schedule": {
      const message = msg(r.id, id);
      if (!message?.body || message.withdrawn ||
          !["owner", "admin"].includes(state.actorRole)) return;
      const preset = parsePlan(message.body, Date.now(), state.timezone) || { prompt: message.body, ambiguous: true };
      return operations.schedule("", { ...preset, channel: r.id });
    }
    case "mail.copy":
      await navigator.clipboard.writeText(visibleMessageBody(msg(r.id, id)));
      hide();
      toast("已复制正文");
      return;
    case "mail.newLoop": {
      const m = msg(r.id, id);
      const create = async (params) => {
        const loopId = await cmd("message.createLoop", { channel: r.id, id, ...params });
        hide();
        await fdePages.act("fde.open", loopId);
      };
      if (m.privateOwner || r.privateOwner) {
        modal("从私信创建空间问题", field("可对空间成员公开的问题名称", "title") +
          '<p>空间成员将看到这个名称。私信原文、附件与来源仅你可见。</p>',
          (f) => create({ title: f.get("title"), confirmSharedTitle: true }), "确认名称并创建");
      } else await create({});
      return;
    }
    case "mail.toSession":
    case "mail.toLoop": {
      const m = msg(r.id, id);
      const owner = m.privateOwner || r.privateOwner;
      const isLoop = name === "mail.toLoop";
      const choices = isLoop
        ? s.loops.filter((loop) => loop.stage !== "closed")
        : s.tasks.filter((task) => !["accepted", "archived"].includes(task.status) &&
          (!owner || (task.privateOwner || s.channels.find((c) => c.id === task.channel)?.privateOwner) === owner));
      if (!choices.length) throw Error(isLoop ? "请先创建进行中的问题闭环" : "当前可见范围内没有可接收消息的会话");
      const title = isLoop ? "发给问题闭环" : "发给会话";
      modal(title, select(isLoop ? "目标闭环" : "目标会话", "to", choices.map((row) => [row.id, row.title])) +
        (isLoop && owner ? '<p class="fde-muted">这条私信线索仅自己可见。</p>' : "") +
        '<p class="prose">' + esc(m.body.slice(0, 180)) + '</p><p class="fde-error" data-form-error role="alert"></p>',
      async (f) => {
        await cmd(isLoop ? "message.toLoop" : "message.toSession", { channel: r.id, id, to: f.get("to") });
        toast(isLoop ? "已投递到问题闭环" : "已加入会话队列");
      }, "投递");
      return;
    }
    case "mail.edit":
    case "mail.withdraw":
    case "mail.delete": {
      const m = msg(r.id, id),
        withdraw = name !== "mail.edit",
        deleting = name === "mail.delete";
      const params = {
        space: s.id,
        channel: r.id,
        id,
        expectedRevision: m.editRevision || 0,
      };
      modal(
        deleting ? "删除这条消息？" : withdraw ? "撤回这条消息？" : "编辑消息",
        withdraw
          ? deleting ? "<p>消息将从消息流移除，保留已有回复和事项的来源关系。</p>"
            : "<p>原位置将显示撤回提示。已有的话题回复、转发和关联任务会保留。</p>"
          : field("正文", "text", m.body, true),
        (f) =>
          cmd(
            name.replace("mail.", "message."),
            withdraw ? params : { ...params, text: f.get("text") },
          ),
        deleting ? "删除" : withdraw ? "撤回" : "保存",
      );
      return;
    }
    case "mail.resolve":
      await cmd("message.resolve", {
        channel: r.id,
        id,
        value: !msg(r.id, id).resolved,
      });
      hide();
      return;
    case "mail.consult": {
      const people = [{ id: "owner", name: "空间所有者" }, ...(s.members || [])].filter((person) =>
        person.id !== reader && person.role !== "viewer");
      if (!people.length) throw Error("空间里还没有其他可答复成员");
      modal("请同事补充",
        select("由谁答复", "recipient", people.map((person) => [person.id, person.name])) +
        '<label>需要确认什么<textarea name="text" required maxlength="2000"></textarea></label>' +
        '<p>问题和答复将发到共享频道「' + esc(r.name) + '」的原话题，频道成员可见。</p>',
        (f) => cmd("message.consult", { channel: r.id, id, recipient: f.get("recipient"), text: f.get("text") }),
        "确认发送到频道");
      return;
    }
    case "mail.consultAnswer":
      modal("答复同事", '<label>答复<textarea name="text" required maxlength="4000"></textarea></label>' +
        '<p>此答复会留在共享频道「' + esc(r.name) + '」的原话题，频道成员可见。</p>',
        (f) => cmd("message.consultAnswer", { channel: r.id, id, text: f.get("text") }), "确认回传");
      return;
    case "mail.forwardBatch":
    case "mail.forward":
      return forwardDialog(s, r, id, name === "mail.forwardBatch");
    case "mail.closeThread":
      view.thread = null;
      document.body.classList.remove("inspectopen");
      render();
      document
        .querySelector(
          '.msgtools [data-act="thread"][data-id="' + CSS.escape(id) + '"]',
        )
        ?.focus();
      return;
    case "mail.save":
      await cmd("mailbox.bookmark", {
        channel: r.id,
        id,
        value: !readerPrefs(r, reader).saved?.includes(id),
      });
      hide();
      return;
    case "mail.stickerSave":
    case "mail.stickerRemove":
      await cmd("mailbox.sticker", { doc: id, value: name === "mail.stickerSave" });
      hide();
      return;
    case "mail.react": {
      const [mid, emoji] = id.split(":"),
        m = msg(r.id, mid);
      await cmd("message.react", {
        channel: r.id,
        id: mid,
        emoji,
        value: !m.reactions?.[emoji]?.includes(reader),
      });
      hide();
      return;
    }
    case "mail.keywords":
      settingsModal(
        "收件箱关键词",
        '<label>每行一个关键词，最多 16 个<textarea name="words" rows="5" autofocus>' +
          esc((readerPrefs(s, reader).keywords || []).join("\n")) +
          "</textarea></label>",
        (f) =>
          cmd("mailbox.keywords", {
            words: String(f.get("words"))
              .split(/\r?\n/)
              .map((x) => x.trim())
              .filter(Boolean),
          }),
      );
      return;
    case "mail.seen": {
      const space = s.id,
        latest = new Map();
      for (const i of personalInbox())
        if (i.unseen && !latest.has(i.room.id))
          latest.set(i.room.id, i.message.id);
      for (const [channel, id] of latest)
        await cmd("mailbox.seen", { space, channel, id });
      return;
    }
    case "mail.seenOne": {
      const [rid, mid] = id.split(":");
      await cmd("mailbox.seen", { channel: rid, id: mid, only: true });
      return;
    }
    case "mail.topic":
    case "mail.found": {
      const [rid, mid] = id.split(":");
      if (!forwardOriginAvailable(rid, mid)) return;
      if (view.page === "inbox") {
        await cmd("mailbox.seen", { channel: rid, id: mid, only: true });
        view.returnInbox = true;
      }
      hide();
      goRoom(rid);
      const root = roomThreads(room()).rootOf.get(mid);
      if (name === "mail.topic" || root && root !== mid) await act("thread", root || mid);
      jump(mid);
      return;
    }
  }
}
window.addEventListener("pagehide", () => render.rememberScroll?.());
window.addEventListener("focus", queueVisibleRead);
document.addEventListener("visibilitychange", queueVisibleRead);
function renderThreadDock() {
  const key = messageView().thread;
  if (!key || tab !== "chat" || messageView().page !== "room") return;
  const r = room(),
    rows = roomThreads(r).threads.get(key);
  if (!rows?.length) return;
  const draftKey = "thread:" + key;
  const targetKey = "thread-target:" + key;
  const target = drafts.get(targetKey);
  const webDraft = webThreadDraft(r, key, target);
  const quote = rows.find(m => m.id === target && !m.withdrawn && !m.deleted);
  const dock = $("#inspect");
  const sourceMessage = readerReturn?.destination === readerContext() ? readerReturn.message : null;
  dock.innerHTML =
    '<div class="inspecthead"><b>消息话题</b>' +
    returnFromDocumentSourceButton() +
    (messageView().returnPending ? button("返回待我处理", "pending.back", messageView().returnPending, "textbtn") : "") +
    (!messageView().returnPending && messageView().returnInbox ? button("返回收件箱", "mail.page", "inbox", "textbtn") : "") +
    ib("close", "关闭话题", "mail.closeThread", key) +
    "</div>" +
    '<div class="threadpane" data-root="' + esc(key) + '"><small>' +
    esc(r.name) + " · " + (rows.length - 1) + " 条回复</small>" +
    rows.map((m, index) => {
      const delivery = messageDelivery(m);
      const face = isOwn(m, messageReader()) ? avatar(m.author, "self") :
        desk.face(m.author, m.assistantId || findTask(m.relatedTask)?.assistant || r.assistantId);
      const source = m.id === sourceMessage;
      return '<article class="threadmsg' + (source ? ' document-source-anchor' : "") +
        '" id="thread-msg-' + esc(m.id) + '"' + (source ? ' tabindex="-1"' : "") + '>' +
        '<div class="thread-by">' + face + '<b>' + esc(m.author) + '</b><time>' + time(m.at) +
        '</time>' + (!index ? button("回到原消息","thread.locate",m.id,"textbtn") : "") + '</div>' +
        toolsUI.actions(m,true) +
        (m.reply && m.reply !== key && rows.some(x => x.id === m.reply && !x.withdrawn && !x.deleted)
          ? button(icon("reply") + esc(visibleMessageBody(rows.find(x => x.id === m.reply)).slice(0,68)), "jump", m.reply, "quote") : "") +
        routineSourceRow(r, m) + renderChatResult(m,delivery,"thread") + pendingButtons(r.id, m.id) + webSources.snapshot(m, "thread", state.localClient) + toolsUI.chips(m) +
        chatAttachments(m) +
        assignedTo(m).map(t => activityUI.current(t,"thread")).join("") +
        (m.teamRun || m.teamSummary ? teamActions.card(r,m,"thread") : "") +
        '</article>';
    }).join("") +
    '</div>' + latest("thread") + '<form id="threadForm">' +
    (target ? '<div class="contextchip">' + (quote ? '回复 ' + esc(quote.author + " · " + visibleMessageBody(quote).slice(0,45)) :
      "引用的消息已不可用，请取消引用") + ib("close", "取消引用", "thread.unquote") + "</div>" : "") +
    webSources.chips(webDraft, r.assistantId) +
    '<label>回复话题<textarea id="threadReply" rows="2">' +
    '\n' + esc(drafts.get(draftKey) || "") +
    '</textarea></label><div id="threadReplyMentions" class="checks" aria-label="提及助手" hidden></div><span id="threadModelPicker"></span>' + noteControl() + runningControl() + '<button class="btn primary">回复</button></form>';
  webSources.mountReview();
  const threadModel = modelContext(r, key);
  if (threadModel) chatModels.mount($("#threadModelPicker"), { ...threadModel, compact: true });
  const el = $("#threadReply");
  const currentDrafts = workspaceViews.forCurrent();
  const sendKey = JSON.stringify([sid, messageReader(), r.id, key]);
  el.oninput = () => drafts.set(draftKey, el.value);
  $("#threadForm").onsubmit = async (e) => {
    e.preventDefault();
    const raw = el.value, value = raw.trim();
    const sources = webSources.read(webDraft, currentDrafts);
    if ((!value && !sources.length) || el.disabled || sending.has(sendKey)) return;
    sending.add(sendKey);
    webSources.sending(webDraft);
    el.disabled = true;
    try {
      if (target && !quote) throw Error("引用的消息已不可用，请取消引用");
      await cmd("message.post", { channel: r.id, reply: target || key, text: sources.length ? raw : value,
        ...webMessageOptions(e.target, sources, r, key) });
      webSources.sent(webDraft, sources, currentDrafts);
      if (currentDrafts.get(targetKey) === target) currentDrafts.delete(targetKey);
      if (currentDrafts.get(draftKey) === raw) currentDrafts.delete(draftKey);
      render();
      $("#threadReply")?.focus();
    } catch (err) {
      toast(userError(err));
      el.disabled = false;
    } finally {
      sending.delete(sendKey);
    }
  };
}
function rulesSelection(assistant) {
  const skills = S().skills || [];
  if (!skills.length) return "";
  return (
    '<fieldset class="checks"><legend>启用工作技能</legend>' +
    skills
      .map((s) => {
        const v = s.versions.at(-1);
        return (
          '<label><input type="checkbox" name="selectedSkill" value="' +
          s.id +
          '" ' +
          (assistant?.skillIds?.includes(s.id) ? "checked" : "") +
          ">" +
          esc(v.name) +
          " · v" +
          v.version +
          "</label>"
        );
      })
      .join("") +
    "<small>模型任务使用派单时的规则版本。离线归档员使用固定模板。</small></fieldset>"
  );
}
function skillsView() {
  const s = S(),
    library = s.skills || [];
  return (
    head(
      "空间技能",
      "以 Markdown 保存可复用的工作规则",
      button("返回助手", "rules.agents") +
        button("MCP 工具目录", "tool.catalog") +
        (managesSkills()
          ? button("新建技能", "rules.edit", "", "btn primary")
          : ""),
    ) +
    '<div class="scrollarea listing">' +
    (library.length
      ? library
          .map((skill) => {
            const v = skill.versions.at(-1),
              enabled = s.assistants
                .filter((a) => a.skillIds?.includes(skill.id))
                .map((a) => a.name);
            return (
              '<article class="record">' +
              icon("book") +
              "<div>" +
              button(esc(v.name), "rules.detail", skill.id, "recordlink") +
              "<small>v" +
              v.version +
              " · " +
              date(v.at) +
              " · " +
              esc(enabled.join("、") || "未分配") +
              "</small></div>" +
              (managesSkills()
                ? button("分配助手", "rules.bind", skill.id)
                : "") +
              "</article>"
            );
          })
          .join("")
      : empty(
          "book",
          "还没有工作技能",
          "保存一份工作规则，分配给需要使用它的助手。",
        )) +
    "</div>"
  );
}
async function rulesAction(name, id) {
  const s = S(),
    dialog = $("#dialog");
  if (name === "rules.library" || name === "rules.agents") {
    skillShelf = name === "rules.library";
    changeTab("agents");
    return;
  }
  const [key, n] = id.split(":"),
    skill = s.skills?.find((k) => k.id === key),
    v =
      n && ["rules.detail", "rules.export"].includes(name)
        ? skill?.versions.find((v) => v.version === Number(n))
        : skill?.versions.at(-1);
  if (name === "rules.frozen") {
    const skill = task()?.skills.find((k) => k.id === id);
    if (!skill) return;
    modal(
      skill.name + " · v" + skill.version,
      '<pre class="docbody">' + esc(skill.body) + "</pre>",
    );
    return;
  }
  if (name === "rules.edit") {
    const existing = !!skill;
    modal(
      existing ? "修订工作技能" : "新建工作技能",
      field("技能名称", "name", v?.name || "") +
        field("Markdown 规则", "body", v?.body || "", true) +
        '<label>从 Markdown 文件载入<input type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" id="ruleFile"></label>',
      async (f) => {
        await cmd(existing ? "skill.update" : "skill.create", {
          id: key || undefined,
          expectedVersion: v?.version,
          name: f.get("name"),
          body: f.get("body"),
        });
        skillShelf = true;
        changeTab("agents");
      },
      existing ? "保存修订" : "创建技能",
    );
    const form = $("#modalForm");
    $("#ruleFile").onchange = async (e) => {
      try {
        const file = e.target.files[0];
        if (!file) return;
        if (file.size > 64000) throw new Error("Markdown 文件过大");
        const text = await file.text();
        if (text.length > 16000) throw new Error("规则正文最多 16000 字");
        form.elements.body.value = text;
        if (!form.elements.name.value)
          form.elements.name.value = file.name
            .replace(/\.(md|markdown|txt)$/i, "")
            .slice(0, 80);
      } catch (err) {
        toast(userError(err));
      }
    };
    return;
  }
  if (!skill || !v) throw new Error("技能或修订版本不存在");
  if (name === "rules.detail") {
    modal(
      v.name,
      '<div class="docmeta">v' +
        v.version +
        " · " +
        date(v.at) +
        " · " +
        esc(v.by) +
        '</div><pre class="docbody">' +
        esc(v.body) +
        "</pre><details><summary>修订记录（" +
        skill.versions.length +
        "）</summary>" +
        [...skill.versions]
          .reverse()
          .map((r) =>
            button(
              "v" + r.version + " · " + date(r.at) + " · " + esc(r.by),
              "rules.detail",
              key + ":" + r.version,
              "searchresult",
            ),
          )
          .join("") +
        "</details><footer>" +
        button("导出 Markdown", "rules.export", key + ":" + v.version) +
        (managesSkills() && v.version === skill.versions.at(-1).version
          ? button("编辑规则", "rules.edit", key)
          : "") +
        "</footer>",
    );
    return;
  }
  if (name === "rules.export") {
    const url = URL.createObjectURL(
      new Blob([v.body + "\n"], { type: "text/markdown;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download =
      v.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-") + "-v" + v.version + ".md";
    dialog.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return;
  }
  if (name === "rules.bind") {
    modal(
      "分配「" + v.name + "」",
      '<div class="checks">' +
        s.assistants
          .map((a) => {
            const enabled = a.skillIds?.includes(skill.id);
            return button(
              esc(a.name) + " · " + (enabled ? "停用" : "启用"),
              "rules.toggle",
              key + ":" + a.id,
            );
          })
          .join("") +
        "</div>",
    );
    return;
  }
  if (name === "rules.toggle") {
    const a = s.assistants.find((a) => a.id === n);
    if (!a) throw new Error("助手不存在");
    await cmd("skill.assign", {
      id: key,
      assistant: n,
      enabled: !a.skillIds?.includes(key),
    });
    return rulesAction("rules.bind", key);
  }
}
const findTask = (id) => S().tasks.find((t) => t.id === id);
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  e.preventDefault();
  try {
    if (b.dataset.act === "mail.message") return showMessageMenu(b, b.dataset.id);
    if (b.dataset.act === "tools.work" || b.dataset.act === "tools.back")
      return toolsUI.expand(b.dataset.act === "tools.work");
    if (b.dataset.act === "trace.open") return await showTrace(b);
    toolsUI.close();
    if (b.dataset.act === "doc" && b.dataset.fileIndex !== undefined) {
      const target = documentTarget(doc(b.dataset.id), Number(b.dataset.fileIndex));
      if (!target || String(target.revision) !== b.dataset.fileRevision) return toast("稿次已变化，请重新查看原消息");
      return openDoc(target.docId, { fileIndex: target.fileIndex, trigger: b });
    }
    await act(b.dataset.act, b.dataset.id || "", b);
  } catch (err) {
    toast(userError(err));
  }
});
document.addEventListener("input", (e) => {
  if (["draft", "threadReply"].includes(e.target.id)) suggestMentions(e.target);
  desk.input(e.target);
  pages[tab]?.input?.(e.target);
  if (e.target.id === "draft") drafts.set(room().id, e.target.value);
  if (e.target.id === "note" && task()) {
    drafts.set(study.draftKey(task().id), e.target.value);
  }
});
async function importMessageFiles(files, space, key) {
  const channel = key?.split(":")[1], pendingFiles = [];
  const input = Array.from(files),
    errors = [];
  let count = 0;
  for (const f of input) {
    try {
      if (f.size > 24 * 1024 * 1024) throw new Error("文件过大，请选择不超过 24 MiB（约 25 MB）的文件。");
      let id;
      if (/\.(md|txt|csv|json|log)$/i.test(f.name) && f.size <= 200000) {
        id = await cmd("doc.save", {
          space,
          channel,
          title: f.name,
          body: await f.text(),
        });
      } else {
        const res = await fetch(
          "/api/upload?" +
            new URLSearchParams({
              space,
              name: f.name,
              ...(channel ? { channel } : {}),
            }),
          {
            method: "POST",
            headers: { "content-type": "application/octet-stream" },
            body: f,
          },
        );
        const result = await res.json();
        if (!res.ok) throw new Error(userError(result.error));
        id = result.id;
      }
      if (key) pendingFiles.push(id);
      count++;
    } catch (error) {
      errors.push(f.name + " · " + userError(error));
    }
  }
  try {
    if (count) await load();
    if (pendingFiles.length) {
      if (key !== attachmentKey() || pendingFiles.some(id => !doc(id) || doc(id).deletedAt)) {
        return toast("资料已导入。对话或访问权限已变化，请在原对话重新选择引用。");
      }
      rememberDocs(key, [...new Set([...selectedDocs(key), ...pendingFiles])]);
      render();
    }
  } catch (error) {
    errors.push(userError(error));
  }
  toast(
    [
      count ? (key ? "已添加到消息草稿 " : "已导入 ") + count + " 个文件" : "",
      ...errors,
    ]
      .filter(Boolean)
      .join("；"),
  );
  return { count, errors };
}
document.addEventListener("dragover", (e) => {
  if (e.target.closest("#composer") && e.dataTransfer.types.includes("Files")) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }
});
document.addEventListener("drop", (e) => {
  if (!e.target.closest("#composer") || !e.dataTransfer.files.length) return;
  e.preventDefault();
  if (state.actorRole !== "viewer")
    void importMessageFiles(e.dataTransfer.files, sid, attachmentKey());
});
document.addEventListener("paste", (e) => {
  if (!e.target.closest("#composer") || state.actorRole === "viewer") return;
  const files = Array.from(e.clipboardData?.files || []).filter((f) =>
    f.type.startsWith("image/"),
  );
  if (files.length) {
    e.preventDefault();
    void importMessageFiles(files, sid, attachmentKey());
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id !== "turnMode" || !task()) return;
  const t = task();
  if (e.target.value === "steer" && steeringAvailable(t)) turnModes.set(t.id, t.steerEpoch);
  else turnModes.delete(t.id);
  const hint = e.target.parentElement.querySelector("small");
  if (hint)
    hint.textContent =
      e.target.value === "steer"
        ? (task().engine === "codex" ? "运行中可将补充送入当前轮次" : "优先处理补充要求，保留当前轮次")
        : "本轮结束后按顺序执行";
});
const answering = new Set();
function rememberAnswer(event) {
  const key = event.target.form?.dataset.answer;
  if (key) drafts.set("answer:" + key, event.target.value);
}
document.addEventListener("input", rememberAnswer);
document.addEventListener("change", rememberAnswer);
document.addEventListener("submit", async event => {
  const form = event.target;
  const key = form.dataset.answer;
  if (!key) return;
  event.preventDefault();
  const text = form.elements[0].value.trim();
  if (!text || answering.has(key)) return;
  const currentDrafts = workspaceViews.forCurrent();
  answering.add(key);
  form.querySelector("button").disabled = true;
  try {
    await cmd("task.answer", { id:form.dataset.task, question:key, text, inChat:true });
    currentDrafts.delete("answer:" + key);
  } catch (error) {
    toast(userError(error));
    form.querySelector("button").disabled = false;
  } finally {
    answering.delete(key);
  }
});
const sending = new Set();
document.addEventListener("submit", async (e) => {
  if (!["composer", "noteform"].includes(e.target.id)) return;
  e.preventDefault();
  const currentDrafts = workspaceViews.forCurrent();
  const r = room(),
    t = task(),
    key = attachmentKey(),
    inputDocs = selectedDocs(key),
    sendKey = t ? sid + ":session:" + t.id : key,
    raw = (t ? $("#note") : $("#draft"))?.value,
    text = raw?.trim(),
    webDraft = !t && webRoomDraft(r),
    sources = webSources.read(webDraft, currentDrafts);
  if (sending.has(sendKey)) return;
  if (!text && (t || (!inputDocs.length && !sources.length))) return;
  if (licenseUI.blocked() && t) return;
  sending.add(sendKey);
  webSources.sending(webDraft);
  try {
    if (t) {
      const selection = t.diagnostic || t.teamOrigin ? {} : chatModels.payload(modelContext(
        S().channels.find(channel => channel.id === t.channel), "", t));
      const expectedEpoch = turnModes.get(t.id);
      if (expectedEpoch !== undefined) {
        if (!steeringAvailable(t) || expectedEpoch !== t.epoch)
          throw Error("本轮已不能引导。补充内容已保留，可选择排在下一轮。");
        if (selection.modelSelection)
          throw Error("切换模型只能用于后续轮次。请改为排在下一轮。");
        await cmd("session.steer", { id: t.id, text, expectedEpoch });
      } else {
        await cmd("session.enqueue", { id: t.id, text, ...selection });
      }
      if (currentDrafts.get(study.draftKey(t.id)) === raw) currentDrafts.delete(study.draftKey(t.id));
    } else {
      assertReferences(key, inputDocs);
      await cmd("message.post", {
        expectedDocuments: attachmentVersions.get(key),
        channel: r.id,
        text: sources.length ? raw : text || (r.assistantId ? "整理所附资料" : "分享资料"),
        docs: inputDocs,
        reply: webDraft.reply,
        ...webMessageOptions(e.target, sources, r, webDraft.reply),
      });
      webSources.sent(webDraft, sources, currentDrafts);
      if (currentDrafts.get(r.id) === raw) currentDrafts.delete(r.id);
      removeSentRefs(currentDrafts, key, inputDocs);
      if (attachmentKey() === key && !task() && replyId === webDraft.reply) replyId = "";
    }
    render();
    const timeline = !t && attachmentKey() === key && $("#main .timeline");
    if (timeline) timeline.scrollTop = timeline.scrollHeight;
  } catch (err) {
    toast(userError(err));
  } finally {
    sending.delete(sendKey);
  }
});
document.addEventListener("keydown", (e) => {
  if (!state) return;
  if (e.key === "Escape" && webSources.reviewing()) {
    e.preventDefault();
    webSources.cancel(true);
    return;
  }
  if (task() && !$("#dialog").open && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey &&
      ["f", "t"].includes(e.key.toLowerCase())) {
    e.preventDefault();
    act(e.key.toLowerCase() === "f" ? "study.find" : "study.save", "").catch((err) => toast(userError(err)));
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && tab === "chat" && !$("#dialog").open) {
    e.preventDefault();
    act("mail.search", "").catch((err) => toast(userError(err)));
    return;
  }
  if (["draft", "threadReply"].includes(e.target.id) && !e.isComposing) {
    const choices = document.getElementById(e.target.id + "Mentions");
    if (choices && !choices.hidden && ["ArrowDown", "Escape"].includes(e.key)) {
      e.preventDefault();
      if (e.key === "ArrowDown") choices.querySelector("button")?.focus();
      else choices.hidden = true;
      return;
    }
  }
  if (e.key === "Escape" && !$("#dialog").open) {
    if (reading) {
      e.preventDefault();
      closeReader();
      return;
    }
    if (document.body.classList.contains("menuopen")) {
      document.body.classList.remove("menuopen");
      reflectChatSidebar();
      $("#main [data-act=sidebar]")?.focus();
    } else if (document.body.classList.contains("inspectopen")) {
      document.body.classList.remove("inspectopen");
      $("#main [data-act=inspector]")?.focus();
    }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && state) {
    e.preventDefault();
    search();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
    e.preventDefault();
    toggleSidebar();
  }
  if (
    e.key === "Enter" &&
    !e.shiftKey &&
    !e.isComposing &&
    ["draft", "note"].includes(e.target.id)
  ) {
    e.preventDefault();
    e.target.form.requestSubmit();
  }
});
const fontSizes = [["87.5%", "更小 · 87.5%"], ["93.75%", "小 · 93.75%"], ["100%", "默认 · 100%"], ["112.5%", "较大 · 112.5%"], ["125%", "大 · 125%"]];
function selectedFontSize() {
  return fontSizes.some(([size]) => size === localStorage.fontSize) ? localStorage.fontSize : "100%";
}
function applyFontSize() {
  document.documentElement.style.fontSize = selectedFontSize();
}
applyFontSize();
document.documentElement.dataset.theme = localStorage.theme || "auto";
const mesh = spaceNetworkUI({ state: () => state, space: S, room, goRoom, modal, settingsModal, button, esc, select, field, cmd, reload: load });
const bridges = bridgesUI({
  settingsModal,
  state: () => state,
  space: S,
  room,
  modal,
  button,
  esc,
  select,
  field,
  cmd,
  toast,
});
const toolbox = toolboxUI({
  space: S,
  state: () => state,
  button,
  esc,
  field,
  modal: settingsModal,
  cmd,
  toast,
});
function settingsModal(...args) {
  return operations.section(...args);
}
const operations = operationsUI({
  run: act,
  state: () => state,
  space: S,
  esc,
  btn: button,
  modal,
  cmd,
  load,
  toast,
  field,
  select,
  head,
  empty,
  date,
  goTask,
  goRoutineOrigin(channel, origin) {
    messageView().thread = null;
    goRoom(channel);
    if (!room()?.assistantId) return act("thread", origin);
    jump(origin);
  },
});
const planning = planningUI({
  state: () => state,
  space: S,
  room,
  esc,
  btn: button,
  modal,
  cmd,
  select,
  head,
  goRoom,
  openThread: (id) => act("thread", id),
  goTask,
  jump,
  render,
  toast,
});
const polls = pollsUI({
  state: () => state,
  room,
  esc,
  btn: button,
  modal,
  select,
  cmd,
  load,
  toast,
});
const discovery = createDiscovery({
  state: () => state, space: S, esc, date, modal, load, goTask, toast,
});
const desk = createShell({
  sizeChoices: () => '<p>界面字号</p><div class="size-choices">' +
    fontSizes.map(([size, name]) => button(name, "font.choose", size,
      size === selectedFontSize() ? "btn primary" : "btn")).join("") + '</div>',
  settingsModal,
  S,
  state: () => state,
  icon,
  ib,
  esc,
  button,
  modal,
  render,
  go: changeTab,
  room,
  task,
  messageView,
  workspaceView: () => workspaceViews.forCurrent(),
  readerPrefs,
  unreadCount,
  roomThreads,
  statusName,
  run: act,
});
const pageCtx = {
  S,
  state: () => state,
  viewStore: () => workspaceViews.forCurrent(),
  readerContext,
  readerTrigger,
  ui: {},
  esc,
  icon,
  button,
  cmd,
  modal,
  render,
  head,
  library,
  finalDeliveryButton: publisher.finalDeliveryButton,
  openDoc,
  go: (view, id) =>
    view === "room"
      ? goRoom(id)
      : view === "task"
        ? goTask(id)
        : changeTab(view),
  toast,
  planning,
  operations,
  toolbox,
  ib,
  sideHead: desk.sideHead,
  field,
  select,
  act,
  goRoom,
  goTask,
  face: desk.face,
};
const filePages = createFilesPages(pageCtx),
  marketPages = createMarketPages({ ...pageCtx, modelInfo: ref => modelDisplay(modelCatalog(), ref) }),
  planPages = createPlanPages(pageCtx);
const fdePages = loopPages({ ...pageCtx, date, task, openDeliveryPage: desk.openDeliveryPage });
const study = sessionStudy({ S, state: () => state, task, doc, esc, modal, button, select, goTask, render, status, cmd,
  hide: () => $("#dialog").close(), toast });
function sessionExportTools(t) {
  return button("复制会话 Markdown", "session-markdown", t.id) + button("导出会话记录", "session-export", t.id);
}
function sessionReadingTools() {
  return button("查找当前会话", "study.find") + button("并排会话", "study.pair") +
    button("保存会话分组", "study.save") + button(study.foldExecution(task()) ?
      "此助手运行时展开执行记录" : "此助手运行时收起执行记录", "study.toggleExecution");
}
const enterprisePages = graphPages(pageCtx);
window.dailyDesktopKeys?.onCapture(async (bytes) => {
  if (!state || state.actorRole === "viewer") return;
  const spaceId = sid, actor = messageReader();
  try {
    await cropCapture({ bytes, modal, select, channels: S().channels, preferred: task()?.channel || room().id,
      async attach(file, channel) {
        if (sid !== spaceId || messageReader() !== actor || !S().channels.some((row) => row.id === channel))
          throw Error("空间或账号已切换，请重新截图");
        const result = await importMessageFiles([file], spaceId, spaceId + ":" + channel);
        if (!result.count) throw Error(result.errors.join("；") || "截图未能加入草稿，请重试");
        if (sid === spaceId && messageReader() === actor) goRoom(channel);
      } });
  } catch (error) { toast(userError(error)); }
});
window.dailyIslandSettings?.onRoute(async (route) => {
  try {
    if (route.action) return await pendingAction("pending.open", route.action, true);
    await load();
    const target = state.spaces.find((space) => space.id === route.space);
    if (!target) throw Error("灵动岛对应空间已不可用");
    if ($("#dialog").open) $("#dialog").close();
    if (sid !== route.space) {
      sid = route.space;
      roomId = "";
      localStorage.space = sid;
    }
    if (route.view === "session") {
      const task = target.tasks.find((task) => task.id === route.id);
      if (!task) throw Error("会话已不可用");
      goTask(task.id);
      if (route.item && task.question?.id === route.item) await act("answer", task.id);
      return;
    }
    if (route.view === "loop") await fdePages.act("fde.open", route.id);
    else {
      changeTab("graph");
      await enterprisePages.act("graph.view", "proposals");
    }
    const anchor = route.view === "loop" ? "fde-card-" + route.item : "graph-proposal-" + route.id;
    requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ block: "center" }));
  } catch (error) {
    toast(userError(error));
  }
});
const pages = {
  loops: fdePages,
  graph: enterprisePages,
  docs: filePages,
  workspace: filePages,
  members: marketPages,
  plugins: marketPages,
  items: planPages,
  automation: planPages,
};
function setSideWidth(value) {
  const width = Math.max(200, Math.min(490, Math.round(value)));
  document.documentElement.style.setProperty("--desk-side", width + "px");
  document.querySelector(".desk-resizer")?.setAttribute("aria-valuenow", width);
  return width;
}
if (Number(localStorage.deskSide) > 0)
  setSideWidth(Number(localStorage.deskSide));
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest(".desk-resizer") || e.button !== 0) return;
  e.preventDefault();
  const offset = $("#side").getBoundingClientRect().left;
  const move = (event) => setSideWidth(event.clientX - offset);
  const end = () => {
    localStorage.deskSide = $("#side").offsetWidth;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
});
document.addEventListener("keydown", (e) => {
  if (
    e.target.matches(".desk-resizer") &&
    ["ArrowLeft", "ArrowRight"].includes(e.key)
  ) {
    e.preventDefault();
    localStorage.deskSide = setSideWidth(
      $("#side").offsetWidth + (e.key === "ArrowRight" ? 10 : -10),
    );
  }
});
window.addEventListener("popstate", () => {
  if (state && initialPlace() !== tab) {
    tid = "";
    skillShelf = false;
    tab = initialPlace();
    document.body.classList.remove("menuopen", "inspectopen");
    render();
  }
});
const licenseUI = createLicenseUI({
  local: () => state?.localClient,
  esc,
  button,
  modal: settingsModal,
  render,
  toast,
});
const refreshLicense = () => licenseUI.refresh().catch(() => {});
window.addEventListener("focus", refreshLicense);
setInterval(() => {
  if (!document.hidden) refreshLicense();
}, 15_000);
refreshLicense();

function paintAnswers() {
  paintLiveReplies(answers || [], markdownPreview);
  announceChatPhases(state && tab === "chat" && messageView().page === "room" &&
    JSON.stringify([sid, roomId, messageReader(), state.actorRole]));
}
async function receiveAnswer() {
  if (!state?.localClient) return;
  const space = sid, seq = ++answerSequence;
  try {
    const res = await fetch("/api/live-answers?space=" + encodeURIComponent(space), {cache:"no-store"});
    if (!res.ok) return;
    const data = await res.json();
    if (space === sid && seq === answerSequence) {
      answers = data;
      paintAnswers();
    }
  } catch { /* reconnect and final state restore the reply */ }
}
const stream = new EventSource("/api/events");
stream.addEventListener("answer", receiveAnswer);
stream.addEventListener("open", receiveAnswer);
const usage = usageUI({
  state: () => state,
  space: S,
  esc,
  btn: button,
  modal: settingsModal,
  select,
  cmd,
  goTask,
});
stream.onmessage = (e) => {
  const wasOnline = online;
  online = true;
  disconnected = false;
  if (!state || $("#shell").hidden || Number(e.data) > state.revision)
    load({ allowDelivery: wasOnline }).catch(workspaceReadFailed);
  else render();
};
stream.onerror = () => {
  webSources.cancel();
  online = false;
  disconnected = true;
  if (state && !state.localClient) {
    publishTraceSpace(null);
    announceChatPhases(null);
    spaceSwitcher.close();
    chatModels.close();
    $("#dialog").close();
    $("#dialogContent").replaceChildren();
    closeReader(false);
    $("#shell").hidden = true;
    $("#spaceReconnect").hidden = false;
    load().catch(() => {});
    return;
  }
  if (state) render();
  else workspaceReadFailed();
};
function workspaceReadFailed(error) {
  if (state) {
    if (error) toast(userError(error));
    return;
  }
  $("#main").innerHTML = '<section class="loading"><p role="status">暂时无法读取工作空间。请确认 Daily 服务已启动，再重新连接。</p>' +
    button("重新连接", "retry-load") + "</section>";
}
async function connectWorkspace() {
  if (!state) $("#main").innerHTML = '<p class="loading" role="status" data-opening>正在连接 Daily 服务…</p>';
  const opening = $("#main [data-opening]");
  const slow = setTimeout(() => {
    if (!state && opening?.isConnected) opening.textContent = "正在读取工作空间，连接较慢。请稍候，超时后可以重连。";
  }, 600);
  try {
    await load();
    restoreReader();
    if (state.localClient) {
      discovery.preload();
      void receiveAnswer();
    }
  } catch (error) {
    workspaceReadFailed(error);
  } finally {
    clearTimeout(slow);
  }
}
setInterval(() => refreshTraceWaits(document), 1000);
void connectWorkspace();
