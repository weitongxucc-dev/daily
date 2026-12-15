const significant = new Set(["tool", "wait", "approval", "error"]);
const ended = new Set(["completed", "failed", "paused", "canceled"]);
const timestamp = value => Date.parse(value || "");
const inEpoch = (task, epoch) => (task.trace || []).filter(event => event.epoch === epoch);
const newest = events => events.reduce((last, event) => !last || event.seq > last.seq ? event : last, null);
const seconds = ms => ms < 1000 ? "不到 1 秒" : Math.floor(ms / 1000) + " 秒";

export function traceKey({ taskId, epoch, origin }) {
  if (taskId) return "task:" + taskId + (Number.isSafeInteger(epoch) ? ":" + epoch : "");
  return origin ? "origin:" + origin : "";
}

export function traceSelection(space, key) {
  const [type, id, attempt, extra] = key.split(":");
  if (!space || !id || extra !== undefined) return null;
  if (type === "origin" && attempt === undefined && space.channels.some(room =>
    room.messages.some(message => message.id === id && message.teamRun && !message.withdrawn && !message.deleted)))
    return { origin: id };
  if (type !== "task") return null;
  const task = space.tasks.find(task => task.id === id);
  if (!task) return null;
  if (attempt === undefined) return { taskId: id };
  if (!/^\d+$/.test(attempt)) return null;
  const epoch = Number(attempt);
  const recorded = epoch === task.epoch || inEpoch(task, epoch).length ||
    task.usage?.some(run => run.epoch === epoch) ||
    space.docs.some(doc => doc.task === id && doc.runEpoch === epoch && !doc.deletedAt);
  return Number.isSafeInteger(epoch) && recorded ? { taskId: id, epoch } : null;
}

export function taskTraceSummary(task, { epoch = task.epoch, completed = false, now = Date.now() } = {}) {
  const events = inEpoch(task, epoch), recent = newest(events);
  const usage = task.usage?.find(row => row.epoch === epoch);
  const delivery = events.filter(e => !e.approvalRef);
  const waits = events.filter(e => e.approvalRef && e.kind === "approval")
    .map(e => timestamp(e.finished) - timestamp(e.started)).filter(n => Number.isFinite(n) && n >= 0);
  const starts = delivery.map(event => timestamp(event.started)).filter(Number.isFinite);
  const finishes = delivery.map(event => timestamp(event.finished)).filter(Number.isFinite);
  const measuredStart = timestamp(usage?.started), measuredEnd = timestamp(usage?.finished);
  if (Number.isFinite(measuredStart)) starts.push(measuredStart);
  if (Number.isFinite(measuredEnd)) finishes.push(measuredEnd);
  const from = starts.length ? Math.min(...starts) : NaN;
  const to = finishes.length ? Math.max(...finishes) : NaN;
  const duration = to - from;
  const calls = events.filter(event => event.kind === "model").length;
  const tools = events.filter(event => event.kind === "tool").sort((a, b) => b.seq - a.seq);
  const known = Boolean(recent || usage);
  if (completed) {
    return {
      label: [duration >= 0 ? "用时 " + seconds(duration) : "", calls ? calls + " 次模型调用" : "",
        ...waits.map(n => "审批等待 " + seconds(n)),
        ...events.filter(e => e.approvalRef && e.kind === "tool" && timestamp(e.finished) >= timestamp(e.started))
          .map(e => "写入 " + seconds(timestamp(e.finished) - timestamp(e.started)))].filter(Boolean).join(" · "),
      show: known && (duration >= 10000 || events.some(event => significant.has(event.kind))),
    };
  }
  const lastAt = recent ? recent.finished || recent.firstTextAt || recent.started : usage?.started;
  const blocked = task.status === "waiting" || task.status === "failed";
  const currentTool = newest(tools.filter(event => event.status === "running"));
  const lastLabel = recent && (recent.kind !== "model" || ended.has(recent.status)) ? recent.label : "";
  const label = task.status === "waiting" ? "等你确认" :
    task.status === "failed" ? "执行中断" :
    task.status === "paused" ? "已暂停" :
    task.status === "queued" ? "已排队" :
    currentTool ? currentTool.label :
    events.some(event => event.firstTextAt) ? "正在回复" : "正在等待回答";
  const waiting = !blocked && task.status === "running" && Number.isFinite(timestamp(lastAt));
  const stale = waiting && !currentTool && now - timestamp(lastAt) >= 10000;
  return {
    label: stale && lastLabel ? lastLabel : label,
    show: known || task.status === "running",
    lastAt: waiting ? lastAt : undefined,
    tools: currentTool ? tools.slice(0, 2) : [],
    streamLabel: task.status === "running" && !currentTool && !stale,
  };
}

export function teamTraceSummary(run, assistant) {
  const remaining = run.budget - run.used;
  const missing = run.steps.filter(s => !s.result && !["running", "waiting", "queued"].includes(s.status)).length;
  const drafts = run.steps.filter(s => s.result).length;
  if (["failed", "budget"].includes(run.status) && remaining <= 0)
    return (drafts ? "已有 " + drafts + " 份稿件" : "尚未交稿") + " · " + run.used + " 次执行机会已用完";
  if (run.status === "failed" && remaining < missing)
    return "还剩 " + remaining + " 次，不足以完成余下 " + missing + " 步";
  const waiting = run.steps.filter(step => step.status === "waiting");
  const failed = run.steps.filter(step => step.status === "failed");
  const running = run.steps.filter(step => step.status === "running");
  return [
    waiting.length && waiting.length + " 位助手等你答复",
    failed.length && failed.length + " 步待重试",
    running.length === 1 ? (assistant(running[0].assistant)?.name || "助手") + "正在处理" :
      running.length > 1 && running.length + " 位助手正在处理",
  ].filter(Boolean).join(" · ");
}

export function refreshTraceWaits(root, now = Date.now()) {
  for (const node of root.querySelectorAll("[data-trace-wait]")) {
    const elapsed = now - timestamp(node.dataset.traceWait);
    node.hidden = !Number.isFinite(elapsed) || elapsed < 10000;
    if (!node.hidden) node.textContent = "距上次活动 " + seconds(elapsed);
  }
}
