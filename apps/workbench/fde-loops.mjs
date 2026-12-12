import { randomUUID } from "node:crypto";
import { itemCommand } from "./planning.mjs";
import { deliveryPage } from "./public/delivery-pages.js";

export const activeStages = ["intake", "collect", "cocreate", "deliver_verify"];
const cardKinds = ["interview", "recording", "document", "mcp"];
const cardStatuses = ["pending", "fulfilled", "unavailable"];
const decisions = ["pending", "observe", "iterate", "closed"];
const now = () => new Date().toISOString();

export function requireFde(condition, message) {
  if (!condition) throw new Error(message);
}

export function fdeText(value, label, max, optional = false) {
  requireFde(
    typeof value === "string" && value.length <= max && (optional || value.trim()),
    label + "为空或过长",
  );
  return value.trim();
}

export function fdeList(value, label, max = 100) {
  requireFde(Array.isArray(value) && value.length <= max, label + "格式无效或过长");
  return value;
}

export function findFde(rows, id, label) {
  const row = rows?.find((entry) => entry.id === id);
  requireFde(row, label + "不存在");
  return row;
}

export function sharedDoc(space, id) {
  const doc = findFde(space.docs, id, "来源资料");
  requireFde(!doc.privateOwner, "请选择空间共享资料");
  return doc;
}

export function evidenceRef(space, input) {
  return {
    sourceDocId: sharedDoc(space, input?.sourceDocId).id,
    location: fdeText(input?.location, "原文位置", 200),
  };
}

export function initializeLoops(space) {
  space.loops ??= [];
}

function touch(loop) {
  loop.revision++;
  loop.updatedAt = now();
}

function editable(loop) {
  requireFde(!loop.deletedAt, "问题闭环已删除");
  requireFde(loop.stage !== "closed", "请先重开已消项的闭环");
}

function makeCard(input, sourceRunId) {
  requireFde(cardKinds.includes(input?.kind), "采集类别无效");
  return {
    id: randomUUID(),
    kind: input.kind,
    title: fdeText(input.title ?? "", "卡片标题", 120, true),
    prompt: fdeText(input.prompt, "采集要求", 4000),
    why: fdeText(input.why, "采集原因", 2000),
    status: "pending",
    responseText: "",
    attachmentDocIds: [],
    fulfilledAt: null,
    ...(sourceRunId ? { sourceRunId } : {}),
  };
}

export function applyCollectionCards(loop, cards, sourceRunId) {
  editable(loop);
  const created = fdeList(cards, "采集卡", 20).map((card) =>
    makeCard(card, sourceRunId),
  );
  loop.collectionCards.push(...created);
  if (created.length) touch(loop);
  return created.map((card) => card.id);
}

function draftRows(rows, previous, toFields) {
  const ids = new Set();
  return fdeList(rows, "方案条目", 30).map((row) => {
    const id = row?.id ? findFde(previous, row.id, "原方案条目").id : randomUUID();
    requireFde(!ids.has(id), "方案条目重复");
    ids.add(id);
    return { id, ...toFields(row) };
  });
}

function diagnosisUpdate(loop, input) {
  const previous = loop.diagnosisDoc;
  requireFde(input.expectedVersion === previous.version, "方案已更新，请重新打开");
  const options = draftRows(input.options, previous.options, (row) => {
    requireFde(["software", "process"].includes(row.kind), "方案类型无效");
    return {
      kind: row.kind,
      title: fdeText(row.title, "方案名称", 120),
      description: fdeText(row.description ?? "", "方案说明", 4000, true),
    };
  });
  const selectedOptionId = input.selectedOptionId ||
    (Number.isInteger(input.selectedOptionIndex) ? options[input.selectedOptionIndex]?.id : null);
  if (Number.isInteger(input.selectedOptionIndex) && !input.selectedOptionId)
    requireFde(selectedOptionId, "选中方案不存在");
  if (selectedOptionId) findFde(options, selectedOptionId, "选中方案");
  const snapshot = {
    summary: fdeText(input.summary ?? "", "诊断摘要", 12000, true),
    options,
    selectedOptionId: selectedOptionId || null,
    acceptanceMetric: {
      definition: fdeText(input.acceptanceMetric?.definition ?? "", "验收口径", 2000, true),
      baseline: fdeText(input.acceptanceMetric?.baseline ?? "", "业务基线", 2000, true),
      observationWindow: fdeText(input.acceptanceMetric?.observationWindow ?? "", "观察期", 300, true),
    },
    draftIssues: draftRows(input.draftIssues, previous.draftIssues, (row) => ({
      title: fdeText(row.title, "事项标题", 120),
      body: fdeText(row.body ?? "", "事项说明", 16000, true),
    })),
  };
  const { version, ...fields } = previous;
  if (JSON.stringify(fields) !== JSON.stringify(snapshot)) {
    loop.diagnosisDoc = { ...snapshot, version: version + 1 };
    touch(loop);
  }
}

