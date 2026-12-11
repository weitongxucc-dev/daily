import { randomUUID } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { mayDecideReview } from "./delegation.mjs";
import { responseTimeEvidence } from "./response-time.mjs";

const ticketPattern = /^[A-Z][A-Z0-9]{0,11}-[0-9]{1,12}$/;
export const reviewWriteOperations = new Set([
  "item.requestReviewWrite", "item.approveReviewWrite", "item.cancelReviewWrite", "item.retryReviewWrite",
]);
const writeTool = "local.response-time-record";
const errors = {
  REVIEW_SOURCE_CHANGED: "工单、工作簿授权或审批人权限已变更",
  REVIEW_WRITE_FAILED: "写入未完成，请检查宿主审批记录目录后重试",
  REVIEW_WRITE_UNCERTAIN: "无法核对本机写入结果，请检查原文件后核对回执",
  REVIEW_ORIGIN_MISSING: "已确认本机写入，原话题暂不可用",
};

function original(space, item) {
  const room = space.channels.find(r => r.id === item.channel);
  const origin = room?.messages.find(m => m.id === item.message && !m.withdrawn);
  return origin && { room, origin };
}

function workbook(space, item, reviewId, docId) {
  const review = item.reviews?.find(r => r.id === reviewId && r.state === "started");
  const run = review && space.tasks.find(t => t.id === review.task && t.reviewId === review.id &&
    t.delegatedItem === item.id && t.channel === item.channel && t.origin === item.message);
  const grant = review?.grants.find(g => g.doc === docId && !g.revoked);
  const input = run?.inputs.find(i => i.id === docId);
  const doc = space.docs.find(d => d.id === docId);
  const revision = doc?.revision || 1;
  if (!run?.versions.length || !grant || grant.revision !== revision || !doc?.blob ||
      input?.original?.kind !== "sheet" || !input.original.entries.length || input.original.truncated ||
      input.body.endsWith("工作簿索引已截取，请分批核对。") ||
      input.original.sha !== doc.blob.sha || (doc.privateOwner && doc.privateOwner !== run.privateOwner)) return;
  return { run, input, doc, revision };
}

function record(item, write, status, actor, code) {
  const at = new Date().toISOString();
  write.status = status;
  write.updated = at;
  write.history.push({ status, actor, at, ...(code && { code }) });
  if (code) write.error = { code, message: errors[code] };
  else delete write.error;
  item.revision++;
  item.updated = at;
}

function check(condition, message) {
  if (!condition) throw Error(message);
}

function sourceStillValid(space, item, write, actor) {
  if (["done", "canceled"].includes(item.status) || !mayDecideReview(space, item, actor) ||
      (item.message !== write.origin || item.channel !== write.channel) || !original(space, item)) return false;
  const current = workbook(space, item, write.review, write.source.doc);
  return current?.run.id === write.run && current.revision === write.source.revision &&
    current.doc.blob.sha === write.source.sha;
}

export function reviewWriteItem(space, itemId, actor) {
  const item = space.items?.find(i => i.id === itemId);
  if (!item || !mayDecideReview(space, item, actor)) {
    const error = Error("仅事项负责人或代为确认的委派人可处理写入审批");
    throw Object.assign(error, { httpStatus: 403, code: "REVIEW_WRITE_FORBIDDEN" });
  }
  return item;
}

export function reviewWriteCommand(space, op, p) {
  const item = reviewWriteItem(space, p.id, p.actorId);
  const existing = item.reviewWrites || [];
  if (op === "item.requestReviewWrite") {
    check(typeof p.ticket === "string" && ticketPattern.test(p.ticket), "请输入工单编号，例如 W-17");
    check(!["done", "canceled"].includes(item.status) && original(space, item), "事项或来源消息不可用");
    const selected = workbook(space, item, p.reviewId, p.doc);
    check(selected, "请选择已完成审查且授权仍有效的工作簿");
    const { run, input, doc, revision } = selected;
    const prior = existing.find(w => w.run === run.id && w.ticket === p.ticket &&
      w.source.doc === doc.id && w.source.revision === revision);
    if (prior) return prior.id;
    const result = responseTimeEvidence(input.original.entries, p.ticket);
    const write = {
      id: randomUUID(), tool: writeTool, review: p.reviewId, run: run.id, channel: item.channel, origin: item.message,
      ticket: p.ticket, requestedBy: p.actorId, history: [],
      source: { doc: doc.id, revision, sha: doc.blob.sha, sheet: result.sheet, cells: result.cells },
      result: { submittedAt: result.submittedAt, respondedAt: result.respondedAt, minutes: result.minutes, limit: result.limit },
    };
    (item.reviewWrites ??= []).push(write);
    record(item, write, "awaiting_approval", p.actorId);
    return write.id;
  }
  const write = existing.find(w => w.id === p.write);
  check(write, "找不到写入审批");
  if (op === "item.approveReviewWrite") {
    if (["approved", "writing", "completed"].includes(write.status)) return write.id;
    check(write.status === "awaiting_approval", "此请求已结束或需使用恢复操作");
    check(sourceStillValid(space, item, write, p.actorId), errors.REVIEW_SOURCE_CHANGED);
    write.approval = { actor: p.actorId, at: new Date().toISOString() };
    record(item, write, "approved", p.actorId);
  } else if (op === "item.cancelReviewWrite") {
    if (write.status === "canceled") return write.id;
    check(["awaiting_approval", "approved", "failed"].includes(write.status), "写入已开始或需先核对回执");
    record(item, write, "canceled", p.actorId);
  } else {
    check(op === "item.retryReviewWrite", "未知写入命令");
    if (["approved", "writing", "completed"].includes(write.status)) return write.id;
    if (write.status === "uncertain") {
      // This claim can only reconcile the existing receipt, even if the file is missing.
      record(item, write, "reconciling", p.actorId);
    } else {
      check(write.status === "failed" && sourceStillValid(space, item, write, write.approval.actor),
        "只能重试仍获授权且确认未写入的请求");
      record(item, write, "approved", p.actorId);
    }
  }
  return write.id;
}

