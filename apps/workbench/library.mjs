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
export function librarySummary(doc) {
  const { history, ...entry } = doc;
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