export function reviseDiagnosisSummary(loop, expectedVersion, summary) {
  editable(loop);
  requireFde(loop.diagnosisDoc.version === expectedVersion, "诊断已更新，请重新打开");
  if (summary !== loop.diagnosisDoc.summary) {
    loop.diagnosisDoc = { ...loop.diagnosisDoc, version: expectedVersion + 1, summary };
    touch(loop);
  }
}

function generateIssues(space, loop, input) {
  const diagnosis = loop.diagnosisDoc;
  requireFde(input.expectedVersion === diagnosis.version, "方案已更新，请重新打开");
  requireFde(diagnosis.selectedOptionId && diagnosis.summary, "请先保存诊断并选定方案");
  requireFde(diagnosis.acceptanceMetric.definition && diagnosis.acceptanceMetric.baseline,
    "请先填写验收口径与业务基线");
  requireFde(diagnosis.draftIssues.length, "请先添加待拆事项");
  const channel = findFde(space.channels, input.channel, "事项频道");
  requireFde(!channel.privateOwner, "请选择空间共享频道");
  const option = findFde(diagnosis.options, diagnosis.selectedOptionId, "选中方案");
  const snapshot = {
    loopId: loop.id,
    diagnosisVersion: diagnosis.version,
    summary: diagnosis.summary,
    option: structuredClone(option),
    acceptanceMetric: structuredClone(diagnosis.acceptanceMetric),
    evidence: structuredClone(loop.evidence),
  };
  for (const draft of diagnosis.draftIssues) {
    const alreadyGenerated = space.items?.some((item) =>
      item.fdeSnapshot?.loopId === loop.id &&
      item.fdeSnapshot.diagnosisVersion === diagnosis.version &&
      item.fdeSnapshot.draftIssueId === draft.id,
    );
    if (alreadyGenerated) continue;
    const id = itemCommand(space, "item.create", {
      channel: channel.id,
      actorId: input.actorId,
      actorName: input.actorName,
      title: draft.title,
      body: draft.body,
      owner: space.assistants.find((a) => a.marketRole === "fde-delivery")?.id || "",
    });
    const item = findFde(space.items, id, "事项");
    item.diagnosisVersion = diagnosis.version;
    item.fdeSnapshot = { ...snapshot, draftIssueId: draft.id };
    loop.linkedIssueIds.push(id);
  }
  loop.stage = "deliver_verify";
  touch(loop);
}

function sampleCount(value, label) {
  requireFde(Number.isSafeInteger(value) && value >= 0, label + "须为非负整数");
  return value;
}

function finiteNumber(value, label) {
  requireFde(typeof value === "number" && Number.isFinite(value), label + "须为有效数字");
  return value;
}

function agreeAcceptance(space, loop, input) {
  editable(loop);
  const d = loop.diagnosisDoc;
  requireFde(input.expectedRevision === loop.revision && input.expectedVersion === d.version,
    "方案或闭环已更新，请重新打开");
  requireFde(d.selectedOptionId && d.summary && d.acceptanceMetric.definition && d.acceptanceMetric.baseline,
    "请先选定方案并填写验收口径与业务基线");
  const actor = input.actorId || "owner";
  const previous = loop.acceptancePlan;
  requireFde(!previous || actor === previous.reviewer || actor === "owner", "请原验收人或空间所有者重新约定");
  const reviewer = input.reviewer || actor;
  requireFde(reviewer === "owner" || space.members?.some((m) => m.id === reviewer && m.role !== "viewer"),
    "请选择有编辑权限的验收人");
  requireFde(["quantitative", "qualitative"].includes(input.mode), "请选择验收方式");
  const plan = {
    ...structuredClone(d.acceptanceMetric), mode: input.mode, reviewer,
    diagnosisVersion: d.version, agreedAt: now(), agreedBy: actor,
  };
  if (plan.mode === "quantitative") {
    requireFde(["lte", "gte"].includes(input.comparison), "请选择指标的达标方向");
    plan.comparison = input.comparison;
    plan.targetValue = finiteNumber(input.targetValue, "指标目标值");
    plan.requiredSamples = sampleCount(input.requiredSamples, "约定样本数");
    requireFde(plan.requiredSamples > 0, "定量验收至少需要一个样本");
    const end = Date.parse(input.observeUntil);
    requireFde(typeof input.observeUntil === "string" && Number.isFinite(end), "请填写观察截止时间");
    plan.observeUntil = new Date(end).toISOString();
  }
  (loop.acceptanceHistory ??= []).push(plan);
  loop.acceptancePlan = plan;
  touch(loop);
}

