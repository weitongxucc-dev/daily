import { createHash, randomUUID } from "node:crypto";
import { destinationOwner } from "./privacy.mjs";
import { freezeModel } from "./model-selection.mjs";
import { nextCron, resolveScheduleTime, scheduleZone } from "./public/schedule-time.js";
export { nextCron };

const DISCARD_LATE_MS = 5000;
const CATCH_UP_MS = 15 * 60000;
const stamp = time => new Date(time).toISOString();
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function configureSchedule(p, time = Date.now()) {
  const cron = String(p.cron || "").trim();
  if (cron.length > 140) throw new Error("Cron 表达式过长");
  const minutes = Number(p.minutes || 0);
  if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > 525600)
    throw new Error("重复间隔无效");
  if (cron && minutes) throw new Error("Cron 与分钟间隔只能选一个");
  const timeZone = scheduleZone(p.timeZone);
  const at = cron ? nextCron(cron, time, timeZone) : p.wallAt
    ? resolveScheduleTime(p.wallAt, timeZone) : Date.parse(p.at);
  if (!Number.isFinite(at) || at < time - 1000)
    throw new Error("请选择将来时间");
  const condition = p.condition || "always";
  if (!["always", "pending-evidence"].includes(condition)) throw new Error("未知的触发条件");
  const missed = p.missed || "catch-up";
  if (!["catch-up", "skip"].includes(missed)) throw Error("请选择错过时间后的处理方式。");
  return { cron, minutes, at, condition, timeZone, missed };
}

function executionTarget(space, job, actorId) {
  const room = space.channels.find(row => row.id === job.channel);
  const assistant = space.assistants.find(row => row.id === job.assistant);
  if (!room || !assistant) throw Error("原对话或执行助手已不可用。");
  destinationOwner(space, room.id, actorId);
  if (room.assistantId && room.assistantId !== assistant.id)
    throw Error("请选择与这条私信对应的助手。");
  if (room.team && !room.team.assistants.includes(assistant.id))
    throw Error("所选助手已不在这个群聊。");
  return { room, assistant };
}

function engineConfig(space, assistant, actorId, models) {
  const selection = freezeModel(space, assistant, { actorId }, models);
  const { engine, model, effort } = assistant;
  return { engine, model: model || "", effort: effort || "", role: assistant.role || "", selection };
}

export function previewSchedule(space, p, models, time = Date.now()) {
  const actorId = p.actorId || "owner";
  const { room, assistant } = executionTarget(space, p, actorId);
  const plan = configureSchedule(p, time);
  if (plan.at <= time) throw Error("预定时间已经过去，请重新核对。");
  if (typeof p.prompt !== "string" || !p.prompt.trim() || p.prompt.length > 16000)
    throw Error("请填写运行要求，最多 16000 字。");
  const prompt = p.prompt.trim();
  const maxRuns = Number(p.maxRuns ?? (plan.cron || plan.minutes ? 30 : 1));
  if (!Number.isSafeInteger(maxRuns) || maxRuns < 1 || maxRuns > 1000)
    throw Error("授权次数须在 1 至 1000 之间。");
  const config = engineConfig(space, assistant, actorId, models);
  const { selection } = config;
  const catalog = space.modelProviders?.find(row => row.id === selection?.providerId);
  const model = selection?.modelId || config.model || "引擎默认模型";
  const source = catalog?.name || selection?.providerId || config.engine;
  const authConfig = digest(config);
  const prior = space.schedules.find(row => row.id === p.id);
  const review = digest([space.id, p.id || "", actorId, p.providerDevice || null, room.id, assistant.id,
    plan, prompt, maxRuns, authConfig, prior?.authorization?.id, prior?.revoked, prior?.paused, prior?.blocked]);
  return { ...plan, review, maxRuns, authConfig, assistant: assistant.name, destination: room.name,
    scope: room.assistantId ? "本人私信" : room.team ? "仅群聊成员" : "空间频道",
    model, source, effort: selection?.effort || config.effort };
}

export function applyScheduleReview(space, p, models) {
  // Existing callers can retain legacy scheduling semantics. A reviewed grant is
  // mandatory whenever a client supplies the controls for the new workflow.
  if (p.review === undefined && p.maxRuns === undefined && !p.wallAt) return configureSchedule(p);
  const preview = previewSchedule(space, p, models);
  if (p.review !== preview.review) throw Error("计划或助手授权已变化，请重新核对后确认。");
  const { cron, minutes, at, condition, timeZone, missed } = preview;
  return { cron, minutes, at, condition, timeZone, missed, authorization: {
    id: randomUUID(), actorId: p.actorId || "owner", deviceId: p.providerDevice || null,
    config: preview.authConfig, maxRuns: preview.maxRuns, used: 0,
  } };
}

function validateSchedule(space, job, runtime) {
  const auth = job.authorization, actorId = auth?.actorId || job.createdById || "owner";
  const { room, assistant } = executionTarget(space, job, actorId);
  if (job.revoked) throw Error("定时授权已撤回，请编辑并重新确认。");
  if (job.blocked) throw Error(job.blocked);
  if (auth && actorId !== "owner" && !space.members?.some(row => row.id === actorId && row.role === "admin"))
    throw Error("发起人的自动化权限已撤回。");
  if (auth?.deviceId && !runtime?.deviceAllowed?.(space, auth))
    throw Error("发起设备的授权已撤回或过期。");
  const config = engineConfig(space, assistant, actorId, runtime?.modelsFor?.(space, auth || { actorId }));
  if (auth && auth.config !== digest(config)) throw Error("助手执行配置已变化，请编辑并重新授权。");
  return { room, assistant, actorId, selection: config.selection };
}

