import { taskTraceSummary, traceKey } from "./chat-trace.js";
import { portrait } from "./bot-portrait.js";

export function chatActivity({ esc, assistant, button, writable, drafts, reader }) {
  function trace(t, place, delivery, options = {}) {
    const epoch = delivery ? delivery.runEpoch : options.epoch ?? t.epoch;
    const knownAttempt = !delivery || Number.isSafeInteger(epoch);
    const completed = Boolean(delivery || options.completed);
    const summary = knownAttempt ? taskTraceSummary(t, { epoch, completed }) : { show: false };
    if (!summary.show && !delivery && !options.force) return "";
    const control = button("查看过程", "trace.open", traceKey({ taskId: t.id, epoch }), "textbtn trace-open");
    const announce = !completed && ["queued", "running", "waiting", "failed", "paused"].includes(t.status);
    const status = !options.quiet && summary.label ? '<span class="trace-label"' +
      (summary.streamLabel ? ' data-trace-stream-label' : '') +
      (announce ? phaseAttributes(t) : '') + '>' + esc(summary.label) + '</span>' : "";
    const age = summary.lastAt ? '<small data-trace-wait="' + esc(summary.lastAt) + '" hidden></small>' : "";
    return '<div class="chat-trace' + (options.quiet ? ' chat-trace-quiet' : '') + '"><div class="trace-line">' +
      status + age + control + '</div></div>';
  }
  function phaseAttributes(t) {
    return ' data-chat-phase="' + esc(t.id + ":" + t.epoch) + '" data-chat-speaker="' +
      esc(assistant(t.assistant)?.name || "助手") + '"';
  }
  function completePhase(t, epoch = t.epoch) {
    if (!Number.isSafeInteger(epoch)) return "";
    return '<span hidden data-chat-terminal' + phaseAttributes({ ...t, epoch }) + '>回复完成</span>';
  }
  function question(t, place) {
    const q = t.question;
    if (t.status !== "waiting" || !q) return "";
    const handoff = q.kind === "handoff";
    const mayAnswer = writable() && (!q.assignee || q.assignee === reader());
    const id = esc(place + "-" + q.id);
    const options = q.options || [];
    const saved = drafts.get("answer:" + q.id) || "";
    const control = options.length
      ? '<select required id="' + id + '" aria-label="选择答复"><option value="">请选择</option>' +
        options.map(x => '<option' + (saved === x ? ' selected' : '') + '>' + esc(x) + '</option>').join("") + '</select>'
      : '<textarea required rows="1" maxlength="4000" id="' + id + '" aria-label="答复助手" placeholder="在这里补充，继续这次对话">' + esc(saved) + '</textarea>';
    return '<div class="chat-question"><p>' + esc(q.text) + '</p>' +
      (handoff && mayAnswer ? button("查看本人操作","answer",t.id) : !mayAnswer ? "<small>等发起人答复</small>" :
        '<form data-answer="' + esc(q.id) + '" data-task="' + esc(t.id) + '">' + control +
        '<button type="submit" class="btn primary">答复并继续</button></form>') + '</div>';
  }
  function stream(t) {
    if (t.status !== "running") return "";
    return '<div class="answer-stream" aria-live="off" data-answer-stream="' + esc(t.id) + '" data-epoch="' + t.epoch + '"></div>';
  }
  function reply(t, place) {
    if (t.status === "waiting") return question(t, place) + trace(t, place, null, { force: true });
    if (t.status === "running") return '<div class="live-reply">' + trace(t, place) + stream(t) +
      (writable() && !t.teamOrigin ? button("停止", "pause", t.id, "textbtn") : "") + "</div>";
    return '<div class="live-reply">' + (t.status === "queued" ? '<span' + phaseAttributes(t) + '>已排队</span>' :
      trace(t, place, null, { force: true })) +
      (writable() && !t.teamOrigin && (t.status === "queued" ? button("取消排队", "pause", t.id, "textbtn") :
        !t.scheduleGrant && ["failed", "paused"].includes(t.status) ? button("继续执行", "resume", t.id, "textbtn") : "") || "") +
      "</div>";
  }
  function current(t, place) {
    const a = assistant(t.assistant);
    const done = t.versions.length && ["review","accepted","archived"].includes(t.status);
    if (done && !t.channelRole) return "";
    const role = t.channelRole === "lead" ? "主责 · " : t.channelRole === "reviewer" ? "复核 · " : "";
    const status = { waiting:"需要你答复", queued:"排队中", running:"处理中", paused:"已暂停",
      failed:"未完成", ready:"待开始", review:"已交稿", accepted:"已采纳", archived:"已归档" }[t.status];
    return '<section class="taskcard chat-run" data-id="' + esc(t.id) + '" data-motion="' + esc(t.status) +
      '" data-version="' + t.versions.length + '">' +
      '<div class="run-line">' + (a ? portrait(a) : "") + '<b>' + esc(role + (a?.name || "助手")) +
      '</b>' + (t.status === 'running' ? '' : '<span>' + esc(status || "查看进度") + '</span>') + button("查看会话", "task", t.id, "textbtn") +
      '</div>' + (done ? "" : trace(t,place)) +
      stream(t) +
      question(t,place) + '</section>';
  }
  return { current, trace, stream, reply, question, completePhase };
}

// Keep the live region outside the chat tree so renderer pushes never reannounce it.
export function announceChatPhases(scope) {
  if (!scope) {
    announceChatPhases.scope = null;
    announceChatPhases.previous = null;
    const region = announceChatPhases.region;
    if (region?.textContent) region.replaceChildren();
    return;
  }
  if (!announceChatPhases.region) {
    const region = document.createElement("div");
    region.className = "chat-phase-announcer";
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-atomic", "true");
    document.body.append(region);
    announceChatPhases.region = region;
  }
  const region = announceChatPhases.region;
  const phases = new Map([...document.querySelectorAll("#main [data-chat-phase], .threadpane [data-chat-phase]")]
    .filter(node => node.hasAttribute("data-chat-terminal") || node.getClientRects().length)
    .map(node => [node.dataset.chatPhase, [node.textContent, node.dataset.chatSpeaker]]));
  const previous = announceChatPhases.scope === scope && announceChatPhases.previous;
  announceChatPhases.scope = scope;
  announceChatPhases.previous = previous ? new Map([...previous, ...phases]) : phases;
  if (!previous) {
    if (region.textContent) region.textContent = "";
    return;
  }
  const changed = [...phases].flatMap(([id, [phase, name]]) => {
    if (previous.get(id)?.[0] === phase || (!previous.has(id) && phase === "回复完成")) return [];
    return [name + "，" + phase];
  });
  if (changed.length) region.replaceChildren(document.createTextNode(changed.join("。")));
}
