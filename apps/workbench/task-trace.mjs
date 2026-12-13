const kinds = new Set(["model", "tool", "wait", "approval", "output", "error", "control"]);
const statuses = new Set(["running", "completed", "failed", "paused", "canceled", "waiting"]);
const now = () => new Date().toISOString();
const open = row => row.status === "running" || row.status === "waiting";

export function traceEvent(task, kind, label, { epoch = task.epoch, status = "running", ...details } = {}) {
  const trace = task.trace ??= [];
  const seq = (trace.at(-1)?.seq || 0) + 1;
  const id = task.id + ":" + epoch + ":" + seq;
  trace.push({ id, epoch, seq, kind, status, label, started: now(), ...details });
  return id;
}

export function finishTrace(task, id, status, details = {}) {
  const row = task.trace?.find(entry => entry.id === id);
  if (!row || !open(row)) return false;
  Object.assign(row, details, { status, finished: now() });
  return true;
}

export function tracePoint(task, kind, label, { status = "completed", ...details } = {}) {
  const id = traceEvent(task, kind, label, details);
  finishTrace(task, id, status);
  return id;
}

export function traceFirstText(task, id, at) {
  const row = task.trace?.find(entry => entry.id === id);
  if (row?.status === "running") row.firstTextAt ??= at;
}

export function traceResponseCount(task, id, count) {
  if (!Number.isSafeInteger(count) || count <= 0) return;
  const row = task.trace?.find(entry => entry.id === id && entry.kind === "model");
  if (row?.status === "running" && count > (row.responseCount || 0)) row.responseCount = count;
}

export function traceTaskChange(task, previous, revoked = false) {
  const oldEpoch = previous?.epoch;
  if (previous && previous.status === task.status && oldEpoch === task.epoch) {
    if (task.status === "running") {
      const queued = new Set((previous.followups || []).map(row => row.id));
      for (const row of task.followups || [])
        if (!queued.has(row.id)) tracePoint(task, "control", row.steerEpoch === task.epoch ?
          "引导待引擎确认" : "补充已排入后续轮次");
    }
    return;
  }
  const canceled = task.status === "archived" && ["queued", "running"].includes(previous?.status);
  for (const row of task.trace || []) {
    if (!open(row) || row.approvalRef) continue;
    if (row.kind === "wait" && task.status === "running" && row.epoch === task.epoch)
      finishTrace(task, row.id, "completed");
    else if (["wait", "approval"].includes(row.kind) && previous?.status === "waiting" && task.status !== "waiting")
      finishTrace(task, row.id, task.status === "queued" ? "completed" : "paused");
    else if (previous?.status === "queued" && row.kind === "wait" && ["archived", "paused"].includes(task.status))
      finishTrace(task, row.id, canceled ? "canceled" : "paused");
    else if (previous?.status === "running" && row.epoch === oldEpoch && task.status !== "running")
      finishTrace(task, row.id, canceled ? "canceled" : task.status === "failed" ? "failed" : "paused");
  }
  if (canceled) tracePoint(task, "control", revoked ? "协作授权已撤回" : "协作步骤已取消",
    { epoch: oldEpoch, status: "canceled" });
  if (task.status === "queued") {
    const epoch = (task.epoch || 0) + 1;
    const retry = ["failed", "paused"].includes(previous?.status);
    const last = retry && task.trace?.findLast(row => row.epoch <= oldEpoch &&
      ["model", "tool", "error"].includes(row.kind));
    const source = last && (task.trace.find(row => row.epoch === last.epoch && row.kind === "model") || last);
    traceEvent(task, "wait", retry ? "已重新排队" : "等待执行", {
      epoch, status: "waiting", ...(source && { parentId: source.id }),
    });
  }
  if (task.status === "waiting") {
    const handoff = task.question?.kind === "handoff";
    traceEvent(task, handoff ? "approval" : "wait", handoff ? "等待本人确认操作" : "等待补充信息", {
      epoch: oldEpoch ?? task.epoch, status: "waiting",
    });
  }
}

