import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { inspectTree } from "./worktrees.mjs";
import { destinationOwner } from "./privacy.mjs";

export const defaultWorkspaces = [
  { id: "default", name: "Default-Workspace" },
  { id: "assistants", name: "助手" },
  { id: "apps", name: "应用" },
];

function name(value) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > 100 ||
    /[\x00-\x1f/\\]/.test(value) ||
    [".", ".."].includes(value.trim())
  )
    throw Error("请输入有效名称（最多 100 字）");
  return value.trim();
}
function pathOf(value) {
  if (typeof value !== "string" || value.length > 500)
    throw Error("文件路径过长");
  return value.split("/").map(name).join("/");
}
function desk(space) {
  return (space.fileWorkspaces ??= defaultWorkspaces.map((row) => ({
    ...row,
    folders: [],
    memory: "",
  })));
}
function personal(space, actor, p) {
  const box = ((space.mailboxes ??= {})["u:" + actor.id] ??= {});
  const prefs = (box.fileDesk ??= { groups: [], marks: {} });
  if (p.action === "group.create") {
    const title = name(p.title);
    if (
      prefs.groups.length >= 100 ||
      prefs.groups.some((g) => g.title === title)
    )
      throw Error("分组名称重复或已达上限");
    const id = randomUUID();
    prefs.groups.push({ id, title });
    return id;
  }
  const doc = space.docs.find(d => d.id === p.id);
  if (!doc) throw Error("资料不可用");
  if (doc.privateOwner?.startsWith("team:")) {
    if (destinationOwner(space, doc.privateOwner.slice(5), actor.id) !== doc.privateOwner)
      throw Error("资料不可用");
  } else if (doc.privateOwner && doc.privateOwner !== actor.id) throw Error("资料不可用");
  const mark = (prefs.marks[doc.id] ??= {});
  if (p.action === "favorite" || p.action === "trash") {
    if (typeof p.enabled !== "boolean") throw Error("状态无效");
    mark[p.action] = p.enabled;
  } else if (p.action === "group") {
    if (p.group !== "" && !prefs.groups.some((g) => g.id === p.group))
      throw Error("分组不存在");
    mark.group = p.group;
  } else if (p.action === "opened") mark.opened = new Date().toISOString();
  else throw Error("未知的资料操作");
  return doc.id;
}

export function fileDeskCommand(space, actor, op, p) {
  if (op === "filedesk.personal") return personal(space, actor, p);
  if (actor.role === "viewer") throw Error("访客仅可查看");
  if (op === "filedesk.comment") {
    const doc = space.docs.find((row) => row.id === p.id && (!row.privateOwner || row.privateOwner === actor.id));
    if (!doc || doc.blob || typeof doc.body !== "string") throw Error("文本资料不可用");
    const revision = doc.task ? doc.version : doc.revision || 1;
    if (p.revision !== revision) throw Error("资料版本已变化，请重新选择原文");
    const { start, end, quote } = p;
    const body = doc.body.replace(/\r\n?/g, "\n");
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 0 || end > body.length || end <= start || end - start > 4000 ||
        body.slice(start, end) !== quote)
      throw Error("请选择当前版本中 1 至 4000 字的原文");
    if (typeof p.note !== "string" || !p.note.trim() || p.note.length > 2000)
      throw Error("审阅意见须为 1 至 2000 字");
    if ((doc.comments?.length || 0) >= 300) throw Error("本文件的审阅意见已达上限");
    const comment = { id: randomUUID(), revision, start, end, quote, note: p.note.trim(),
      actorId: actor.id, author: actor.name, at: new Date().toISOString() };
    (doc.comments ??= []).push(comment);
    return comment.id;
  }
  const spaces = desk(space);
  if (op === "filedesk.workspace") {
    const title = name(p.title);
    if (spaces.some((w) => w.name === title) || spaces.length >= 100)
      throw Error("工作区名称重复或已达上限");
    const id = randomUUID();
    spaces.push({ id, name: title, folders: [], memory: "" });
    return id;
  }
  const w = spaces.find((row) => row.id === p.workspace);
  if (!w) throw Error("工作区不存在");
  if (op === "filedesk.memory") {
    if (typeof p.text !== "string" || p.text.length > 8000)
      throw Error("记忆最多 8000 字");
    if ((w.memory || "") !== p.previous)
      throw Error("记忆已被修改，请重新打开核对");
    w.memory = p.text;
    return w.id;
  }
  if (!["filedesk.folder", "filedesk.file", "filedesk.import"].includes(op))
    throw Error("未知的工作区操作");
  const rows =
    op === "filedesk.import" ? p.entries : [{ path: p.path, body: p.body }];
  if (!Array.isArray(rows) || !rows.length || rows.length > 100)
    throw Error("单次可导入 1–100 个文件");
  const folderOp = op === "filedesk.folder";
  const dirs = new Set(w.folders || []);
  const existing = new Set(
    space.docs.filter((d) => d.fileWorkspace === w.id).map((d) => d.filePath),
  );
  const validated = rows.map((row) => {
    const path = pathOf(row.path),
      parts = path.split("/");
    if (existing.has(path) || dirs.has(path)) throw Error("名称冲突：" + path);
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join("/");
      if (existing.has(parent)) throw Error("父级是文件：" + parent);
      dirs.add(parent);
    }
    if (folderOp) dirs.add(path);
    else {
      if (
        typeof row.body !== "string" ||
        row.body.length > 200000 ||
        row.body.includes("\0")
      )
        throw Error("仅支持 200,000 字以内的 UTF-8 文本文件");
      existing.add(path);
    }
    return { path, title: parts.at(-1), body: row.body };
  });
  if (dirs.size > 3000) throw Error("文件夹数量已达上限");
  w.folders = [...dirs];
  if (folderOp) return w.id;
  const docs = validated.map((row) => ({
    id: randomUUID(),
    title: row.title,
    body: row.body,
    created: new Date().toISOString(),
    editor: actor.name,
    creatorId: actor.id,
    editorId: actor.id,
    fileWorkspace: w.id,
    filePath: row.path,
  }));
  space.docs.unshift(...docs);
  return docs[0].id;
}
export function workspaceSnapshot(folder, space, q) {
  const repo = space.repository;
  if (!repo || q.get("id") !== repo.id)
    throw Error("仓库快照已更换，请重新选择");
  return inspectTree(
    join(folder, "repositories", repo.id),
    q.get("oid"),
    (q.get("q") || "").slice(0, 250),
    q.get("dir") || "",
  );
}