function verify(loop, input) {
  const decision = input.decision;
  requireFde(decisions.includes(decision), "验收决定无效");
  requireFde(input.expectedRevision === loop.revision, "闭环已更新，请重新打开");
  editable(loop);
  const closing = decision === "closed";
  const plan = loop.acceptancePlan;
  if (closing) {
    requireFde(plan, "请在定案后先约定业务验收条件");
    requireFde((input.actorId || "owner") === plan.reviewer, "由约定的验收人签收");
  }
  const record = {
    baseline: fdeText(plan?.baseline ?? input.baseline ?? loop.diagnosisDoc.acceptanceMetric.baseline, "业务基线", 2000, !closing),
    observed: fdeText(input.observed ?? "", "观察结果", 4000, decision !== "closed"),
    sampleCount: sampleCount(input.sampleCount ?? 0, "观察样本数"),
    requiredSamples: plan?.requiredSamples ?? 0,
    clientFeedback: fdeText(input.clientFeedback ?? "", "客户反馈", 4000, true),
    decision,
    decidedBy: input.actorId || "owner",
    decidedAt: now(),
  };
  if (plan) record.plan = structuredClone(plan);
  if (closing) {
    if (plan.mode === "quantitative") {
      requireFde(Date.now() >= Date.parse(plan.observeUntil), "业务观察期尚未结束");
      requireFde(record.sampleCount >= plan.requiredSamples, "样本数尚未达到业务验收口径");
      record.observedValue = finiteNumber(input.observedValue, "实测指标值");
      requireFde(plan.comparison === "lte" ? record.observedValue <= plan.targetValue : record.observedValue >= plan.targetValue,
        "实测指标尚未达标，可记录继续观察或重开迭代");
    } else {
      requireFde(record.clientFeedback, "请记录定性签收意见");
    }
    const evidence = findFde(loop.evidence, input.evidenceId, "验收依据");
    record.evidence = structuredClone(evidence);
  }
  loop.verification = record;
  loop.verificationHistory.push(record);
  if (decision === "closed") loop.stage = "closed";
  if (decision === "iterate") loop.stage = "cocreate";
  touch(loop);
}

