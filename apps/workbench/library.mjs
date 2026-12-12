import { randomUUID } from "node:crypto";
import { scopedSpace } from "./privacy.mjs";
import { textPatch } from "./review.mjs";

function documentIn(space, id) {
  const doc = space.docs.find((item) => item.id === id);
  if (!doc || doc.task || doc.blob)
    throw new Error("只有空间文本资料可以编辑或查看资料版本");
  return doc;
}
function current(doc) {
  return {
    revision: doc.revision || 1,
    title: doc.title,
    body: doc.body,
    at: doc.updated || doc.created,
    author: doc.editor,
    restoredFrom: doc.restoredFrom,
  };
}
function atRevision(doc, rev) {
  const head = current(doc);
  const row =
    head.revision === rev ? head : doc.history?.find((v) => v.revision === rev);
  if (!row) throw new Error("资料版本不存在");
  return row;
}
export function finalLibraryCopy(doc, revision) {
  if (!Number.isSafeInteger(revision) || !doc?.libraryFinal || doc.libraryFinal.revision !== revision)
    throw Object.assign(new Error("定稿已变化，请从资料库重新选择。"), { httpStatus: 409 });
  if (doc.task) {
    if (doc.version !== revision) throw new Error("所选稿次与定稿不符。");
    return doc;
  }
  const { title, body } = atRevision(doc, revision);
  return { ...doc, revision, title, body };
}

// A task can cite several documents in one project. Mixed projects have no single filing workspace.
export function taskFileWorkspace(task, workspaceByDoc) {
  const inputs = (task.inputs || []).slice(0, task.initialInputCount);
  const projects = new Set(inputs.map((input) => workspaceByDoc.get(input.id)).filter(Boolean));
  return projects.size === 1 ? [...projects][0] : undefined;
}
export function libraryCatalog(space) {
  const workspaceByDoc = new Map(space.docs.map((d) => [d.id, d.fileWorkspace]));
  const workspaceByTask = new Map(space.tasks.map((t) => [t.id, taskFileWorkspace(t, workspaceByDoc)]));
  return space.docs.map((doc) => {
    const row = librarySummary(doc);
    const legacyWorkspace = workspaceByTask.get(doc.task);
    if (!row.fileWorkspace && legacyWorkspace) row.fileWorkspace = legacyWorkspace;
    return row;
  });
}
export function librarySummary(doc) {
  const { history, ...entry } = doc;
  if (doc.libraryFinal && !doc.task && doc.libraryFinal.revision !== (doc.revision || 1)) {
    const { title, body } = atRevision(doc, doc.libraryFinal.revision);
    entry.finalText = { title, body };
  }
  return entry;
}
export function readLibrary(space, params) {
  const doc = documentIn(space, params.get("id"));
  const to = params.get("to");
  if (to === null)
    return [...(doc.history || []), current(doc)]
      .reverse()
      .map(({ body, ...meta }) => meta);
  const target = atRevision(doc, Number(to));
  if (!params.has("from")) return target;
  const base = atRevision(doc, Number(params.get("from")));
  return {
    beforeTitle: base.title,
    afterTitle: target.title,
    patch: textPatch(base.body, target.body),
  };
}
export function finalizeLibrary(space, actor, params) {
  if (!["owner", "admin"].includes(actor.role))
    throw Object.assign(new Error("仅空间所有者和管理员可定稿"), { httpStatus: 403 });
  const visible = (d) => !d.privateOwner || d.privateOwner === actor.id;
  const doc = space.docs.find((d) => d.id === params.id && visible(d));
  if (!doc || doc.blob) throw new Error("此资料无法定稿");
  const revision = doc.task ? doc.version : doc.revision || 1;
  const family = doc.task ? space.docs.filter((d) => d.task === doc.task && visible(d)) : [doc];
  const previous = family.find((d) => d.libraryFinal);
  if (revision !== params.revision || (previous?.libraryFinal.revision ?? null) !== params.expectedFinal)
    throw Object.assign(new Error("稿次或定稿已变化，请重新核对"), { httpStatus: 409 });
  if (previous === doc && doc.libraryFinal.revision === revision) return doc.id;
  if (previous) delete previous.libraryFinal;
  doc.libraryFinal = { revision, actorId: actor.id, author: actor.name, at: new Date().toISOString() };
  return doc.id;
}
export function editLibrary(space, op, params) {
  const doc = documentIn(space, params.id);
  const last = current(doc);
  if (last.revision !== params.expectedRevision) {
    const error = new Error("资料已被其他人修改，请核对最新版本再保存");
    error.httpStatus = 409;
    throw error;
  }
  let title, body, restoredFrom;
  if (op === "doc.restore") {
    const source = atRevision(doc, params.version);
    if (source.revision >= last.revision)
      throw new Error("请选择更早的资料版本");
    ({ title, body, revision: restoredFrom } = source);
  } else if (op === "doc.edit") {
    if (
      typeof params.title !== "string" ||
      !params.title.trim() ||
      params.title.trim().length > 120
    )
      throw new Error("标题须为 1 至 120 字");
    if (typeof params.body !== "string" || params.body.length > 200000)
      throw new Error("正文最多 200,000 字");
    title = params.title.trim();
    body = params.body;
    if (last.title === title && last.body === body) return doc.id;
  } else throw new Error("未知资料操作");
  (doc.history ??= []).push(last);
  Object.assign(doc, {
    title,
    body,
    revision: last.revision + 1,
    updated: new Date().toISOString(),
    editor: params.actorName,
    editorId: params.actorId,
    contributorIds: [...new Set([...(doc.contributorIds || []), doc.editorId, params.actorId].filter(Boolean))],
    restoredFrom,
  });
  return doc.id;
}