export function queuedRoutineReason(space, task, runtime, { running = false } = {}) {
  if (!task.scheduleGrant) return "";
  const job = space.schedules.find(row => row.id === task.schedule);
  if (!job || job.authorization?.id !== task.scheduleGrant) return "原定时授权已撤回或更换。";
  if (job.revoked) return "定时授权已撤回，排队的本次执行已停止。";
  if (!running && (job.archived || (!task.scheduleManual && job.paused)))
    return "自动化已暂停，排队的本次执行已停止。";
  try { validateSchedule(space, job, runtime); return ""; }
  catch (error) { return error.message; }
}

export function routineQuotaStop(space, task, reason) {
  const job = space.schedules.find(row => row.id === task.schedule && row.authorization?.id === task.scheduleGrant);
  if (job && task.scheduleGrant) {
    job.active = false;
    job.blocked = reason;
  }
}

export function assertScheduleResume(space, job, runtime) {
  if (!job.authorization) return;
  validateSchedule(space, job, runtime);
  if (job.authorization.used >= job.authorization.maxRuns)
    throw Error("执行次数已用完，请编辑并重新授权。");
}

function recordRun(job, run) {
  job.runs ??= job.lastTask ? [{ task: job.lastTask, at: null, manual: false, note: "" }] : [];
  job.runs.unshift(run);
}

function advanceSchedule(job, time) {
  if (job.cron) job.at = nextCron(job.cron, time, job.timeZone);
  else if (job.minutes) {
    const interval = job.minutes * 60000;
    job.at += (Math.floor((time - job.at) / interval) + 1) * interval;
  } else job.active = false;
}
export function fireSchedule(
  s,
  job,
  makeTask,
  { manual = false, note = "", time = Date.now(), runtime, post } = {},
) {
  const due = job.at;
  const auth = job.authorization;
  const skip = (reason, { room, blocked = false } = {}) => {
    if (blocked) {
      job.blocked = reason;
      job.active = false;
    } else if (!manual) advanceSchedule(job, time);
    const origin = room && post?.(room, "自动化「" + job.prompt.split("\n")[0].slice(0, 84) + "」 · " + reason,
      "自动化", { authorId: auth?.actorId || job.createdById || "owner" });
    recordRun(job, { at: stamp(time), due: stamp(due), manual, state: blocked ? "blocked" : "skipped", reason,
      ...(origin && { channel: room.id, origin: origin.id }) });
    return null;
  };
  if (!manual && (!job.active || due > time)) return null;
  let execution;
  try { execution = validateSchedule(s, job, runtime); }
  catch (error) { return skip(error.message, { blocked: true }); }
  const { room: channel, assistant, actorId, selection } = execution;
  if (auth && auth.used >= auth.maxRuns)
    return skip("本次授权的执行次数已用完，请编辑并重新授权。", { room: channel, blocked: true });
  const delay = time - due;
  const late = !manual && delay > DISCARD_LATE_MS;
  if (late && auth && (job.missed === "skip" || delay > CATCH_UP_MS))
    return skip(job.missed === "skip" ? "已错过触发时间，按授权选择跳过。" : "已错过触发时间超过 15 分钟，按授权选择跳过。", { room: channel });
  let prompt = job.prompt;
  if (job.condition === "pending-evidence") {
    const lines = [];
    let count = 0;
    for (const loop of s.loops || []) {
      if (loop.privateOwner || loop.deletedAt || loop.stage === "closed") continue;
      for (const card of loop.collectionCards || []) {
        if (card.status !== "pending" || card.privateOwner) continue;
        count++;
        if (lines.length < 20) lines.push(loop.title + " · " + (card.title || card.prompt).slice(0, 120));
      }
    }
    job.lastCheck = { at: new Date(time).toISOString(), count };
    if (!count) {
      if (auth) return skip("没有待采集卡，本次跳过。", { room: channel });
      if (!manual) advanceSchedule(job, time);
      return null;
    }
    prompt += "\n\n本次检查发现 " + count + " 张待采集卡（最多列出 20 张）\n" + lines.join("\n");
  }
  const task = makeTask(s, channel, assistant, prompt, [], null, {
    actorName: "自动化", actorId, modelSelection: selection,
  });
  task.schedule = job.id;
  task.conversationWork = true;
  task.tools = [];
  task.fieldActions = [];
  task.repository = null;
  if (auth) {
    ++auth.used;
    task.scheduleGrant = auth.id;
    task.scheduleManual = manual;
    task.memory = "";
    task.lessons = "";
    task.skills = [];
  }
  const reason = late ? "已补跑一次错过的触发，其余已错过的时点不重复派发。" : "";
  if (note) task.notes.push(note);
  recordRun(job, { task: task.id, at: stamp(time), due: stamp(due), manual, note,
    channel: channel.id, origin: task.origin, ...(reason && { reason }) });
  job.lastTask = task.id;
  if (!manual) advanceSchedule(job, time);
  if (auth && auth.used >= auth.maxRuns) job.active = false;
  return task;
}
