import { turnActivity, measuredRun, publicEventText } from "./agent-turn.js";
import { portrait } from "./bot-portrait.js";

// Use the host's public lifecycle events, never raw CLI output or user notes.
const started = /^宿主已开始执行 · /;
const delivered = /^已交付第 (\d+) 稿，等待验收$/;
function lifecycle(task, entry) {
  const event = task.events[entry.index];
  if (event.kind === "error") return publicEventText(event);
  if (event.kind === "engine") {
    const text = publicEventText(event);
    return /(?:完成本轮|开始本轮|已建立会话|已生成回复|开始生成回复|ACP 已连接)/.test(text) ? "" : text;
  }
  if (event.kind === "question") return "向你提问，等待答复";
  if (event.kind === "user") return "收到补充";
  if (entry.text.startsWith("已调用 MCP · ")) return "调用已授权的 MCP 工具";
  if (started.test(entry.text)) return "开始处理";
  const end = delivered.exec(entry.text);
  if (end) return "交回第 " + end[1] + " 稿";
  if (/^已暂停|^上次宿主/.test(entry.text)) return "暂停处理";
  if (/^已派给/.test(entry.text)) return "收到请求";
  return "";
}
const seconds = value => new Date(value).toLocaleTimeString("zh-CN", { hour12:false });

export function chatActivity({ esc, assistant, doc, button, writable, drafts, reader }) {
  function trace(t, place, delivery) {
    const activity = turnActivity(t, t.versions.map(doc));
    const turn = delivery && activity.turns.get(delivery.id);
    if (delivery && !turn) return "";
    const events = t.events || [];
    const endIndex = turn?.at(-1)?.index ?? events.length;
    const prior = events.findLastIndex((event, index) => index < endIndex &&
      event.kind === "event" && delivered.test(event.body));
    const history = activity.history.filter(e => e.index > prior && e.index < endIndex);
    const entries = [...history, ...(turn || [])].sort((a,b) => a.index - b.index);
    const steps = entries.flatMap(e => {
      const text = lifecycle(t,e);
      return text && e.at ? [{ at:e.at, text }] : [];
    });
    if (delivery?.firstTextAt && steps.length) {
      const index = steps.findIndex(step => step.at > delivery.firstTextAt);
      steps.splice(index < 0 ? steps.length - 1 : index,0,{at:delivery.firstTextAt,text:"开始输出正文"});
    }
    if (delivery?.citations?.length && steps.length) {
      steps.splice(-1,0,{at:steps.at(-1).at,text:"回复中引用 " + delivery.citations.length + " 处原文"});
    }
    if (!steps.length) return "";
    const usage = delivery && t.usage?.find(row => row.epoch === delivery.runEpoch);
    const duration = usage ? Date.parse(usage.finished) - Date.parse(usage.started)
      : Date.parse(turn?.at(-1)?.at) - Date.parse(turn?.[0]?.at);
    const elapsed = delivery && duration >= 0
      ? duration < 1000 ? "不到 1 秒" : Math.round(duration / 1000) + " 秒" : "";
    const measure = delivery && measuredRun(t, delivery);
    const key = place + "-" + (delivery?.id || t.id);
    const active = !delivery && t.status === "running";
    const summary = active ? (steps.at(-1).text === "开始处理" ? "等待助手返回正文" : steps.at(-1).text) : delivery ? (elapsed ? "用时 " + elapsed : "已完成") : steps.at(-1).text;
    const label = "trace-" + esc(key);
    return '<div class="chat-trace turn-activity" data-log-view="' + esc(key) + '">' +
      '<button type="button" class="trace-button" id="' + label + '" data-act="trace.toggle" data-id="' + label +
      '" aria-expanded="false" aria-controls="' + label + '-log">' +
      '<span class="trace-state' + (active ? " working" : "") + '"></span>' + '<span class="trace-label">' + esc(summary) + '</span>' +
      '</button>' +
      '<div id="' + label + '-log" class="trace-log"><ol>' + steps.map(e =>
        '<li><time>' + seconds(e.at) + '</time>' + esc(e.text) + '</li>').join("") +
      '</ol>' + (measure ? '<small>' + esc(measure) + '</small>' : '') +
      button("查看会话", "task", t.id, "textbtn") + '</div></div>';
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
    if (t.status === "waiting") return question(t, place);
    if (t.status === "running") return '<div class="live-reply">' + trace(t, place) + stream(t) +
      (writable() && !t.teamOrigin ? button("停止", "pause", t.id, "textbtn") : "") + "</div>";
    return '<div class="live-reply"><span role="status">' +
      esc(t.status === "queued" ? "已排队" : t.status === "paused" ? "已停止" : "未完成") + '</span>' +
      (writable() && !t.teamOrigin && (t.status === "queued" ? button("取消排队", "pause", t.id, "textbtn") :
        ["failed", "paused"].includes(t.status) ? button("继续执行", "resume", t.id, "textbtn") : "") || "") +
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
  return { current, trace, stream, reply, question };
}
