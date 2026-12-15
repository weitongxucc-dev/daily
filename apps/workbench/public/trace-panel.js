import { documentTarget } from "./document-target.js";
import { estimate } from "./usage.js";
import { locationLabel } from "./original-evidence.js";

const kinds = { model: "模型", tool: "工具", wait: "等待", approval: "审批", output: "交付", error: "错误", control: "控制" };
const states = { running: "运行中", completed: "完成", failed: "失败", paused: "暂停", canceled: "已取消", waiting: "等待",
  interrupted: "中断" };
const metrics = { input: "输入", output: "输出", cacheRead: "缓存读取", cacheWrite: "缓存写入" };
const active = new Set(["running", "waiting"]);
const number = new Intl.NumberFormat("zh-CN");
const timing = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "medium" });
const text = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const parseTime = value => value ? Date.parse(value) : NaN;
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const countText = value => count(value) ? number.format(value) : "未报告";
const duration = ms => Number.isFinite(ms) && ms >= 0 ? ms < 1000 ? Math.round(ms) + " ms" :
  (ms / 1000).toFixed(1).replace(/\.0$/, "") + " 秒" : "未报告";
const date = value => Number.isFinite(value) ? timing.format(value) : "未报告";
const label = row => row.label || kinds[row.kind] || "记录";
const statusLabel = row => states[row.status] || "未报告";
const key = (...parts) => JSON.stringify(parts);
const failed = row => row.status === "failed" || row.kind === "error";
const isRevoked = task => Boolean(task.revokedInputs?.length);
const summary = (field, value) => '<dt>' + text(field) + '</dt><dd>' + text(value) + '</dd>';
const action = (name, data, value, extra = "") =>
  '<button type="button" data-' + data + '="' + text(value) + '"' + extra + '>' + text(name) + '</button>';

function eventsFor(task, name, plan) {
  const usage = new Map((task.usage || []).map(row => [row.epoch, row]));
  const events = new Map();
  for (const event of task.trace || []) {
    if (!Object.hasOwn(kinds, event.kind) || event.id == null || event.epoch == null) continue;
    const entry = key(event.epoch, event.seq ?? event.id);
    events.set(entry, event);
  }
  const projected = [...events.values()];
  const modeled = new Set(projected.filter(row => row.kind === "model").map(row => row.epoch));
  const localStarts = new Set();
  for (const event of task.events || []) {
    if (event.kind !== "event" || event.body !== "宿主已开始执行 · local" ||
        !event.id || !Number.isSafeInteger(event.runEpoch) || localStarts.has(event.runEpoch)) continue;
    localStarts.add(event.runEpoch);
    projected.push({ id: event.id, epoch: event.runEpoch, kind: "control",
      label: event.body, status: "completed", started: event.at, finished: event.at });
  }
  for (const [epoch, measurement] of usage) {
    if (!modeled.has(epoch)) projected.push({ ...measurement,
      id: "usage", epoch, kind: "model", label: "模型用量记录", legacy: true });
  }
  return projected.map(event => ({
    id: key(task.id, event.epoch, !!event.legacy, event.id),
    parent: event.parentId != null ? key(task.id, event.epoch, false, event.parentId) : "",
    taskId: task.id,
    assistantId: task.assistant,
    assistant: name,
    step: task.teamStep,
    role: task.teamStep === "summary" ? "汇总" : plan && task.teamStep ? (task.teamStep === plan.primary ? "交稿" : "复核") : "",
    epoch: event.epoch,
    seq: event.seq,
    kind: event.kind,
    status: event.status,
    label: event.label,
    started: parseTime(event.started),
    finished: parseTime(event.finished),
    firstTextAt: parseTime(event.firstTextAt),
    summary: event.summary,
    result: event.result,
    tool: event.tool,
    docId: event.docId,
    requestedModel: event.requestedModel,
    reportedModel: event.reportedModel,
    counts: event.counts,
    responseCount: event.responseCount,
    legacy: Boolean(event.legacy),
  }));
}

function visibleOrigin(space, origin, channel) {
  return (space.channels || []).filter(room => !channel || room.id === channel)
    .flatMap(room => room.messages || [])
    .find(message => message.id === origin && !message.withdrawn && !message.deleted);
}