export function traceReviewWrite(task, write, status) {
  const events = task.trace || [];
  const approval = events.find(row => row.approvalRef === write.id && row.kind === "approval");
  const writing = events.findLast(row => row.approvalRef === write.id && row.kind === "tool" && open(row));
  const details = { approvalRef: write.id, ...(approval && { parentId: approval.id }) };
  switch (status) {
    case "awaiting_approval":
      traceEvent(task, "approval", "等待批准本机复核写入", { ...details, status: "waiting" });
      break;
    case "approved":
      if (!finishTrace(task, approval?.id, "completed"))
        tracePoint(task, "control", "已授权重新核对并写入", details);
      break;
    case "writing":
      traceEvent(task, "tool", "执行已批准的本机复核写入", { ...details, tool: write.tool });
      break;
    case "canceled":
      if (!finishTrace(task, approval?.id, "canceled"))
        tracePoint(task, "control", "已取消复核写入", { ...details, status: "canceled" });
      break;
    case "reconciling":
      tracePoint(task, "control", "正在核对已有本机写入回执", details);
      break;
    case "completed":
      finishTrace(task, writing?.id, "completed");
      tracePoint(task, "output", "已保存本机复核写入证据", {
        ...details, parentId: writing?.id || approval?.id, docId: write.evidence,
      });
      break;
    case "failed":
    case "uncertain":
      finishTrace(task, writing?.id, status === "failed" ? "failed" : "paused");
      tracePoint(task, "error", status === "failed" ? "本机复核写入未完成" : "本机写入结果待核对", {
        ...details, parentId: writing?.id || approval?.id, status: status === "failed" ? "failed" : "paused",
      });
      break;
  }
}

export function recoverTrace(task) {
  const unresolved = task.status === "running" && task.trace?.findLast(row =>
    row.epoch === task.epoch && row.kind === "model" && row.status === "running");
  for (const row of task.trace || [])
    if (open(row) && !row.approvalRef && row.kind !== "approval" &&
        (row.kind !== "wait" || task.status === "running")) finishTrace(task, row.id, "paused");
  if (task.trace?.length && task.status === "running") {
    tracePoint(task, "control", "宿主重启，执行已暂停", unresolved ? {
      parentId: unresolved.id, result: "未收到模型完成回执。重新执行将发起新的模型请求。",
    } : {});
  }
}

const safeModel = value => typeof value === "string" && /^[a-z0-9][\w./:-]{0,119}$/i.test(value) &&
  !/^(?:[a-z]:[\\/]|sk[-_]|bearer[-_])/i.test(value);
const safeDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
const countKeys = ["input", "output", "cacheRead", "cacheWrite"];
const safeCount = value => Number.isSafeInteger(value) && value >= 0;

export function publicTrace(task, { visibleDocs, approvedWrites, actor, providerVisible, teamRevoked }) {
  if (!Array.isArray(task.trace)) return [];
  const details = actor.role !== "viewer" && !task.revokedInputs?.length && !task.annotationStale && !teamRevoked;
  const measurements = new Map((task.usage || []).map(row => [row.epoch, row]));
  const visible = new Set(task.trace.filter(row => !row.approvalRef || approvedWrites.has(row.approvalRef)).map(row => row.id));
  return task.trace.flatMap(row => {
    if (!visible.has(row.id) || !kinds.has(row.kind) || !statuses.has(row.status) || !safeDate(row.started)) return [];
    const { id, epoch, seq, kind, status, label, started } = row;
    const mayRead = details && (!row.providerId || providerVisible(row.providerId, row.providerGeneration));
    const event = { id, epoch, seq, kind, status, label, started };
    if (safeDate(row.finished)) event.finished = row.finished;
    if (visible.has(row.parentId)) event.parentId = row.parentId;
    if (!mayRead) return [event];
    for (const key of ["summary", "result", "tool"])
      if (typeof row[key] === "string") event[key] = row[key];
    if (visibleDocs.has(row.docId)) event.docId = row.docId;
    if (safeDate(row.firstTextAt)) event.firstTextAt = row.firstTextAt;
    if (kind === "model" && safeCount(row.responseCount) && row.responseCount !== 0)
      event.responseCount = row.responseCount;
    // A model event can reference the canonical measured attempt. It never creates a second meter.
    const usage = row.metered ? measurements.get(epoch) : null;
    if (safeModel(usage?.requestedModel)) event.requestedModel = usage.requestedModel;
    if (safeModel(usage?.reportedModel)) event.reportedModel = usage.reportedModel;
    if (safeCount(usage?.counts?.input) && safeCount(usage.counts.output))
      event.counts = Object.fromEntries(countKeys.filter(key => safeCount(usage.counts[key])).map(key => [key, usage.counts[key]]));
    return [event];
  });
}
