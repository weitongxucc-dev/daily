import { documentIdentity } from "./document-identity.js";
import { places } from "./desk-shell.js";

// Consume only the current client's scoped space snapshot.
export function searchWorkspace(space, query, limit = 60) {
  const needle = query.trim().toLowerCase();
  const results = [];
  function match(action, id, kind, title, detail = "") {
    if (results.length >= limit) return;
    const label = String(title || "");
    const text = String(detail || "");
    const offset = text.toLowerCase().indexOf(needle);
    if (needle && !label.toLowerCase().includes(needle) && offset < 0) return;
    const start = Math.max(0, offset - 18);
    results.push({ action, id, kind, label, excerpt: text.slice(start, start + 100) });
  }
  for (const [id, label] of places) match("tab", id, "页面", label);
  match("settings", "", "设置", "工作空间设置", /配对|引擎/.test(needle) ? "设备配对与引擎" : "成员、用量、设备连接与模型设置");
  match("key-help", "", "帮助", "键盘快捷键", "查找、导航和发送");
  if (!needle) return results;
  for (const loop of space.loops || []) {
    if (loop.deletedAt) continue;
    match("fde.open", loop.id, "现场问题", loop.title, loop.diagnosisDoc?.summary);
    for (const card of loop.evidence || []) {
      match("fde.open", loop.id, "问题证据", loop.title,
        [card.location, card.observation].filter(Boolean).join(" · "));
    }
  }
  for (const item of space.items || []) {
    match("plan.detail", item.id, "事项", item.title, ["T-" + item.seq, item.body].filter(Boolean).join(" · "));
  }
  for (const assistant of space.assistants || []) {
    const room = space.channels.find((row) => row.assistantId === assistant.id);
    if (room) match("room", room.id, "助手", assistant.name, assistant.role);
  }
  for (const task of space.tasks || []) {
    match("task", task.id, "会话", task.title,
      [task.prompt, ...(task.notes || [])].join(" "));
  }
  for (const doc of space.docs || []) !doc.deletedAt && match("doc", doc.id, "资料", documentIdentity(space,doc), doc.body);
  for (const room of space.channels) {
    for (const message of room.messages || []) {
      if (!message.withdrawn && message.body) {
        match("found", room.id + ":" + message.id, "消息", room.name, message.body);
      }
    }
  }
  return results;
}
