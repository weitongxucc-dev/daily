import { randomUUID } from "node:crypto";
import { reviewConfig } from "./diagnostic-provider.mjs";
import { reviewTool } from "./mcp-http.mjs";
import { fdeContext, fdeText, reviseDiagnosisSummary } from "./fde-loops.mjs";

const unresolved = (item) => ["todo", "doing", "review"].includes(item.status);
const revision = (doc) => doc.task ? doc.version : doc.revision || 1;
const actorCanSee = (row, actor, audience) => row && (!row.privateOwner ||
  (row.privateOwner === actor && row.privateOwner === audience));

function note(item, body, author = "Daily", type = "event") {
  const at = new Date().toISOString();
  item.log.push({ id: randomUUID(), at, author, type, text: body });
  item.updated = at;
  item.revision++;
}

function reply(space, item, body, task, by) {
  const room = space.channels.find((r) => r.id === item.channel);
  const source = room?.messages.find((m) => m.id === item.message);
  if (source) room.messages.push({ id: randomUUID(), at: new Date().toISOString(),
    author: by?.actorName || "Daily", ...(by && { authorId: by.actor, reviewId: by.id }), reply: source.id, privateOwner: item.privateOwner || source.privateOwner,
    body: "T-" + item.seq + " · " + body, ...(task && { relatedTask: task }) });
  note(item, body, by?.actorName, by ? "comment" : "event");
}

// Each review has its own evidence grant and run.
export function assignmentFor(item, reviewId) {
  return reviewId ? item?.reviews?.find((r) => r.id === reviewId) : item?.delegation;
}

function grantProblem(space, item, d) {
  const audience = space.channels.find((r) => r.id === item.channel)?.privateOwner;
  for (const grant of d.grants) {
    if (grant.revoked) return "证据授权已撤回";
    const doc = space.docs.find((row) => row.id === grant.doc);
    if (!actorCanSee(doc, d.actor, audience)) return "证据不可访问";
    if (revision(doc) !== grant.revision) return "证据版本已变更，请重新核对";
  }
  if (!d.id && item.fdeSnapshot) {
    const loop = space.loops?.find((row) => row.id === item.fdeSnapshot.loopId && !row.deletedAt);
    if (!loop) return "来源问题闭环已不可用";
    for (const e of item.fdeSnapshot.evidence) {
      if (!loop.evidence.some((row) => row.id === e.id)) return "诊断引用已移除";
      if (!d.grants.some((g) => g.doc === e.sourceDocId && g.revision === e.sourceRevision))
        return "请核对并授权诊断引用的原稿版本";
    }
  }
  return "";
}

export function delegationReason(space, item, d = item.delegation) {
  if (d.id && !unresolved(item)) return "事项已结束";
  if (d.id && item.owner === d.assistant) return "审查助手已成为负责人，请重新选择独立审查人";
  if (!d.id && (!unresolved(item) || item.task || item.owner !== d.assistant)) return "事项状态、负责人或关联会话已变更";
  if (d.actor !== "owner" && !space.members?.some((m) => m.id === d.actor && ["admin", "member"].includes(m.role)))
    return "发起人已失去执行权限";
  const room = space.channels.find((r) => r.id === item.channel);
  const source = room?.messages.find((m) => m.id === item.message);
  if (!actorCanSee(room, d.actor, room?.privateOwner) || !actorCanSee(item, d.actor, room?.privateOwner) ||
      !actorCanSee(source, d.actor, room?.privateOwner) || source.withdrawn) return "来源消息不可用";
  if (!space.assistants.some((a) => a.id === d.assistant)) return "执行助手不可用";
  if (d.held) return "储备中，等待放行";
  if (d.after) {
    const prior = space.items.find((i) => i.id === d.after);
    if (!actorCanSee(prior, d.actor, room.privateOwner) || prior.channel !== room.id) return "前置事项不可访问";
    if (prior.status === "canceled") return "前置事项已取消";
    if (prior.status !== "done") return "等待前置事项 T-" + prior.seq;
  }
  return grantProblem(space, item, d);
}

