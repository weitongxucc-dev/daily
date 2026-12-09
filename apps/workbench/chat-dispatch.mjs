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
  const active = linked.filter((t) => !["accepted", "archived"].includes(t.status));
  let recipients = [...new Set(spans.map((span) => span.assistant))];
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