export function traceSnapshot(space, { taskId, origin } = {}) {
  if (!space) return;
  const tasks = space.tasks || [];
  const anchor = taskId && tasks.find(task => task.id === taskId);
  if (taskId && (!anchor || isRevoked(anchor))) return;
  const resolvedOrigin = origin || anchor?.teamOrigin;
  const message = resolvedOrigin && visibleOrigin(space, resolvedOrigin, anchor?.channel);
  if (resolvedOrigin && (!message ||
      (anchor && anchor.origin !== resolvedOrigin && anchor.teamOrigin !== resolvedOrigin))) return;
  if (!anchor && !resolvedOrigin) return;
  const group = resolvedOrigin && !anchor?.annotationReview && !anchor?.writing;
  const related = group ? tasks.filter(task => !isRevoked(task) &&
    (!anchor || task.channel === anchor.channel) && (task.teamOrigin || task.origin) === resolvedOrigin &&
    !task.annotationReview && !task.writing) : [anchor];
  const people = new Map((space.assistants || []).map(person => [person.id, person.name]));
  const entries = related.flatMap(task => eventsFor(task, people.get(task.assistant) || "助手", message?.teamRun));
  entries.sort((a, b) => (a.started || Infinity) - (b.started || Infinity) ||
    (a.taskId === b.taskId ? (a.seq ?? 0) - (b.seq ?? 0) : 0));
  const visibleDocs = new Map((space.docs || []).filter(doc => !doc.deletedAt).map(doc => [doc.id, doc]));
  return { entries, related, people, visibleDocs, grouped: Boolean(group) };
}

function measureEpochs(entries, related) {
  const slots = new Map();
  for (const event of entries) {
    if (event.kind !== "model") continue;
    const id = key(event.taskId, event.epoch);
    if (!slots.has(id)) slots.set(id, { taskId: event.taskId, events: [] });
    slots.get(id).events.push(event);
  }
  for (const task of related) {
    for (const usage of task.usage || []) {
      const slot = slots.get(key(task.id, usage.epoch));
      if (slot) slot.usage = usage;
    }
  }
  return [...slots.values()];
}

export function traceTotals(entries, related) {
  const fields = Object.fromEntries(Object.keys(metrics).map(name => [name, { value: 0, reported: 0, unknown: 0 }]));
  const slots = measureEpochs(entries, related);
  for (const slot of slots) {
    for (const [name, field] of Object.entries(fields)) {
      const measured = slot.usage?.counts?.[name];
      const values = count(measured) ? [measured] : slot.events.map(event => event.counts?.[name]);
      for (const value of values) {
        if (count(value)) {
          field.value += value;
          field.reported++;
        } else field.unknown++;
      }
    }
  }
  const models = entries.filter(row => row.kind === "model" && !row.legacy);
  return { fields, requests: models.reduce((sum, row) => sum + (count(row.responseCount) ? row.responseCount : 1), 0),
    engineTurns: models.filter(row => !count(row.responseCount)).length,
    tools: entries.filter(row => row.kind === "tool").length, hasLegacy: slots.some(slot => slot.events.some(row => row.legacy)) };
}

function stat(field) {
  if (!field.reported) return "未报告";
  return countText(field.value) + (field.unknown ? "（部分已报）" : "");
}

const performer = row => row.assistant + (row.role ? " · " + row.role : "");

function modelNames(row) {
  return [row.requestedModel, row.reportedModel].filter(Boolean);
}

function eventMeasurement(view, row) {
  const models = view.entries.filter(entry => entry.taskId === row.taskId && entry.epoch === row.epoch && entry.kind === "model");
  return models.length === 1 && models[0] === row
    ? view.related.find(task => task.id === row.taskId)?.usage?.find(item => item.epoch === row.epoch) : undefined;
}

function filtered(view, filters) {
  const query = filters.query.trim().toLowerCase();
  return view.entries.filter(row => {
    if ((filters.assistant && row.assistantId !== filters.assistant) ||
        (filters.model && !modelNames(row).includes(filters.model)) ||
        (filters.kind && row.kind !== filters.kind) || (filters.failed && !failed(row))) return false;
    if (!query) return true;
    const documents = traceDocuments(view, row);
    return [performer(row), label(row), row.summary, row.result, row.tool, ...modelNames(row),
      ...documents.flatMap(document => [document.title, ...(document.files || []).map(file => file.path)])]
      .some(value => typeof value === "string" && value.toLowerCase().includes(query));
  });
}

