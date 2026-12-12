import { publicEventText } from "./public/agent-turn.js";

// Match installed display names literally. Punctuation or whitespace separates
// mentions from prose; an email address or a longer name isn't a recipient.
const beforeMention = /[\s,，、;；:：!?！？。(@（]/u;
const afterMention = /[\s,，、;；:：!?！？。)）@]/u;

function mentions(text, assistants) {
  const byName = new Map();
  for (const assistant of assistants) {
    const matches = byName.get(assistant.name) || [];
    matches.push(assistant);
    byName.set(assistant.name, matches);
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length);
  const spans = [];
  for (let i = text.indexOf("@"); i !== -1; i = text.indexOf("@", i + 1)) {
    if (i && !beforeMention.test(text[i - 1])) continue;
    const name = names.find((n) => {
      const end = i + 1 + n.length;
      return text.startsWith(n, i + 1) && (end === text.length || afterMention.test(text[end]));
    });
    if (!name) continue;
    const matches = byName.get(name);
    if (matches.length !== 1) throw Error("有多个同名助手，请从派任务入口选择具体助手");
    spans.push({ start: i, end: i + name.length + 1, assistant: matches[0] });
    i += name.length;
  }
  return spans;
}

function threadTasks(space, room, reply, actor) {
  if (!reply) return [];
  const messages = new Map(room.messages.map((m) => [m.id, m]));
  const seen = new Set();
  for (let m = reply; m && !seen.has(m.id); m = messages.get(m.reply)) {
    seen.add(m.id);
    if (m.privateOwner && m.privateOwner !== actor) break;
    const tasks = space.tasks.filter((t) =>
      t.channel === room.id && (!t.privateOwner || t.privateOwner === actor) &&
      (t.origin === m.id || t.id === m.relatedTask || t.id === m.task));
    if (tasks.length) return tasks;
  }
  return [];
}

function lookupRequest(prompt) {
  const request = /^(?:请|麻烦)?(?:你)?(?:帮我)?(?:找一下|找一找|找回|查找|找|\/找\s+)(.+)$/u.exec(prompt)
    || /^(.+?)(?:在哪儿|在哪里|在哪)[？?。]*$/u.exec(prompt);
  if (!request) return null;
  if (!/(\/找\s|找回|之前|今天|昨天|本周|这周|上周|那份|这份|在哪|资料库|聊天记录)/u.test(prompt)) return null;
  const period = /今天|昨天|本周|这周|上周/u.exec(request[1])?.[0];
  const keyword = request[1].replace(/今天|昨天|本周|这周|上周/u, "").replace(/^(?:的|那份|这份|之前的|之前|关于|一下)+/u, "")
    .replace(/(?:在哪里|在哪儿|在哪)[？?。]*$/u, "").replace(/[？?。！!]+$/u, "").trim();
  if (!keyword || keyword.length > 80 || /[，,；;\n]/u.test(keyword)) return null;
  return { keyword, period };
}

function isProgressQuestion(text) {
  return /^(?:请问[，,\s]*)?(?:现在|目前)?(?:\/进度|进度(?:怎么样|如何|到哪了)?|进展(?:怎么样|如何|到哪了)|(?:做|处理|进行)到哪(?:一步|里|儿)?了?|做得怎么样了?|做完了吗|完成了吗)[？?。\s]*$/u.test(text.trim());
}

export function progressBody(task) {
  if (!task) return "还不能确定你问的是哪件事。回复派活的原消息，就能查看它的进度。";
  const label = {
    ready: "已建好，等待开始", queued: "已排队，等待执行", running: "正在执行",
    waiting: task.question?.kind === "handoff" ? "等待本人接手操作" : "等待你的答复",
    paused: "已暂停", review: "已提交，等你验收", accepted: "已验收",
    archived: "已归档", failed: "本次执行失败",
  }[task.status] || "请打开工作会话查看当前状态";
  const version = task.versions?.length || 0;
  const parts = [label + "。"];
  if (task.status === "running" && Number.isInteger(task.epoch)) {
    const events = task.events || [];
    const start = events.findLastIndex((e) => e.kind === "event" && e.runEpoch === task.epoch &&
      e.body === "宿主已开始执行 · " + task.engine);
    if (start >= 0) {
      const step = events.slice(start + 1).findLast((e) => e.kind === "engine" && publicEventText(e));
      if (step) parts.push("本轮最近记录：" + publicEventText(step) + "。");
    }
  }
  if (version) parts.push("最新交付是第 " + version + " 稿。");
  return parts.join("");
}