export function delegateCommand(space, op, p) {
  const item = space.items?.find((i) => i.id === p.id);
  const actor = p.actorId || "owner";
  const room = space.channels.find((r) => r.id === item?.channel);
  if (!room || !actorCanSee(room, actor, room.privateOwner) || !actorCanSee(item, actor, room.privateOwner))
    throw Error("事项不可访问");
  if (p.expectedRevision !== undefined && p.expectedRevision !== item.revision) throw Error("事项已被更新，请重新打开");
  if (op === "item.decideReview") return decideReview(space, item, room, actor, p);
  const review = op === "item.inviteReviewer";
  const prior = assignmentFor(item, p.reviewId);
  if (!review && op !== "item.delegate") {
    if (prior?.state !== "pending") throw Error("委派已开工或已结束");
    if (actor !== prior.actor && actor !== "owner") throw Error("仅发起人或空间所有者可以修改委派");
    if (op === "item.releaseDelegation") {
      if (p.reviewId || !prior.held) throw Error("仅可放行储备中的主委派");
      delete prior.held;
      prior.reason = delegationReason(space, item, prior);
      reply(space, item, "已放行委派 · " + (prior.reason || "等待宿主开工"));
    } else if (op === "item.revokeEvidence") {
      const grant = prior.grants.find((g) => g.doc === p.doc);
      if (!grant) throw Error("该资料未获授权");
      if (!grant.revoked) {
        grant.revoked = true;
        note(item, "撤回本次委派的一份证据授权", p.actorName);
      }
    } else {
      prior.state = "canceled";
      reply(space, item, prior.id ? "审查邀请已撤销" : "委派已撤销");
    }
    return item.id;
  }
  if (!unresolved(item) || (!review && (item.task || item.delegation?.state === "pending"))) throw Error("事项已委派、已有关联会话或已结束");
  const assistant = space.assistants.find((a) => a.id === p.assistant);
  if (!assistant) throw Error("请选择空间内的执行助手");
  if (review && (typeof p.text !== "string" || !p.text.trim() || p.text.length > 4000)) throw Error("请填写最多 4000 字的审查要求");
  if (review && assistant.id === item.owner) throw Error("请选择负责人以外的审查助手");
  if (review && p.after) throw Error("审查邀请不支持前置事项");
  if (p.after) {
    const previous = space.items.find((i) => i.id === p.after && i.channel === room.id);
    if (!actorCanSee(previous, actor, room.privateOwner) || previous.status === "canceled") throw Error("前置事项不可用");
    const seen = new Set([item.id]);
    let next = previous;
    while (next) {
      if (seen.has(next.id)) throw Error("前置事项不能循环依赖");
      seen.add(next.id);
      next = next.delegation?.state === "pending" && space.items.find((i) => i.id === next.delegation.after);
    }
  }
  if (!Array.isArray(p.docs) || p.docs.length > 100) throw Error("请选择最多 100 份资料");
  const grants = [...new Set(p.docs)].map((id) => {
    const doc = space.docs.find((row) => row.id === id);
    if (!actorCanSee(doc, actor, room.privateOwner)) throw Error("资料不可授权到此话题");
    if ((review || p.revisions) && p.revisions?.[id] !== revision(doc)) throw Error("证据版本已变更，请重新打开委派表单");
    return { doc: id, revision: revision(doc) };
  });
  const d = { state: "pending", actor, actorName: p.actorName || "我", assistant: assistant.id,
    after: p.after || null, grants, reason: "", created: new Date().toISOString() };
  if (!review && p.held === true) d.held = true;
  if (review) Object.assign(d, { id: randomUUID(), text: p.text.trim() });
  if (review && p.diagnostic !== undefined) d.diagnostic = reviewConfig(p.diagnostic);
  if (review && p.mcpBinding) {
    if (!reviewTool(space, p.mcpBinding, assistant.id)?.enabled) throw Error("审查助手未获此 MCP 工具授权");
    d.mcpBinding = p.mcpBinding;
  }
  const problem = grantProblem(space, item, d);
  if (problem) throw Error(problem);
  const primary = !item.message && item.task && space.tasks.find((t) => t.id === item.task && t.channel === room.id);
  const origin = item.message || primary?.origin;
  const source = room.messages.find((m) => m.id === origin);
  if (origin && (!actorCanSee(source, actor, room.privateOwner) || source.withdrawn)) throw Error("来源消息不可用");
  if (source) item.message = source.id;
  else {
    item.message = randomUUID();
    room.messages.push({ id: item.message, at: d.created, author: d.actorName, authorId: actor, body: item.title });
  }
  if (review) {
    (item.reviews ??= []).push(d);
    reply(space, item, "@" + assistant.name + " " + d.text, null, d);
    return d.id;
  }
  item.owner = assistant.id;
  item.delegation = d;
  d.reason = delegationReason(space, item);
  reply(space, item, "已委派给" + assistant.name + " · " + (d.reason || "等待宿主开工"));
  return item.id;
}