export function traceTree(entries, matches, collapsed = new Set()) {
  const lookup = new Map(entries.map(row => [row.id, row]));
  const parent = new Map();
  for (const row of entries) {
    if (row.parent && row.parent !== row.id && lookup.has(row.parent)) parent.set(row.id, row.parent);
  }
  const included = new Set(matches.map(row => row.id));
  for (const row of matches) {
    const seen = new Set([row.id]);
    for (let id = parent.get(row.id); id && !seen.has(id); id = parent.get(id)) {
      included.add(id);
      seen.add(id);
    }
  }
  const children = new Map();
  for (const row of entries) {
    if (!included.has(row.id)) continue;
    const id = parent.get(row.id);
    if (!children.has(id)) children.set(id, []);
    children.get(id).push(row);
  }
  const output = [], visited = new Set();
  function walk(row, depth, visible) {
    if (visited.has(row.id)) return;
    visited.add(row.id);
    const descendants = children.get(row.id) || [];
    if (visible) output.push({ row, depth, expandable: Boolean(descendants.length) });
    for (const child of descendants) walk(child, depth + 1, visible && !collapsed.has(row.id));
  }
  for (const root of children.get(undefined) || []) walk(root, 0, true);
  for (const row of entries) if (included.has(row.id)) walk(row, 0, true);
  return output;
}

function relatedAttempts(view, row) {
  const onTrack = candidate => (candidate.taskId === row.taskId && candidate.epoch !== row.epoch) ||
    (row.step && row.step === candidate.step && row.taskId !== candidate.taskId) ||
    (row.kind === "tool" && candidate.kind === "tool" && row.tool && row.tool === candidate.tool &&
      (candidate.parent === row.id || row.parent === candidate.id));
  const others = view.entries.filter(onTrack);
  const earlier = others.filter(candidate => failed(candidate) && candidate.started < row.started).at(-1);
  const newer = failed(row) && others.find(candidate => candidate.started > row.started);
  return [earlier, newer];
}

function traceDocuments(view, row) {
  const candidates = new Set(row.docId ? [row.docId] : []);
  if (row.kind === "model" || row.kind === "output") {
    for (const doc of view.visibleDocs.values()) {
      if (doc.task === row.taskId && doc.runEpoch === row.epoch) candidates.add(doc.id);
    }
  }
  return [...candidates].map(id => view.visibleDocs.get(id)).filter(Boolean);
}

function fileRows(view, row) {
  const items = [];
  for (const doc of traceDocuments(view, row)) {
    const indexes = doc.files?.length ? doc.files.map((_, index) => index) : [-1];
    for (const index of indexes) {
      const target = documentTarget(doc, index);
      items.push({ id: doc.id, index, caption: target.path + " · v" + target.revision });
    }
    for (const [offset, cite] of (doc.citations || []).entries()) {
      const cited = view.visibleDocs.get(cite.doc);
      if (!cited || !cite.sha || cited.blob?.sha !== cite.sha || !["audio", "sheet"].includes(cite.kind)) continue;
      const revision = cite.revision ? " · v" + cite.revision : "";
      items.push({ id: cited.id, citation: doc.id + ":" + offset,
        caption: "依据 · " + cited.title + revision + " · " + locationLabel(cite) });
    }
  }
  return [...new Map(items.map(item => [key(item.id, item.index, item.citation), item])).values()];
}

function meterView(view) {
  const totals = traceTotals(view.entries, view.related);
  const hasStructured = view.entries.some(row => !row.legacy);
  const requests = totals.hasLegacy ? countText(totals.requests) + "（结构化记录）" : countText(totals.requests);
  const countingNote = totals.engineTurns ? "未报告响应次数的记录按引擎轮次计" : "按已报告的响应次数计";
  return [
    ["模型计数", hasStructured ? requests : "未报告", countingNote],
    ["工具尝试", hasStructured ? countText(totals.tools) : "未报告"],
    ...Object.keys(metrics).slice(0, 2).map(name => [metrics[name], stat(totals.fields[name])]),
  ].map(([name, value, note]) => '<div' + (note ? ' title="' + text(note) + '"' : "") + '><span>' +
    text(name) + '</span><strong>' + text(value) + '</strong>' + (note && totals.engineTurns ? '<small>含引擎轮次</small>' : '') +
    '</div>').join("");
}