function editableTarget(doc, fileIndex) {
  if (doc.blob || doc.deletedAt || !Number.isSafeInteger(fileIndex) || fileIndex < -1 ||
      (fileIndex === -1 && doc.files?.length))
    return null;
  const file = fileIndex < 0 ? null : doc.files?.[fileIndex];
  if (fileIndex >= 0 && (!file || !/\.(?:md|markdown|mdown)$/i.test(file.path))) return null;
  const text = file ? file.text : doc.body;
  if (typeof text !== "string" || text.length > 200000) return null;
  return {
    docId: doc.id,
    fileIndex,
    revision: doc.task ? doc.version : doc.revision || 1,
    path: file?.path || doc.filePath || doc.title,
    text,
    inPlace: !doc.task && !doc.libraryFinal && !doc.files?.length,
  };
}

function draftRevisionPatch(body, latest) {
  try { return textPatch(body, latest); }
  catch { return { notice: "无法生成逐行对照。可以展开两份正文查看。" }; }
}

export function reviseDocument(space, actor, params) {
  const { id, fileIndex, path, expectedRevision, title, body } = params;
  const visible = scopedSpace(space, actor.id);
  const source = visible.docs.find((d) => d.id === id);
  if (!source || actor.role === "viewer")
    throw Object.assign(Error("当前身份无法编辑这份资料"), { httpStatus: 403 });
  const target = editableTarget(source, fileIndex);
  const historicalPath = fileIndex === -1 && target?.revision !== expectedRevision &&
    source.history?.find((v) => v.revision === expectedRevision)?.title;
  if (!target || typeof path !== "string" || !path || !Number.isSafeInteger(expectedRevision) ||
      (target.path !== path && historicalPath !== path))
    throw Error("所选正文不可编辑，请重新打开资料");
  target.inPlace &&= source.privateOwner === actor.id;
  if (typeof title !== "string" || !title.trim() || title.trim().length > 120 ||
      typeof body !== "string" || body.length > 200000)
    throw Error("标题须为 1 至 120 字，正文最多 200,000 字");

  const task = source.task && visible.tasks.find((t) => t.id === source.task);
  const headId = task?.versions.at(-1) ?? source.id;
  if (headId !== source.id || target.revision !== expectedRevision ||
      (typeof params.expectedInPlace === "boolean" && target.inPlace !== params.expectedInPlace)) {
    const head = visible.docs.find((doc) => doc.id === headId);
    const locations = head && fileIndex >= 0
      ? (head.files || []).flatMap((file, index) => file.path === path ? [index] : [])
      : [fileIndex];
    const latest = head && locations.length === 1 && editableTarget(head, locations[0]);
    if (latest) {
      latest.inPlace &&= head.privateOwner === actor.id;
      latest.title = head.title;
      latest.assistantVersion = Boolean(head.task);
    }
    throw Object.assign(Error(latest ? "又有一版正文，请核对差异" : "新版中找不到对应正文，已保留你的草稿"), {
      httpStatus: 409,
      code: "doc_revision_conflict",
      ...(latest && { draftConflict: { latest, patch: draftRevisionPatch(body, latest.text) } }),
    });
  }
  if (target.inPlace) return editLibrary(space, "doc.edit", { ...params, actorId: actor.id, actorName: actor.name });
  if (!body.trim()) throw Error("私人续稿的正文不能为空");
  const idOfDraft = randomUUID();
  // A detached continuation cannot advance a task version or a shared/final pointer.
  space.docs.unshift({
    id: idOfDraft, title: title.trim(), body, revision: 1, created: new Date().toISOString(),
    privateOwner: actor.id, creatorId: actor.id, editorId: actor.id, editor: actor.name,
    editSource: { docId: target.docId, fileIndex: target.fileIndex, path: target.path, revision: target.revision },
  });
  return idOfDraft;
}