export function mayDecideReview(space, item, actor) {
  const assistantOwned = space.assistants.some((a) => a.id === item.owner);
  const human = actor === "owner" || space.members?.some((m) => m.id === actor && ["admin", "member"].includes(m.role));
  const proxy = assistantOwned && item.delegation?.assistant === item.owner && item.delegation.actor === actor;
  return human && (actor === item.owner || ((!item.owner || assistantOwned) && actor === "owner") || proxy);
}

function decideReview(space, item, room, actor, p) {
  if (!mayDecideReview(space, item, actor))
    throw Error("仅事项负责人或代为确认的委派人可以定案");
  if (!unresolved(item) || p.expectedRevision !== item.revision) throw Error("请重新打开待处理事项");
  const origin = room.messages.find((m) => m.id === item.message);
  if (!actorCanSee(origin, actor, room.privateOwner) || origin.withdrawn) throw Error("来源消息不可用");

  const review = item.reviews?.find((r) => r.id === p.reviewId && r.state === "started");
  const task = review && space.tasks.find((t) => t.id === review.task && t.reviewId === review.id &&
    t.delegatedItem === item.id && t.channel === room.id);
  const draft = space.docs.find((d) => d.id === p.draft);
  if (!actorCanSee(task, actor, room.privateOwner) || !actorCanSee(draft, actor, room.privateOwner) ||
      draft.task !== task.id || task.versions[draft.version - 1] !== draft.id)
    throw Error("请选择本次审查的具体交付稿");
  if (!Array.isArray(p.citations) || !p.citations.length || p.citations.length > 100) throw Error("请选择证据原文");
  const seen = new Set();
  const citations = p.citations.map((ref) => {
    const grant = review.grants.find((g) => g.doc === ref?.doc && !g.revoked);
    const source = task.inputs.find((s) => s.id === ref?.doc);
    const live = space.docs.find((d) => d.id === ref?.doc);
    if (!grant || !source || !actorCanSee(live, actor, room.privateOwner)) throw Error("证据不在本次审查授权内");
    if (live.blob?.mime.startsWith("audio/") && !source.original) throw Error("请为录音添加转录后重新审查");
    if (source.original) {
      const { kind, sha, entries } = source.original;
      const entry = Number.isSafeInteger(ref.entry) && entries[ref.entry];
      const key = source.id + ":" + ref.entry;
      if (!entry || seen.has(key) || live.blob?.sha !== sha) throw Error("原件位置无效或重复");
      seen.add(key);
      return { doc: source.id, title: source.title, revision: grant.revision, kind, sha, ...entry };
    }
    const line = ref.line;
    const quote = Number.isSafeInteger(line) && line > 0 && source.body.split(/\r?\n/)[line - 1];
    if (!quote || !quote.trim() || seen.has(source.id + ":" + line)) throw Error("证据原文行无效或重复");
    seen.add(source.id + ":" + line);
    return { doc: source.id, title: source.title, revision: grant.revision, line, quote };
  });
  if (!["adopt", "partial", "retain"].includes(p.outcome)) throw Error("请选择采纳结论");
  const reason = fdeText(p.reason, "定案理由", 4000);
  const loop = item.fdeSnapshot && space.loops?.find((l) => l.id === item.fdeSnapshot.loopId);
  if (item.fdeSnapshot && (!loop || room.privateOwner || item.privateOwner)) throw Error("来源闭环不可用于此定案");
  const previous = loop?.diagnosisDoc || item.decisions?.at(-1)?.after;
  const before = previous ? { version: previous.version, summary: previous.summary } :
    { version: 1, summary: fdeText(p.baseline, "原诊断", 12000) };
  if (p.expectedDiagnosisVersion !== (previous?.version ?? 0)) throw Error("诊断已更新，请重新打开");
  const summary = p.outcome === "retain" ? before.summary : fdeText(p.summary, "定案后诊断", 12000);
  const after = { version: before.version + Number(summary !== before.summary), summary };
  if (loop) reviseDiagnosisSummary(loop, before.version, summary);
  const decision = { id: randomUUID(), reviewId: review.id, task: task.id, draft: draft.id,
    draftVersion: draft.version, assistant: review.assistant, citations, outcome: p.outcome, reason, before, after,
    actor, actorName: actor === "owner" ? "空间所有者" : p.actorName, at: new Date().toISOString() };
  (item.decisions ??= []).push(decision);
  reply(space, item, decision.actorName + "确认诊断 v" + after.version + " · " +
    ({ adopt: "采纳", partial: "部分采纳", retain: "保留原判断" })[p.outcome] + "第 " + draft.version + " 稿审查意见：" + reason, task.id);
  return decision.id;
}