function attemptMeter(view, row) {
  const entries = view.entries.filter(event => event.taskId === row.taskId && event.epoch === row.epoch);
  const related = view.related.filter(task => task.id === row.taskId);
  const measurement = related[0]?.usage?.find(usage => usage.epoch === row.epoch);
  const totals = traceTotals(entries, related);
  const price = measurement && estimate(measurement);
  const cost = Number.isFinite(price) ? measurement.rate.currency + " " +
    price.toLocaleString("zh-CN", { maximumFractionDigits: 8 }) : "未提供估算";
  const attempt = Number.isSafeInteger(row.epoch) ? "第 " + row.epoch + " 轮" : "历史记录";
  return '<h3>本次尝试 · ' + text(performer(row)) + ' · ' + text(attempt) + '</h3>' +
    '<p>已报告输入 ' + text(stat(totals.fields.input)) + ' · 输出 ' + text(stat(totals.fields.output)) +
    ' · 费用估算 ' + text(cost) + ' · 实际扣费未报告</p>';
}

function breakdown(view) {
  const totals = traceTotals(view.entries, view.related);
  if (!view.entries.length) return "";
  const people = new Map(view.entries.map(row => [row.assistantId, row.assistant]));
  const perPerson = [...people].map(([id, name]) => {
    const results = traceTotals(view.entries.filter(row => row.assistantId === id), view.related);
    return '<tr><th scope="row">' + text(name) + '</th>' + [results.requests, results.tools,
      stat(results.fields.input), stat(results.fields.output)].map(value => '<td>' + text(value) + '</td>').join("") + '</tr>';
  }).join("");
  return '<table><thead><tr><th>助手</th><th>模型计数</th><th>工具尝试</th><th>输入</th><th>输出</th></tr></thead><tbody>' +
    perPerson + '</tbody></table><p>已报告缓存读取 ' + text(stat(totals.fields.cacheRead)) + ' · 缓存写入 ' +
    text(stat(totals.fields.cacheWrite)) + '。缓存属于输入，用量以轮次计量为准。' +
    (totals.engineTurns ? '未报告响应次数的记录按引擎轮次计。' : '') +
    (totals.hasLegacy ? '历史用量不补算模型或工具明细。' : '') + '</p>';
}

