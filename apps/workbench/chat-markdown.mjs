import { documentTarget } from "./public/document-target.js";
import { roomThreads } from "./public/messages.js";

export function markdownRequest(text) {
  const match = /^(?:请|麻烦)?(?:你)?(?:帮我)?(?:把|将)?(?:刚才|刚刚|上面|上一条|这篇|这份|它|这个)?(?:的|这篇|这份|这个)?(?:文章|作文|回答|回复|文稿|内容|正文|原稿|文字)?(?:原文|原样|不改字)?[，, ]*(?:直接)?(?:输出|保存|导出|转|另存|生成|整理)(?:成|为)?\s*(?:《([^《》\n]{1,70})\.(?:md|markdown)》|\.?(?:md|markdown))(?:\s*(?:文档|文件))?(?:[，, ]*(?:不要改字|不要修改|原文不变|保留原文))?[。！! ]*$/iu.exec(text);
  return match ? { name: match[1] || "" } : null;
}

const markdown = /\.(?:md|markdown|mdown)$/i;
const visibleInRoom = (row, room, actor) => row && !row.deleted && !row.deletedAt && !row.withdrawn &&
  (!row.privateOwner || row.privateOwner === room.privateOwner &&
    (room.privateOwner === actor || room.team?.members.includes(actor)));

function targets(space, room, actor, entry, assistant) {
  if (!visibleInRoom(entry, room, actor) || !entry.artifact) return [];
  const doc = space.docs.find(row => row.id === entry.artifact);
  if (!visibleInRoom(doc, room, actor)) return [];
  const task = doc.task && space.tasks.find(row => row.id === doc.task);
  if (task) {
    const origin = room.messages.find(row => row.id === task.origin);
    if (task.channel !== room.id || !visibleInRoom(origin, room, actor) || task.revokedInputs?.length ||
        task.delegatedItem || task.diagnostic || task.fde || (assistant && task.assistant !== assistant && !entry.teamSummary)) return [];
  }
  const files = doc.files || [];
  const indices = files.length ? files.flatMap((file, index) => markdown.test(file.path) ? [index] : []) : [-1];
  return indices.map(index => documentTarget(doc, index)).filter(target => target?.text?.trim())
    .map(({ text, ...target }) => ({ ...target, message: entry.id, version: doc.version || doc.revision || 1, at: doc.created || entry.at }));
}

export function markdownCandidates(space, room, reply, actor, assistant) {
  const anchor = reply || (room.assistantId && room.privateOwner === actor && room.messages.at(-1));
  if (!visibleInRoom(anchor, room, actor)) return [];
  const exact = reply && targets(space, room, actor, reply, assistant);
  if (exact?.length) return exact;
  const { rootOf, threads } = roomThreads(room);
  const root = rootOf.get(anchor.id);
  if (!root) return [];
  const origin = room.messages.find(entry => entry.id === root);
  if (!visibleInRoom(origin, room, actor)) return [];
  const seen = new Set();
  return (threads.get(root) || []).flatMap(entry => targets(space, room, actor, entry, assistant))
    .filter(target => {
      const key = target.docId + ":" + target.fileIndex;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(-12);
}

export function markdownExport(space, room, actor, choice, requestedName) {
  const entry = room.messages.find(row => row.id === choice?.message);
  if (!targets(space, room, actor, entry).some(target => target.docId === choice?.docId &&
      target.fileIndex === choice.fileIndex && target.revision === choice.revision)) return null;
  const doc = space.docs.find(row => row.id === choice.docId);
  const target = documentTarget(doc, choice.fileIndex);
  const title = requestedName || (choice.fileIndex >= 0 && target.path.split(/[\\/]/).at(-1).replace(markdown, "")) ||
    target.text.match(/^#{1,3}\s+(.+)$/m)?.[1] || doc.title.match(/《([^》]+)》/)?.[1] || doc.title.replace(markdown, "");
  const stem = title.replace(/[<>:"/\\|?*\x00-\x1f《》]/g, "").replace(/\*/g, "").trim().slice(0,70).replace(/[. ]+$/, "");
  const filename = (stem && !/^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem) ? stem : "对话原文") + ".md";
  return { filename, target, doc };
}