export function loopCommand(space, op, input) {
  initializeLoops(space);
  if (op === "loop.create") {
    const loop = {
      id: randomUUID(),
      title: fdeText(input.title, "闭环名称", 120),
      stage: "intake",
      collectionCards: [],
      evidence: [],
      diagnosisDoc: {
        summary: "", options: [], selectedOptionId: null,
        acceptanceMetric: { definition: "", baseline: "", observationWindow: "" },
        draftIssues: [], version: 0,
      },
      linkedIssueIds: [],
      verification: {
        baseline: "", observed: "", sampleCount: 0, requiredSamples: 0,
        clientFeedback: "", decision: "pending", decidedBy: null, decidedAt: null,
      },
      verificationHistory: [],
      intakeMessages: [],
      linkedSessionIds: [],
      revision: 0,
      createdAt: now(),
      updatedAt: now(),
    };
    space.loops.unshift(loop);
    return loop.id;
  }
  const loop = findFde(space.loops.filter((entry) => !entry.deletedAt), input.id, "问题闭环");
  switch (op) {
    case "loop.update":
      loop.title = fdeText(input.title, "闭环名称", 120);
      touch(loop);
      break;
    case "loop.delete":
      loop.deletedAt = now();
      touch(loop);
      break;
    case "loop.stage":
      requireFde(activeStages.includes(input.stage), "业务消项须记录人工验收决定");
      if (loop.stage === "closed") {
        requireFde(input.expectedRevision === loop.revision, "闭环已更新，请重新打开");
        loop.verification = {
          ...loop.verification,
          decision: "iterate",
          decidedBy: input.actorId || "owner",
          decidedAt: now(),
        };
        loop.verificationHistory.push(loop.verification);
      }
      loop.stage = input.stage;
      touch(loop);
      break;
    case "loop.cardAdd":
      return applyCollectionCards(loop, [input])[0];
    case "loop.cardRespond": {
      editable(loop);
      const card = findFde(loop.collectionCards, input.cardId, "采集卡");
      const status = input.status;
      requireFde(cardStatuses.includes(status), "采集状态无效");
      const responseText = fdeText(input.responseText ?? "", "答复", 12000, true);
      const attachmentDocIds = [...new Set(fdeList(input.attachmentDocIds ?? [], "附件", 30))]
        .map((docId) => sharedDoc(space, docId).id);
      requireFde(status !== "fulfilled" || responseText || attachmentDocIds.length, "请填写答复或关联资料");
      const recordings = [];
      for (const docId of attachmentDocIds) {
        const doc = sharedDoc(space, docId);
        if (!doc.blob?.mime?.startsWith("audio/")) continue;
        requireFde(doc.original?.kind === "audio" && doc.original.entries.length &&
          doc.original.sha === doc.blob.sha, "先为录音添加时间戳转录或在本机转写");
        requireFde(input.revisions?.[docId] === doc.revision, "录音转录版本已变化，请重新选择");
        recordings.push({ doc: doc.id, revision: doc.revision, title: doc.title, ...structuredClone(doc.original) });
      }
      Object.assign(card, {
        status, responseText, attachmentDocIds, recordings,
        fulfilledAt: status === "fulfilled" ? now() : null,
      });
      touch(loop);
      return card.id;
    }
    case "loop.evidenceAdd": {
      editable(loop);
      requireFde(["supporting", "contradicting", "limitation"].includes(input.stance), "证据立场无效");
      requireFde(["statement", "record", "unknown"].includes(input.observationType), "观察类型无效");
      const doc = sharedDoc(space, input.sourceDocId);
      let pageFields;
      if (Object.hasOwn(input, "pagePath")) {
        const page = deliveryPage(space, input.task, doc.id, input.sourceRevision, input.pagePath);
        requireFde(page?.shared && !loop.privateOwner, "请选择共享会话中指定稿次的网页");
        requireFde(!input.commentId && input.observationType === "record", "请选择网页验收记录");
        const expected = fdeText(input.expected, "预期结果", 2000);
        const actual = fdeText(input.observation, "实测结果", 8000);
        pageFields = { sourceTaskId: input.task, pagePath: input.pagePath, expected,
          recordedBy: input.actorId || "owner" };
        const existing = loop.evidence.find((e) => e.sourceDocId === doc.id &&
          e.pagePath === input.pagePath && e.recordedBy === pageFields.recordedBy &&
          e.expected === expected && e.observation === actual && e.stance === input.stance);
        if (existing) return existing.id;
      }
      const comment = input.commentId ? findFde(doc.comments || [], input.commentId, "原文批注") : null;
      if (comment) {
        const existing = loop.evidence.find((row) => row.sourceDocId === doc.id && row.sourceCommentId === comment.id);
        if (existing) return existing.id;
      }
      const evidence = {
        id: randomUUID(),
        sourceDocId: doc.id,
        location: pageFields ? "第 " + doc.version + " 稿 · " + input.pagePath :
          comment ? "原文选段 " + (comment.start + 1) + "–" + comment.end : fdeText(input.location, "原文位置", 200),
        sourceRevision: comment?.revision ?? (doc.task ? doc.version : doc.revision || 1),
        ...(comment && { sourceCommentId: comment.id, start: comment.start, end: comment.end, quote: comment.quote }),
        ...pageFields,
        stance: input.stance,
        observationType: input.observationType,
        observation: fdeText(comment?.note ?? input.observation ?? "", "观察记录", 8000, true),
        recordedAt: now(),
      };
      loop.evidence.push(evidence);
      touch(loop);
      return evidence.id;
    }
    case "loop.diagnosisUpdate":
      editable(loop);
      diagnosisUpdate(loop, input);
      break;
    case "loop.generateIssues":
      editable(loop);
      generateIssues(space, loop, input);
      break;
    case "loop.verify":
      verify(loop, input);
      break;
    case "loop.agreeAcceptance":
      agreeAcceptance(space, loop, input);
      break;
    default:
      throw new Error("未知的问题闭环操作");
  }
  return loop.id;
}

export function addLoopIntake(loop, message) {
  editable(loop);
  if (!loop.intakeMessages.some((entry) => entry.source.channel === message.source.channel &&
    entry.source.id === message.source.id)) {
    loop.intakeMessages.push(message);
    touch(loop);
  }
  return loop.id;
}

export function linkLoopSession(loop, sessionId) {
  editable(loop);
  loop.linkedSessionIds.push(sessionId);
  touch(loop);
}

export function fdeContext(space, loop, snapshot) {
  const evidence = snapshot?.evidence || loop.evidence;
  const cards = snapshot ? [] : loop.collectionCards;
  const intake = snapshot ? [] : loop.intakeMessages.filter((entry) => !entry.privateOwner);
  // Recording answers already include the authorized transcript version.
  // Do not additionally send a later, possibly corrected library transcript.
  const frozen = new Set(cards.flatMap(card => (card.recordings || []).map(row => row.doc)));
  const docIds = [...new Set([
    ...evidence.map((entry) => entry.sourceDocId),
    ...cards.flatMap((card) => card.attachmentDocIds),
    ...intake.flatMap((entry) => entry.docIds),
  ])].filter((id) => !frozen.has(id) && space.docs.some((doc) => doc.id === id && !doc.privateOwner));
  return {
    docIds,
    context: {
      loopId: loop.id,
      title: loop.title,
      stage: loop.stage,
      diagnosis: snapshot || loop.diagnosisDoc,
      evidence,
      collectionCards: cards,
      intakeMessages: intake.map(({ source, body }) => ({ source, body })),
    },
  };
}