function timeline(rows, wholeRun, selected, now) {
  const timed = rows.filter(row => Number.isFinite(row.started));
  if (!timed.length) return '<p class="trace-empty">当前没有可定位的起止时间。</p>';
  const recorded = wholeRun.filter(row => Number.isFinite(row.started));
  const endOf = row => Number.isFinite(row.finished) ? Math.max(row.started, row.finished) :
    active.has(row.status) ? Math.max(now, row.started) : row.started;
  const origin = Math.min(...recorded.map(row => row.started));
  const end = Math.max(...recorded.map(endOf));
  const span = Math.max(end - origin, 1);
  const percent = at => Math.max(0, Math.min(100, (at - origin) / span * 100));
  const phaseKeys = { 交稿: "写作", 复核: "复核", 汇总: "汇总" };
  const phaseRank = { 写作: 0, 复核: 1, 汇总: 2 };
  const phaseKey = row => key(row.assistantId, row.step || row.role || "");
  const phases = new Map();
  for (const row of timed) {
    const id = phaseKey(row);
    if (!phases.has(id)) phases.set(id, { assistant: row.assistant, role: phaseKeys[row.role], rows: [] });
    phases.get(id).rows.push(row);
  }
  const lanes = [...phases.entries()].sort(([, a], [, b]) => (phaseRank[a.role] ?? 3) - (phaseRank[b.role] ?? 3));
  const ranges = new Map();
  for (const row of recorded) {
    const id = phaseKey(row);
    const range = ranges.get(id);
    ranges.set(id, [Math.min(range?.[0] ?? Infinity, row.started), Math.max(range?.[1] ?? -Infinity, endOf(row))]);
  }
  const legend = new Map([["model", "模型"], ["wait", "等待"], ["first-text", "首字"], ["output", "交付"], ["other", "其它事件"]]);
  const usedKinds = new Set();

  function plot(row, kind, at, width = 0) {
    const category = legend.has(kind) ? kind : "other";
    usedKinds.add(category);
    const actor = (phaseKeys[row.role] ? phaseKeys[row.role] + " · " : "") + row.assistant;
    const what = kind === "first-text" ? "首字 · " + label(row) + " · 延迟 " + duration(at - row.started) :
      label(row) + " · " + statusLabel(row) + (kind === "model" ? " · " + duration(row.finished - row.started) : "");
    const caption = actor + " · " + what + " · +" + duration(at - origin);
    return '<button type="button" class="trace-plot" data-chart-action="' + text(key(row.id, kind)) + '" data-event="' +
      text(row.id) + '" data-series="' + category + '" data-failed="' + failed(row) + '" data-x="' + percent(at) +
      '" data-width="' + width + '" aria-pressed="' + (row.id === selected) + '" title="' + text(caption) +
      '" aria-label="' + text(caption) + '"></button>';
  }

  const axis = '<div class="trace-axis"><span>阶段</span><div class="trace-ticks"><span>0</span><span>' + text(duration((end - origin) / 2)) +
    '</span><span>' + text(duration(end - origin)) + '</span></div><span>耗时</span></div>';
  const tracks = lanes.map(([id, lane]) => {
    const firstTexts = new Map();
    const buttons = lane.rows.map(row => {
      if (Number.isFinite(row.firstTextAt)) {
        const id = key(row.taskId, row.epoch, row.firstTextAt);
        if (!firstTexts.has(id) || row.kind === "model") firstTexts.set(id, row);
      }
      return plot(row, row.kind, row.started, (endOf(row) - row.started) / span * 100);
    });
    for (const row of firstTexts.values()) buttons.push(plot(row, "first-text", row.firstTextAt));
    const [from, to] = ranges.get(id);
    const elapsed = duration(to - from);
    return '<div class="trace-lane"><div class="trace-phase"><strong>' + text(lane.role || lane.assistant) +
      '</strong>' + (lane.role ? '<span>' + text(lane.assistant) + '</span>' : '') +
      '</div><div class="trace-track">' + buttons.join("") + '</div><span class="trace-elapsed" aria-label="' +
      text((lane.role || lane.assistant) + "耗时 " + elapsed) + '">' + text(elapsed) + '</span></div>';
  }).join("");
  const legendRows = [...legend].filter(([kind]) => usedKinds.has(kind)).map(([kind, name]) =>
    '<span><i data-series="' + kind + '"></i>' + text(name) + '</span>').join("");
  return axis + tracks + '<div class="trace-legend" aria-label="时间轴图例">' + legendRows + '</div>';
}

function eventRows(tree, selected, start, collapsed) {
  return tree.length ? tree.map(({ row, depth, expandable }) => {
    const elapsed = Number.isFinite(start) && Number.isFinite(row.started) ? "+" + duration(row.started - start) : "—";
    return '<div class="trace-event-row" data-depth="' + Math.min(depth, 6) + '">' +
      (expandable ? action(collapsed.has(row.id) ? "▸" : "▾", "fold", row.id,
        ' aria-expanded="' + !collapsed.has(row.id) + '" aria-label="' + (collapsed.has(row.id) ? "展开" : "折叠") + '子调用"')
        : '<span class="trace-indent" aria-hidden="true"></span>') +
      '<button class="trace-event" type="button" data-event="' + text(row.id) + '" aria-pressed="' + (row.id === selected) +
      '"><span class="trace-time">' + text(elapsed) + '</span><span><strong>' + text(label(row)) + '</strong><small>' +
      text(performer(row) + " · " + kinds[row.kind]) + '</small></span><span class="trace-tag' + (failed(row) ? ' trace-error' : '') +
      '">' + text(statusLabel(row)) + '</span></button></div>';
  }).join("") : '<p class="trace-empty">没有匹配记录。</p>';
}

