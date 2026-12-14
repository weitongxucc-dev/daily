// Sequence numbers are one based, matching the order in the append-only room history.
export const reactionChoices = ["👍", "❤️", "🎉", "👀", "👏", "🙏", "✅", "🤔"];
// Match display names literally. Email addresses and longer words are not recipients.
const beforeMention = /[\s,，、;；:：!?！？。(@（]/u;
const afterMention = /[\s,，、;；:：!?！？。)）@]/u;

export function assistantMentions(text, assistants) {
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

export function changeMessage(space, op, params) {
  const room = space.channels.find((c) => c.id === params.channel);
  const entry = room?.messages.find((m) => m.id === params.id);
  if (!entry) throw new Error("消息不存在");
  if (entry.withdrawn) throw new Error("消息已经撤回");
  if (op === "message.resolve") {
    if (typeof params.value !== "boolean") throw new Error("无效的解决状态");
    entry.resolved = params.value;
    return entry.id;
  }
  if (!isOwn(entry, params.actorId || "owner")) {
    const error = new Error("只能编辑或撤回自己发送的消息");
    error.httpStatus = 403;
    throw error;
  }
  if (
    params.expectedRevision !== undefined &&
    params.expectedRevision !== (entry.editRevision || 0)
  )
    throw new Error("消息已发生变化，请重新打开");
  if (op === "message.edit") {
    if (entry.poll) throw new Error("已发布的投票主题不可编辑");
    if (
      typeof params.text !== "string" ||
      !params.text.trim() ||
      params.text.length > 16000
    )
      throw new Error("正文需要 1–16000 个字");
    if (entry.body === params.text.trim()) return entry.id;
    entry.body = params.text.trim();
    entry.editedAt = new Date().toISOString();
  } else if (op === "message.withdraw" || op === "message.delete") {
    if (entry.poll) {
      delete space.pollBoxes?.[entry.id];
      delete entry.poll;
    }
    entry.body = op === "message.delete" ? "已删除一条消息" : "已撤回一条消息";
    if (op === "message.delete") entry.deleted = true;
    entry.withdrawn = true;
    for (const key of [
      "docs",
      "webSources",
      "sourceRecords",
      "artifact",
      "forward",
      "bundle",
      "lookup",
      "consult",
      "emote",
      "reactions",
      "pinned",
      "resolved",
      "editedAt",
    ])
      delete entry[key];
  } else throw new Error("未知的消息操作");
  entry.editRevision = (entry.editRevision || 0) + 1;
  return entry.id;
}
export function sharedContent(space, room) {
  const docs = new Map(space.docs.map((d) => [d.id, d]));
  const result = { media: [], files: [], links: [], pins: [] },
    seenDocs = new Set(),
    seenUrls = new Set();
  for (let index = room.messages.length - 1; index >= 0; index--) {
    const m = room.messages[index];
    if (m.withdrawn) continue;
    if (m.pinned) result.pins.push({ message: m });
    for (const id of [...(m.docs || []), m.artifact].filter(Boolean)) {
      const doc = docs.get(id);
      if (!doc || seenDocs.has(id)) continue;
      seenDocs.add(id);
      const key = /^(image|audio|video)\//.test(doc.blob?.mime || "")
        ? "media"
        : "files";
      result[key].push({ message: m, doc });
    }
    for (const token of m.body.matchAll(
      /https?:\/\/[^\s<>"'，。；！？、（）【】]+/gi,
    )) {
      // Drop sentence punctuation and only unmatched Markdown delimiters.
      let url = token[0].replace(/[.,;!?]+$/g, "");
      for (const [left, right] of [
        ["(", ")"],
        ["[", "]"],
      ]) {
        let open = 0;
        for (const char of url)
          open += char === left ? 1 : char === right ? -1 : 0;
        while (open < 0 && url.endsWith(right)) {
          url = url.slice(0, -1);
          open++;
        }
      }
      try {
        url = new URL(url).href;
      } catch {
        continue;
      }
      if (!seenUrls.has(url)) {
        result.links.push({ message: m, url });
        seenUrls.add(url);
      }
    }
  }
  return result;
}
// The original carries live execution status. Keep unmodified receipts in storage
// for older clients and read positions, but do not count them as assistant answers.
export function plainReceipt(m) {
  return !!(m.reply && m.relatedTask && !m.authorId && !m.pinned && !m.withdrawn &&
    !m.editedAt && !m.artifact && !Object.keys(m.reactions || {}).length && m.body === "已接单。");
}
export function roomThreads(room) {
  const map = new Map();
  const index = new Map();
  for (const message of room.messages) {
    const rootId = index.get(message.reply) || message.id;
    index.set(message.id, rootId);
    if (!map.has(rootId)) map.set(rootId, []);
    if (rootId === message.id || !plainReceipt(message)) map.get(rootId).push(message);
  }
  return { threads: map, rootOf: index };
}
export function readerPrefs(item, reader = "owner") {
  return item.mailboxes?.["u:" + reader] || {};
}
function ownPrefs(item, reader) {
  item.mailboxes ??= {};
  return (item.mailboxes["u:" + reader] ??= {});
}
export function isOwn(message, reader) {
  return (
    message.authorId === reader ||
    (!message.authorId && message.author === "我" && reader === "owner")
  );
}
// Shared by the renderer and the host. Only the original sender can offer a
// public message. A second assistant can see a named draft, not the raw inputs.
export function channelHandoff(room, entry, reader, assigned) {
  if (room.privateOwner || room.assistantId || !entry || entry.privateOwner ||
      entry.authorId !== reader || entry.withdrawn || !entry.body ||
      entry.relatedTask || entry.lookupRequest || entry.forward || entry.bundle ||
      entry.emote || entry.poll || entry.consult || entry.artifact) return null;
  if (!entry.task && !assigned.length) return { draft: null };
  const lead = assigned.find(t => t.id === entry.task && t.channel === room.id &&
    t.origin === entry.id && t.channelRole === "lead" && !t.privateOwner);
  const draft = lead?.versions.at(-1);
  if (!draft || lead.revokedInputs?.length || !["review", "accepted"].includes(lead.status) ||
      assigned.some(t => t.reviewedDraft === draft)) return null;
  return { draft, lead };
}
export function unreadCount(room, reader) {
  const p = readerPrefs(room, reader);
  let count = 0;
  for (let index = p.read || 0; index < room.messages.length; index++) {
    if (!isOwn(room.messages[index], reader) || index + 1 === p.manual) count++;
  }
  return count;
}
export function inboxEntries(space, reader, name) {
  const prefs = readerPrefs(space, reader);
  const keywords = prefs.keywords || [];
  const mentions = [name, ...(reader === "owner" ? ["我"] : [])]
    .filter(Boolean)
    .map((n) => "@" + n);
  const entries = [];
  for (const room of space.channels) {
    const p = readerPrefs(room, reader);
    const authored = new Set();
    for (const [index, m] of room.messages.entries()) {
      if (isOwn(m, reader)) {
        authored.add(m.id);
        continue;
      }
      if (m.withdrawn) continue;
      const match = keywords.find((k) =>
        m.body.toLowerCase().includes(k.toLowerCase()),
      );
      const why = mentions.some((token) => m.body.includes(token))
        ? "提及了你"
        : authored.has(m.reply)
          ? "回复了你"
          : match
            ? "关键词 · " + match
            : "";
      if (why)
        entries.push({
          room,
          message: m,
          seq: index + 1,
          why,
          unseen:
            index + 1 > (p.inboxSeen || 0) && !p.seenEntries?.includes(m.id),
          quiet: !!p.muted,
        });
    }
  }
  return entries.sort(
    (a, b) => b.message.at.localeCompare(a.message.at) || b.seq - a.seq,
  );
}
export function mailboxCommand(space, op, params) {
  const reader = params.actorId || "owner";
  if (op === "mailbox.keywords") {
    if (
      !Array.isArray(params.words) ||
      params.words.length > 16 ||
      params.words.some(
        (w) => typeof w !== "string" || !w.trim() || w.length > 48,
      )
    )
      throw new Error("最多设置 16 个关键词，每个 1–48 字");
    ownPrefs(space, reader).keywords = [
      ...new Set(params.words.map((w) => w.trim())),
    ];
    return space.id;
  }
  if (op === "mailbox.sticker") {
    if (typeof params.value !== "boolean") throw Error("无效的收藏状态");
    const shelf = ownPrefs(space, reader);
    const saved = (shelf.stickers || []).filter((id) => id !== params.doc);
    if (params.value) {
      const doc = space.docs.find((d) => d.id === params.doc);
      if (!stickerImage(doc) || (doc.privateOwner && doc.privateOwner !== reader)) throw Error("图片不可用");
      if (saved.length >= 64) throw Error("最多收藏 64 个表情，请先移除部分收藏");
      saved.push(doc.id);
    }
    shelf.stickers = saved;
    return space.id;
  }
  const room = space.channels.find((c) => c.id === params.channel);
  if (!room) throw new Error("频道不存在");
  if (op === "mailbox.pref") {
    if (
      !["pinned", "muted", "archived"].includes(params.key) ||
      typeof params.value !== "boolean"
    )
      throw new Error("无效的频道偏好");
    ownPrefs(room, reader)[params.key] = params.value;
    return room.id;
  }
  const index = room.messages.findIndex((m) => m.id === params.id);
  if (index < 0) throw new Error("消息不存在");
  const seq = index + 1,
    p = ownPrefs(room, reader),
    m = room.messages[index];
  switch (op) {
    case "mailbox.read":
      if (params.epoch !== undefined && params.epoch !== (p.epoch || 0)) break;
      p.read = Math.max(seq, p.read || 0);
      if (p.manual && p.read >= p.manual) delete p.manual;
      break;
    case "mailbox.unread":
      p.read = Math.min(index, p.read ?? index);
      p.manual = seq;
      p.epoch = (p.epoch || 0) + 1;
      break;
    case "mailbox.seen":
      if (params.only) {
        if (seq > (p.inboxSeen || 0) && !p.seenEntries?.includes(m.id))
          (p.seenEntries ??= []).push(m.id);
      } else {
        p.inboxSeen = Math.max(seq, p.inboxSeen || 0);
        const earlier = new Set(
          room.messages.slice(0, p.inboxSeen).map((m) => m.id),
        );
        p.seenEntries = (p.seenEntries || []).filter((id) => !earlier.has(id));
      }
      break;
    case "mailbox.bookmark":
      if (typeof params.value !== "boolean") throw new Error("无效的收藏状态");
      p.saved = (p.saved || []).filter((key) => key !== m.id);
      if (params.value) p.saved.push(m.id);
      break;
    case "message.react": {
      if (m.withdrawn) throw new Error("消息已经撤回");
      if (
        !reactionChoices.includes(params.emoji) ||
        typeof params.value !== "boolean"
      )
        throw new Error("无效的表情回应");
      m.reactions ??= {};
      const users = (m.reactions[params.emoji] || []).filter(
        (u) => u !== reader,
      );
      if (params.value) users.push(reader);
      if (users.length) m.reactions[params.emoji] = users;
      else delete m.reactions[params.emoji];
      break;
    }
    default:
      throw new Error("未知的消息操作");
  }
  return room.id;
}
export const fieldEmotes = Object.freeze({
  reading: "👀 我来了解",
  verify: "🔎 我来核实",
  evidence: "📎 已补材料",
  review: "📝 请一起复核",
});
export function stickerImage(doc) {
  return /^image\/(png|jpeg|gif|webp)$/.test(doc?.blob?.mime || "");
}
