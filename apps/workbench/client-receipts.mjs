import { randomUUID } from "node:crypto";
import { readPublication } from "./publications.mjs";
import { publicSource } from "./site-listener.mjs";

function reject(status, message) {
  throw Object.assign(new Error(message), { httpStatus: status });
}

export function manageClientLink(space, op, input) {
  const index = space.publications?.findIndex((p) => p.id === input.id) ?? -1;
  const pub = index >= 0 ? readPublication(space.publications[index]) : null;
  if (!pub || pub.revision !== input.expectedRevision) reject(409, "发布记录已变化，请重新打开。");
  const at = new Date().toISOString();
  if (op === "publish.withdrawLink") {
    const link = pub.clientLinks?.find((r) => r.id === input.link);
    if (!link || link.revokedAt) reject(409, "客户链接不存在或已撤回。");
    link.revokedAt = at;
    pub.revision++;
    return link.id;
  }
  const version = pub.versions.find((v) => v.number === input.version);
  if (!pub.active || pub.privateOwner || !version || !publicSource(space, version) ||
      !pub.events.some((e) => ["live", "rollback"].includes(e.kind) && e.version === version.number))
    reject(400, "请选择已上线的空间公共稿件。");
  if (pub.publicVersion === version.number) reject(409, "请先关闭该稿的匿名独立站点。");
  const person = space.members?.find((m) => m.id === input.recipient);
  if (!person) reject(400, "请选择当前空间的具名收件人。");
  const deadline = Date.parse(input.expiresAt);
  if (!Number.isFinite(deadline) || deadline <= Date.now()) reject(400, "签收期限须晚于当前时间。");
  const link = { id: randomUUID(), version: version.number, recipient: person.id, name: person.name,
    expiresAt: new Date(deadline).toISOString(), created: at };
  const links = (pub.clientLinks ??= []);
  for (const previous of links) {
    if (previous.recipient === person.id && !previous.revokedAt) previous.revokedAt = at;
  }
  links.push(link);
  space.publications[index] = pub;
  pub.revision++;
  return link.id;
}

export function clientCopy(space, linkId, recipient) {
  for (const pub of space.publications || []) {
    const link = pub.clientLinks?.find((r) => r.id === linkId);
    if (!link) continue;
    if (link.recipient !== recipient) break;
    if (!pub.active || link.revokedAt) reject(410, "客户链接已撤回。");
    if (Date.parse(link.expiresAt) <= Date.now()) reject(410, "客户链接已到期。");
    const version = pub.versions.find((v) => v.number === link.version);
    if (pub.privateOwner || !publicSource(space, version)) break;
    return { pub, link, version };
  }
  reject(403, "当前身份没有此稿的访问权限。");
}

export function recordDecision(copy, actor, fields, readAt) {
  const { link, version, pub } = copy;
  const decision = fields.get("decision"), line = Number(fields.get("line"));
  const part = Number(fields.get("part"));
  const source = part === 0 ? { text: version.body } : version.files?.[part - 1];
  const quote = source?.text.split(/\r?\n/)[line - 1];
  const reason = (fields.get("reason") || "").trim();
  if (Number(fields.get("version")) !== version.number || !["accept", "return"].includes(decision) ||
      !fields.has("part") || !Number.isSafeInteger(part) || !Number.isSafeInteger(line) ||
      !quote?.trim() || !reason || reason.length > 2000) reject(400, "请选择已读版本的原文行，并填写签收或退回理由。");
  if (link.receipt) {
    const old = link.receipt;
    if (old.decision === decision && old.part === part && old.line === line && old.reason === reason) return;
    reject(409, "这份回执已提交。");
  }
  link.receipt = { readAt, version: version.number, doc: version.doc, sourceRevision: version.sourceRevision,
    decision, actorId: actor.id, name: actor.name, at: new Date().toISOString(), part,
    source: source.path || "正文", line, quote, reason };
  pub.revision++;
}

const esc = (value) => String(value).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function copyPage(version, link) {
  const parts = [{ path: "正文", text: version.body }, ...(version.files || [])];
  const material = parts.map((part) => '<section><h2>' + esc(part.path) + '</h2><ol>' +
    part.text.split(/\r?\n/).map((line) => '<li><pre>' + esc(line) + '</pre></li>').join("") + '</ol></section>').join("");
  const receipt = link?.receipt;
  const form = '<form method="post"><h2>提交回执</h2><input type="hidden" name="version" value="' + version.number +
    '"><label>依据材料 <select name="part">' + parts.map((p, i) => '<option value="' + i + '">' + esc(p.path) + '</option>').join("") +
    '</select></label> <label>原文行号 <input type="number" name="line" min="1" required></label>' +
    '<p><label>理由 <textarea name="reason" maxlength="2000" required></textarea></label></p>' +
    '<button name="decision" value="accept">签收此稿</button> <button name="decision" value="return">退回此稿</button></form>';
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>交付稿 v' + version.number + '</title><link rel="stylesheet" href="/client-copy.css"><main><header><p>交付稿 v' +
    version.number + (version.sourceRevision ? " · 来源资料 v" + version.sourceRevision : "") + '</p><h1>' + esc(version.title) + '</h1></header>' + (link ? '<p>收件人 ' +
    esc(link.name) + ' · 有效期至 ' + esc(link.expiresAt) + '</p>' : '') + material + (receipt ?
    '<h2>' + (receipt.decision === "accept" ? "已签收" : "已退回") + '</h2><p>' + esc(receipt.name) + ' · ' +
    esc(receipt.at) + '</p><blockquote>' + esc(receipt.source) + ' 第 ' + receipt.line + ' 行 · ' + esc(receipt.quote) +
    '</blockquote><p>' + esc(receipt.reason) + '</p>' : link ? form : '') + '</main></html>';
}