function eventDetails(view, row) {
  const [earlier, newer] = relatedAttempts(view, row);
  const files = fileRows(view, row);
  const model = row.kind === "model";
  const measurement = model && eventMeasurement(view, row);
  const counts = row.counts || measurement?.counts;
  const reportedModel = row.reportedModel || measurement?.reportedModel;
  const source = counts ? (reportedModel ? "供应商／引擎上报" : "引擎用量记录") : "未报告";
  const price = measurement && estimate(measurement);
  const cost = Number.isFinite(price) ? measurement.rate.currency + " " +
    price.toLocaleString("zh-CN", { maximumFractionDigits: 8 }) : "不可估算";
  const data = [summary("执行者", performer(row)), summary("尝试", row.epoch), summary("类别", kinds[row.kind]),
    summary("开始", date(row.started)), summary("结束", date(row.finished)),
    summary("耗时", duration(row.finished - row.started)),
    row.tool && summary("工具", row.tool),
    model && summary("请求模型", row.requestedModel || measurement?.requestedModel || "未报告"),
    model && summary("实际模型", reportedModel || "未报告"),
    (model || Number.isFinite(row.firstTextAt)) && summary("首字延迟", duration(row.firstTextAt - row.started)),
    model && summary("用量来源", source),
    model && counts && summary("用量范围", row.counts ? "本次模型事件" : "本次尝试汇总"),
    model && summary("响应次数", count(row.responseCount) ? countText(row.responseCount) : "未报告（按引擎轮次计）"),
    model && summary("费用估算", cost),
    model && Object.entries(metrics).map(([name, caption]) => summary(caption, countText(counts?.[name]))).join("")];
  return '<div class="trace-detail-head"><h3>' + text(label(row)) + '</h3><span class="trace-tag' +
    (failed(row) ? ' trace-error' : '') + '">' + text(statusLabel(row)) + '</span></div><dl>' +
    data.filter(Boolean).join("") + '</dl>' + (row.summary ? '<h4>公开摘要</h4><p>' + text(row.summary) + '</p>' : '') +
    (row.result ? '<h4>结果</h4><p>' + text(row.result) + '</p>' : '') +
    (files.length ? '<h4>本轮原件与稿件</h4><div class="trace-files">' +
      files.map((file, index) => action(file.caption, "trace-file", index,
        file.citation ? ' data-act="chat.citation" data-id="' + text(file.citation) + '"' : "")).join("") + '</div>' : '') +
    ((earlier || newer) ? '<div class="trace-files">' +
      (earlier ? action("查看之前失败的尝试", "attempt", earlier.id) : "") +
      (newer ? action("查看后续尝试", "attempt", newer.id) : "") + '</div>' : '');
}

function setHTML(element, html) {
  if (element.traceHTML === html) return false;
  element.traceHTML = html;
  element.innerHTML = html;
  return true;
}

let openPanel;

function ensureStyle() {
  if (document.querySelector("#dailyTraceStyle")) return;
  const link = document.createElement("link");
  link.id = "dailyTraceStyle";
  link.rel = "stylesheet";
  link.href = new URL("./trace-panel.css", import.meta.url);
  document.head.append(link);
}

function savedSelection() {
  const selected = window.getSelection();
  const range = selected?.rangeCount ? selected.getRangeAt(0) : null;
  const node = range?.commonAncestorContainer;
  const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  return element?.closest("#readerDock")
    ? { range: range.cloneRange(), start: range.startContainer, end: range.endContainer } : null;
}