function receiptBytes(item, write) {
  const { id, tool, review, run, channel, origin, ticket, source, result, approval } = write;
  return JSON.stringify({ id, tool, item: item.id, review, run, channel, origin, ticket, source, result, approval }, null, 2) + "\n";
}

function readReceipt(path, expected) {
  try {
    return readFileSync(path, "utf8") === expected ? "recorded" : "unknown";
  } catch (error) {
    return error.code === "ENOENT" ? "absent" : "unknown";
  }
}

function writeReceipt(directory, path, temp, expected) {
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    writeFileSync(temp, expected, { encoding: "utf8", mode: 0o600, flush: true });
  } catch {
    return readReceipt(path, expected);
  }
  try {
    // The final pathname is published whole and cannot overwrite an existing effect.
    linkSync(temp, path);
    return "recorded";
  } catch {
    return readReceipt(path, expected);
  } finally {
    try { rmSync(temp, { force: true }); } catch { /* The receipt can still be reconciled. */ }
  }
}

function finish(space, item, write) {
  const topic = item.channel === write.channel && item.message === write.origin && original(space, item);
  if (!topic) return record(item, write, "uncertain", "host", "REVIEW_ORIGIN_MISSING");
  const { room, origin } = topic;
  const at = new Date().toISOString();
  const evidence = randomUUID(), message = randomUUID();
  const body = write.ticket + " " + write.result.submittedAt + " 提交，" + write.result.respondedAt +
    " 首次人工响应，耗时 " + write.result.minutes + " 分钟，时限 " + write.result.limit +
    " 分钟。证据 " + write.source.sheet + "!" + write.source.cells.join("、") + "。写入编号 " + write.id;
  const privateOwner = item.privateOwner || room.privateOwner || origin.privateOwner;
  space.docs.unshift({ id: evidence, title: write.ticket + " 首次响应复核证据", body, files: [], created: at,
    revision: 1, reviewWrite: write.id, ...(privateOwner && { privateOwner }) });
  room.messages.push({ id: message, at, author: "Daily", body: "本机写入回执 · " + body, reply: origin.id,
    docs: [evidence], relatedTask: write.run, reviewWrite: write.id, ...(privateOwner && { privateOwner }) });
  write.evidence = evidence;
  write.receipt = message;
  record(item, write, "completed", "host");
}

export function pumpReviewWrites({ folder, state, change, canExecute }) {
  for (const space of state.spaces) {
    for (const item of space.items || []) {
      for (const write of item.reviewWrites || []) {
        const approved = write.status === "approved";
        const recovering = ["writing", "reconciling"].includes(write.status);
        if ((!approved && !recovering) || (approved && !canExecute)) continue;
        const update = apply => change(next => {
          const s = next.spaces.find(s => s.id === space.id);
          const i = s.items.find(i => i.id === item.id);
          apply(s, i, i.reviewWrites.find(w => w.id === write.id));
        });
        const directory = join(folder, "approved-review-writes");
        const path = join(directory, write.id + ".json");
        const temp = join(directory, write.id + ".tmp");
        const expected = receiptBytes(item, write);
        let result = readReceipt(path, expected);
        if (approved && result === "absent") {
          if (!sourceStillValid(space, item, write, write.approval.actor)) {
            update((s, i, w) => record(i, w, "failed", "host", "REVIEW_SOURCE_CHANGED"));
            continue;
          }
          update((s, i, w) => record(i, w, "writing", "host"));
          result = writeReceipt(directory, path, temp, expected);
        }
        if (recovering && result === "recorded") {
          try { rmSync(temp, { force: true }); } catch { /* The published receipt is intact. */ }
        }
        update((s, i, w) => {
          if (result === "recorded") finish(s, i, w);
          else if (result === "absent" && approved) record(i, w, "failed", "host", "REVIEW_WRITE_FAILED");
          else record(i, w, "uncertain", "host", "REVIEW_WRITE_UNCERTAIN");
        });
      }
    }
  }
}