export function lookupSources(space, room, actor, query, now = new Date()) {
  // Results are materialized into a room: every recipient must have access.
  const visible = (row) => !row.privateOwner || (row.privateOwner === actor && room.privateOwner === actor);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start);
  const days = (start.getDay() + 6) % 7;
  if (query.period === "昨天") start.setDate(start.getDate() - 1);
  else if (query.period === "上周") {
    end.setDate(end.getDate() - days);
    start.setDate(end.getDate() - 7);
  } else {
    if (query.period !== "今天") start.setDate(start.getDate() - days);
    end.setDate(end.getDate() + 1);
  }
  const matches = (body, stamp) => {
    const at = Date.parse(stamp);
    return (!query.period || (at >= start && at < end)) &&
      body.toLocaleLowerCase().includes(query.keyword.toLocaleLowerCase());
  };
  const hits = [];
  for (const channel of space.channels.filter(visible)) {
    for (const m of channel.messages) {
      if (!visible(m) || m.withdrawn || m.lookup || m.lookupRequest || !matches(m.body || "", m.at)) continue;
      hits.push({ channel: channel.id, id: m.id, at: m.at, label: channel.name + " · " + m.body.slice(0, 60) });
    }
  }
  for (const d of space.docs) {
    if (!visible(d) || !matches(d.title + " " + (d.body || ""), d.created)) continue;
    hits.push({ doc: d.id, at: d.created, label: d.title });
  }
  return hits.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 8);
}

export function chatPlan(space, room, reply, text, hasDocs, actor) {
  if (!hasDocs && /^(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\s])+$/u.test(text))
    return { actions: [], clarify: false };
  const linked = threadTasks(space, room, reply, actor);
  const candidates = room.assistantId
    ? space.assistants.filter((a) => a.id === room.assistantId)
    : space.assistants;
  const spans = mentions(text, candidates);
  const named = [...new Set(spans.map((span) => span.assistant))];
  if (room.team && named.some(a => !room.team.assistants.includes(a.id)))
    throw Error("只能点名群内助手，请群主先邀请对方");
  if (room.team && named.length > 1)
    throw Error("请先发送不带点名的需求，再点「分工协作」确认分工");
  let unaddressed = text;
  for (const span of [...spans].reverse()) unaddressed = unaddressed.slice(0, span.start) + unaddressed.slice(span.end);
  const question = unaddressed.replace(/^[\s,，、:：]+/u, "").trim();
  const addressed = Boolean(reply || room.assistantId || named.length);
  if (!hasDocs && question === "/进度" && !addressed) return { actions: [], clarify: false, missingProgress: true };
  if (!hasDocs && addressed && isProgressQuestion(question)) {
    const visible = (t) => !t.privateOwner || (t.privateOwner === actor && room.privateOwner === actor);
    const scope = (reply ? linked : space.tasks.filter((t) => t.channel === room.id)).filter(visible);
    let targets = named;
    if (!targets.length) targets = room.assistantId ? candidates : candidates.filter((a) => scope.some((t) => t.assistant === a.id));
    if (!targets.length) return { actions: [], clarify: false, missingProgress: true };
    return { clarify: false, actions: targets.flatMap((assistant) => {
      const matches = scope.filter((t) => t.assistant === assistant.id);
      // Without a thread, several tasks have no unambiguous referent.
      const selected = !reply && matches.length !== 1 ? [] : matches;
      return (selected.length ? selected : [null]).map((task) => ({ assistant, progress: true, task }));
    }) };
  }
  const active = linked.filter((t) => !t.teamOrigin && !["accepted", "archived"].includes(t.status));
  let recipients = named;
  if (!recipients.length) {
    if (room.assistantId) recipients = candidates;
    else if (active.length === 1) recipients = candidates.filter((a) => a.id === active[0].assistant);
    else if (active.length > 1) return { actions: [], clarify: true };
  }
  const instructions = spans.map((span, i) =>
    text.slice(span.end, spans[i + 1]?.start ?? text.length).replace(/^[\s,，、;；:：]+|[\s,，、;；]+$/gu, ""));
  // Separate explicit clauses when each named role has an assignment. With
  // adjacent names or a shared brief all recipients see the complete request.
  const separate = spans.length > 1 && instructions.every(Boolean) && !text.slice(0, spans[0].start).trim();
  const actions = recipients.map((assistant) => {
    const own = instructions.filter((_, i) => spans[i].assistant === assistant).join("\n");
    const prompt = separate ? own : (spans.length === 1 && !text.slice(0, spans[0].start).trim() && own ? own : text);
    const profile = !hasDocs && /^(?:请问[，,\s]*)?(?:你能做什么|你能帮我做什么|你会做什么|你负责什么|你的职责是什么|你是谁|介绍一下自己|what can you do)[？?。!！\s]*$/iu.test(prompt);
    const task = active.find((t) => t.assistant === assistant.id);
    return { assistant, prompt, profile, task, lookup: !hasDocs && lookupRequest(prompt) };
  });
  return { actions, clarify: false };
}
