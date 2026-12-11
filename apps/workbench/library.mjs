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