export function reportDelegationBlock(space, item, reason, d = item.delegation) {
  if (d.reason === reason) return;
  d.reason = reason;
  reply(space, item, (d.id ? "审查受阻 · " : "") + reason);
}

export function beginDelegation(space, item, makeTask, reviewId) {
  const d = assignmentFor(item, reviewId);
  if (d?.state !== "pending" || delegationReason(space, item, d)) throw Error("委派开工条件已变更");
  const room = space.channels.find((row) => row.id === item.channel);
  const assistant = space.assistants.find((row) => row.id === d.assistant);
  const title = reviewId ? "审查 T-" + item.seq + " · " + item.title : item.title;
  const prompt = [title, d.text, item.body].filter(Boolean).join("\n\n");
  const t = makeTask(space, room, assistant, prompt.length > 16000 ? title : prompt,
    d.grants.map((g) => g.doc), room.messages.find((m) => m.id === item.message),
    { actorId: d.actor, actorName: d.actorName }, { linkOrigin: !reviewId });
  if (prompt.length > 16000) t.notes.push(...[d.text, item.body].filter(Boolean));
  if (!reviewId && item.fdeSnapshot) {
    const loop = space.loops.find((row) => row.id === item.fdeSnapshot.loopId);
    t.fde = fdeContext(space, loop, item.fdeSnapshot).context;
  }
  // A workspace repository has its own contents beyond this document grant.
  t.repository = null;
  t.delegatedItem = item.id;
  if (reviewId) {
    t.reviewId = reviewId;
    if (d.mcpBinding) t.mcpBinding = d.mcpBinding;
    if (d.diagnostic) Object.assign(t, { diagnostic: { ...d.diagnostic }, engine: "llamacpp", model: d.diagnostic.model, effort: "" });
    t.fieldActions = [];
  } else {
    item.task = t.id;
    item.status = "doing";
  }
  Object.assign(d, { state: "started", task: t.id, reason: "" });
  reply(space, item, assistant.name + (reviewId ? "已开始审查" : "已开始执行"), t.id);
  return t;
}

export function recordReviewDelivery(space, task, author, version) {
  const item = space.items?.find((i) => i.id === task.delegatedItem);
  if (assignmentFor(item, task.reviewId)?.task === task.id)
    note(item, "已提交第 " + version + " 稿审查意见", author);
}

export function reportDelegatedRun(space, task, body) {
  const item = task.delegatedItem && space.items.find((i) => i.id === task.delegatedItem);
  if (item && assignmentFor(item, task.reviewId)?.task === task.id) reply(space, item, body, task.id);
}
