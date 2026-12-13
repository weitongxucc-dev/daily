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

export function traceTaskChange(task, previous) {
  if (previous && previous.status === task.status && previous.epoch === task.epoch) return;
  const oldEpoch = previous?.epoch;
  for (const row of task.trace || []) {
    if (!open(row)) continue;
    if (row.kind === "wait" && task.status === "running" && row.epoch === task.epoch)
      finishTrace(task, row.id, "completed");
    else if (["wait", "approval"].includes(row.kind) && previous?.status === "waiting" && task.status !== "waiting")
      finishTrace(task, row.id, task.status === "queued" ? "completed" : "paused");
    else if (previous?.status === "running" && row.epoch === oldEpoch && task.status !== "running")
      finishTrace(task, row.id, task.status === "failed" ? "failed" : "paused");
  }
  if (task.status === "queued") {
    const epoch = (task.epoch || 0) + 1;
    const retry = ["failed", "paused"].includes(previous?.status);
    const source = retry && task.trace?.findLast(row => row.kind === "model" && row.epoch <= oldEpoch);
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

export function recoverTrace(task) {
  for (const row of task.trace || [])
    if (open(row) && row.kind !== "approval" &&
        (row.kind !== "wait" || task.status === "running")) finishTrace(task, row.id, "paused");
  if (task.trace?.length && task.status === "running")
    tracePoint(task, "control", "宿主重启，执行已暂停");
}

const safeModel = value => typeof value === "string" && /^[a-z0-9][\w./:-]{0,119}$/i.test(value) &&
  !/^(?:[a-z]:[\\/]|sk[-_]|bearer[-_])/i.test(value);
const safeDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
const countKeys = ["input", "output", "cacheRead", "cacheWrite"];
const safeCount = value => Number.isSafeInteger(value) && value >= 0;

export function publicTrace(task, { space, actor, providerVisible }) {
  if (!Array.isArray(task.trace)) return [];
  const docs = new Set(space.docs.filter(doc => !doc.deletedAt).map(doc => doc.id));
  const details = actor.role !== "viewer" && !task.revokedInputs?.length && !task.annotationStale;
  const measurements = new Map((task.usage || []).map(row => [row.epoch, row]));
  const visible = new Set(task.trace.map(row => row.id));
  return task.trace.flatMap(row => {
    if (!kinds.has(row.kind) || !statuses.has(row.status) || !safeDate(row.started)) return [];
    const { id, epoch, seq, kind, status, label, started } = row;
    const mayRead = details && (!row.providerId || providerVisible(row.providerId, row.providerGeneration));
    const event = { id, epoch, seq, kind, status, label, started };
    if (safeDate(row.finished)) event.finished = row.finished;
    if (visible.has(row.parentId)) event.parentId = row.parentId;
    if (!mayRead) return [event];
    for (const key of ["summary", "result", "tool"])
      if (typeof row[key] === "string") event[key] = row[key];
    if (docs.has(row.docId)) event.docId = row.docId;
    if (safeDate(row.firstTextAt)) event.firstTextAt = row.firstTextAt;
    // A model event can reference the canonical measured attempt. It never creates a second meter.
    const usage = row.metered ? measurements.get(epoch) : null;
    if (safeModel(usage?.requestedModel)) event.requestedModel = usage.requestedModel;
    if (safeModel(usage?.reportedModel)) event.reportedModel = usage.reportedModel;
    if (safeCount(usage?.counts?.input) && safeCount(usage.counts.output))
      event.counts = Object.fromEntries(countKeys.filter(key => safeCount(usage.counts[key])).map(key => [key, usage.counts[key]]));
    return [event];
  });
}
