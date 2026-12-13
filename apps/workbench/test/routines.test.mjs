import test from "node:test";
import assert from "node:assert/strict";
import { initial, makeTask, message, runCommand } from "../model.mjs";
import { fireSchedule, previewSchedule, queuedRoutineReason, routineQuotaStop } from "../schedules.mjs";
import { nextCron, parsePlan, resolveScheduleTime } from "../public/schedule-time.js";

const time = Date.parse("2030-01-04T10:00:00.000Z");
const selection = { providerId: "synthetic", engine: "openai", modelId: "deepseek-flash" };

function fixture() {
  const db = initial(), s = db.spaces[0], a = s.assistants[0];
  a.modelSelection = selection;
  const models = {
    validate(_space, actor, ref) { assert.equal(actor, "owner"); assert.deepEqual(ref, selection); },
    bind(_space, actor, ref) { return { ...ref, actorId: actor, generation: "test-generation" }; },
  };
  const runtime = { modelsFor: () => models };
  const input = { space: s.id, assistant: a.id, channel: s.channels[0].id, prompt: "整理合成日程",
    at: new Date(Date.now() + 300000).toISOString(), minutes: 1, timeZone: "Asia/Shanghai",
    maxRuns: 1, missed: "catch-up" };
  const preview = previewSchedule(s, input, models);
  assert.equal(s.schedules.length, 0);
  assert.equal(preview.model, "deepseek-flash");
  assert.equal(preview.timeZone, "Asia/Shanghai");
  const confirm = () => runCommand(db, "schedule.create", { ...input, review: preview.review }, undefined, models, runtime);
  return { db, s, a, models, runtime, input, preview, confirm, fire: (space, job, at) =>
    fireSchedule(space, job, makeTask, { time: at, runtime, post: message }) };
}

test("中文一次、工作日与时区；不猜测含糊要求和夏令时跳变", () => {
  assert.equal(parsePlan("改天整理日程", time), null);
  assert.deepEqual(parsePlan("每个工作日整理日程", time, "UTC"), {
    ambiguous: true, days: "1-5", mode: "periodic", prompt: "整理日程", timeZone: "UTC",
  });
  assert.equal(parsePlan("10 秒后，整理日程", time, "UTC").at, time + 10000);
  const workday = parsePlan("北京时间每个工作日早上 9 点，整理日程", time, "America/New_York");
  assert.equal(workday.timeZone, "Asia/Shanghai");
  assert.equal(nextCron(workday.cron, time, workday.timeZone), Date.parse("2030-01-07T01:00:00Z"));
  assert.equal(parsePlan("UTC 明天下午 3 点，整理日程", time).at, Date.parse("2030-01-05T15:00:00Z"));
  assert.throws(() => resolveScheduleTime("2026-03-08T02:30", "America/New_York"), /不存在/);
  assert.throws(() => resolveScheduleTime("2026-11-01T01:30", "America/New_York"), /两次/);
  const first = nextCron("30 1 * * *", Date.parse("2026-11-01T04:00:00Z"), "America/New_York");
  assert.equal(first, Date.parse("2026-11-01T05:30:00Z"));
  assert.equal(nextCron("30 1 * * *", first, "America/New_York"), Date.parse("2026-11-02T06:30:00Z"));
});

test("宿主重验预览和授权；错过后补跑一次并在序列化恢复后防止重复", () => {
  const { db, s, models, input, preview, confirm, fire } = fixture();
  assert.throws(() => runCommand(db, "schedule.create", { ...input, maxRuns: 3, review: preview.review }, undefined, models), /重新核对/);
  confirm();
  const job = s.schedules[0], due = job.at;
  const task = fire(s, job, due + 120000);
  assert.deepEqual(task.modelSelection, selection);
  assert.equal(task.modelBinding.actorId, "owner");
  assert.equal(job.authorization.used, 1);
  assert.match(job.runs[0].reason, /已补跑一次/);
  assert.ok(s.channels[0].messages.some(row => row.id === task.origin && row.author === "自动化"));
  assert.ok(task.conversationWork);
  assert.deepEqual(s.items || [], []);
  const recovered = JSON.parse(JSON.stringify(s)), persisted = recovered.schedules[0];
  assert.equal(fire(recovered, persisted, due + 180000), null);
  assert.equal(recovered.tasks.length, 1);
  assert.equal(persisted.runs.length, 1);
});

test("跳过、暂停、撤权、排队失效及供应商额度均不再启动", () => {
  const { db, s, runtime, models, input, confirm, fire } = fixture();
  confirm();
  const job = s.schedules[0], due = job.at;
  job.missed = "skip";
  assert.equal(fire(s, job, due + 6000), null);
  assert.match(job.runs[0].reason, /跳过/);
  assert.ok(job.runs[0].origin);
  runCommand(db, "schedule.stop", { space: s.id, id: job.id });
  assert.equal(fire(s, job, job.at), null);
  runCommand(db, "schedule.resume", { space: s.id, id: job.id }, undefined, models, runtime);
  const task = fire(s, job, job.at);
  assert.equal(queuedRoutineReason(s, task, runtime), "");
  routineQuotaStop(s, task, "模型供应商额度不足");
  assert.match(queuedRoutineReason(s, task, runtime), /额度不足/);
  assert.throws(() => runCommand(db, "schedule.resume", { space: s.id, id: job.id }, undefined, models, runtime), /额度不足/);
  runCommand(db, "schedule.revoke", { space: s.id, id: job.id });
  assert.match(queuedRoutineReason(s, task, runtime), /撤回/);
  assert.equal(fire(s, job, job.at + 60000), null);
  assert.equal(runCommand(db, "schedule.run", { space: s.id, id: job.id }, undefined, models, runtime), null);
  assert.equal(s.tasks.length, 1);
  assert.equal(input.maxRuns, 1);
});

test("助手配置变化使原授权失效，重新预览前不使用新模型", () => {
  const { s, a, confirm, fire } = fixture();
  confirm();
  const job = s.schedules[0];
  a.role = "未在原授权中确认的新职责";
  assert.equal(fire(s, job, job.at), null);
  assert.equal(job.active, false);
  assert.match(job.blocked, /助手执行配置已变化/);
  assert.equal(s.tasks.length, 0);
});