export function openTrace({ space, taskId, epoch, origin, focus, openDoc, docId } = {}) {
  const sourceDoc = docId && space?.docs?.find(doc => doc.id === docId && !doc.deletedAt);
  if (docId && (!sourceDoc || (taskId && sourceDoc.task !== taskId))) return;
  taskId ??= sourceDoc?.task;
  epoch ??= sourceDoc?.runEpoch;
  const request = { taskId, origin };
  let view = traceSnapshot(space, request);
  if (!view) return;
  openPanel?.close(false);
  ensureStyle();
  const shell = document.getElementById("shell") || document.body;
  const range = savedSelection();
  const panel = document.createElement("section");
  panel.id = "dailyTrace";
  panel.className = "daily-trace";
  panel.setAttribute("aria-labelledby", "dailyTraceTitle");
  panel.innerHTML = '<header class="trace-head"><h2 id="dailyTraceTitle" tabindex="-1">处理过程</h2>' +
    '<button type="button" data-expand>详细轨迹</button><button type="button" data-close aria-label="关闭处理过程">×</button></header>' +
    '<div class="trace-scroll"><p class="trace-meter-scope"></p><div class="trace-stats" aria-label="本轮用量"></div>' +
    '<section class="trace-chart" aria-label="并行时间线"></section>' +
    '<details class="trace-usage"><summary>各助手用量</summary><div></div></details>' +
    '<section class="trace-attempt-meter" aria-label="本次尝试用量"></section>' +
    '<div class="trace-work"><div class="trace-filter"><label>搜索事件<input type="search" data-filter="query" placeholder="动作、摘要或文件"></label>' +
    '<label>助手<select data-filter="assistant" aria-label="助手"></select></label><label>模型<select data-filter="model" aria-label="模型"></select></label>' +
    '<label>类别<select data-filter="kind" aria-label="类别"><option value="">全部类别</option><option value="tool">工具</option>' +
    '<option value="model">模型</option><option value="wait">等待</option><option value="approval">审批</option>' +
    '<option value="output">交付</option><option value="error">错误</option><option value="control">控制</option></select></label>' +
    '<label class="trace-failed"><input type="checkbox" data-filter="failed">只看失败</label></div>' +
    '<section class="trace-list" aria-label="事件树"></section><section class="trace-detail" aria-label="事件详情"></section></div></div>';
  shell.append(panel);
  shell.classList.add("trace-open");
  const $ = selector => panel.querySelector(selector);
  const filters = { query: "", assistant: "", model: "", kind: "", failed: false };
  const collapsed = new Set();
  const initialEvent = () => (docId ? view.entries.filter(row => row.docId === docId) : []).at(-1) ||
    view.entries.filter(row => (!taskId || row.taskId === taskId) && (epoch == null || String(row.epoch) === String(epoch))).at(-1);
  let waitingForTarget = Boolean(taskId) && !initialEvent();
  let selected = initialEvent()?.id;
  let full = false;
  let closed = false;

  function close(restore = true) {
    if (closed) return;
    closed = true;
    const ownedFocus = panel.contains(document.activeElement);
    window.removeEventListener("daily:trace-update", update);
    window.removeEventListener("keydown", escape, true);
    shell.classList.remove("trace-open");
    panel.remove();
    if (openPanel?.close === close) openPanel = null;
    if (!restore || !ownedFocus) return;
    const trigger = focus?.isConnected ? focus :
      [...shell.querySelectorAll("button[data-act]")].find(element => focus?.dataset &&
        element.dataset.act === focus.dataset.act && element.dataset.id === focus.dataset.id);
    (trigger || shell.querySelector("#threadReply:not([hidden]), #draft:not([hidden])"))?.focus({ preventScroll: true });
    if (range?.start.isConnected && range.end.isConnected) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range.range);
    }
  }

  function selectOptions(field, choices) {
    const select = $('[data-filter="' + field + '"]');
    setHTML(select, '<option value="">全部</option>' + choices.map(([id, name]) =>
      '<option value="' + text(id) + '">' + text(name) + '</option>').join(""));
    if (!choices.some(([id]) => id === filters[field])) filters[field] = "";
    select.value = filters[field];
  }

  function render() {
    const focused = panel.contains(document.activeElement) && document.activeElement;
    const focusData = focused?.dataset;
    const actors = new Map(view.related.map(task => [task.assistant, view.people.get(task.assistant) || "助手"]));
    selectOptions("assistant", [...actors]);
    selectOptions("model", [...new Set(view.entries.flatMap(modelNames))].map(name => [name, name]));
    const scope = view.grouped ? "整组用量 · 本次分工的所有已记录尝试" : "会话用量 · 所有已记录尝试";
    setHTML($(".trace-meter-scope"), scope);
    setHTML($(".trace-stats"), meterView(view));
    setHTML($(".trace-usage > div"), breakdown(view));
    $(".trace-usage").hidden = !view.entries.length;
    const matches = filtered(view, filters);
    const tree = traceTree(view.entries, matches, collapsed);
    if (waitingForTarget) {
      selected = initialEvent()?.id;
      waitingForTarget = !selected;
    }
    const treeIds = new Set(tree.map(entry => entry.row.id));
    const row = !waitingForTarget && (tree.find(entry => entry.row.id === selected)?.row ||
      matches.find(entry => treeIds.has(entry.id)) || tree[0]?.row);
    selected = row?.id;
    const attempt = $(".trace-attempt-meter");
    attempt.hidden = !row;
    setHTML(attempt, row ? attemptMeter(view, row) : "");
    const chart = $(".trace-chart");
    if (setHTML(chart, timeline(tree.map(node => node.row), view.entries, selected, Date.now()))) {
      for (const bar of chart.querySelectorAll("[data-x]")) {
        bar.style.setProperty("--trace-x", Number(bar.dataset.x) + "%");
        bar.style.setProperty("--trace-width", Math.max(Number(bar.dataset.width), 1) + "%");
      }
    }
    const started = view.entries.find(event => Number.isFinite(event.started))?.started;
    setHTML($(".trace-list"), eventRows(tree, selected, started, collapsed));
    setHTML($(".trace-detail"), row ? eventDetails(view, row) :
      '<p class="trace-empty">' + (view.entries.length ? '所选尝试暂无事件，可核对同一话题的其他尝试。' : '这一轮暂无结构化轨迹或已报告用量。') + '</p>');
    if (focused && !focused.isConnected) {
      const data = ["chartAction", "event", "fold", "attempt", "traceFile"].find(name => focusData?.[name] != null);
      const target = data && [...panel.querySelectorAll("button")].find(node => node.dataset[data] === focusData[data] &&
        (data !== "event" || node.classList.contains("trace-event")));
      (target || $("#dailyTraceTitle")).focus({ preventScroll: true });
    }
  }

  function update(event) {
    const next = event.detail?.space;
    if (next?.id !== space.id || !(view = traceSnapshot(next, request))) return close(false);
    render();
  }

  function escape(event) {
    if (event.key !== "Escape" || !panel.contains(document.activeElement)) return;
    event.preventDefault();
    event.stopPropagation();
    if (full) expand();
    else close();
  }

  function expand() {
    full = !full;
    panel.classList.toggle("trace-full", full);
    $("[data-expand]").textContent = full ? "返回右栏" : "详细轨迹";
    panel.setAttribute("role", full ? "dialog" : "region");
    panel.toggleAttribute("aria-modal", full);
    if (full) panel.setAttribute("aria-modal", "true");
  }

  panel.addEventListener("keydown", event => {
    if (!full || event.key !== "Tab") return;
    const tabs = [...panel.querySelectorAll("button,input,select,summary")].filter(control => control.getClientRects().length);
    if (!tabs.length) return;
    const index = tabs.indexOf(document.activeElement);
    if ((!event.shiftKey && index === tabs.length - 1) || (event.shiftKey && index <= 0)) {
      event.preventDefault();
      tabs[event.shiftKey ? tabs.length - 1 : 0].focus();
    }
  });
  panel.addEventListener("input", event => {
    const { filter } = event.target.dataset;
    if (!filter) return;
    waitingForTarget = false;
    filters[filter] = filter === "failed" ? event.target.checked : event.target.value;
    render();
  });
  panel.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-close")) return close();
    if (button.hasAttribute("data-expand")) return expand();
    const data = button.dataset;
    if (data.traceFile != null) {
      const row = view.entries.find(entry => entry.id === selected);
      const file = row && fileRows(view, row)[Number(data.traceFile)];
      if (!file) return event.stopPropagation();
      if (file.citation) {
        // Use the ordinary chat evidence action; it rechecks task access and the original SHA.
        if (full) expand();
        return;
      }
      if (typeof openDoc !== "function") return;
      const reader = document.getElementById("readerDock");
      if (reader?.querySelector(".reader-draft-edit,#copyEditor,#copySource,.document-annotations textarea")) {
        $(".trace-file-notice")?.remove();
        const notice = document.createElement("p");
        notice.className = "trace-file-notice";
        notice.setAttribute("role", "status");
        notice.textContent = "保存或退出当前文档编辑后可打开此稿。";
        $(".trace-detail").append(notice);
        return;
      }
      if (full || window.innerWidth <= 1050) close(false);
      openDoc(file.id, file.index == null ? {} : { fileIndex: file.index });
      return;
    }
    if (data.fold) {
      if (collapsed.delete(data.fold) === false) collapsed.add(data.fold);
    } else if (data.event || data.attempt) {
      waitingForTarget = false;
      selected = data.event || data.attempt;
      if (data.attempt) {
        for (const field of panel.querySelectorAll("[data-filter]")) {
          const name = field.dataset.filter;
          if (name === "failed") field.checked = filters.failed = false;
          else field.value = filters[name] = "";
        }
        collapsed.clear();
      }
    }
    render();
    if (data.attempt) {
      [...panel.querySelectorAll(".trace-event")].find(node => node.dataset.event === selected)?.focus();
    }
  });
  window.addEventListener("keydown", escape, true);
  window.addEventListener("daily:trace-update", update);
  openPanel = { close };
  render();
  $("#dailyTraceTitle").focus({ preventScroll: true });
  return openPanel;
}
