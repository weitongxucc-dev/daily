import test from "node:test";
import assert from "node:assert/strict";
import { initial, runCommand } from "../model.mjs";
import { configureSchedule, nextCron } from "../schedules.mjs";

test("本人操作在重启后保留，按发起人和卡片确认且不会重复续跑", () => {
  let db = initial();
  const s = db.spaces[0];
  s.members = [{ id: "m1", name: "复核员", role: "member" }];
  const op = (name, p) => runCommand(db, name, { space: s.id, ...p });
  const id = op("task.create", {
    assistant: s.assistants[0].id,
    channel: s.channels[0].id,
    text: "核对",
    actorId: "m1",
  });
  op("session.handoff", { id, step: "请打开应用并完成人工核对" });
  db = JSON.parse(JSON.stringify(db));
  const t = db.spaces[0].tasks[0],
    question = t.question.id;
  assert.equal(t.status, "waiting");
  assert.equal(t.question.assignee, "m1");
  assert.equal(db.spaces[0].channels[0].messages.at(-1).reply, t.origin);
  assert.throws(
    () => op("task.handback", { id, question, outcome: "done", actorId: "m2" }),
    /发起人/,
  );
  assert.throws(() => op("task.answer", { id, text: "跳过" }), /本人操作/);
  op("task.handback", { id, question, outcome: "done", actorId: "m1" });
  assert.equal(t.status, "queued");
  assert.throws(
    () => op("task.handback", { id, question, outcome: "done" }),
    /已被处理/,
  );
  op("session.handoff", { id, step: "选择第二个文档" });
  assert.notEqual(t.question.id, question);
  op("task.handback", { id, question: t.question.id, outcome: "pause" });
  assert.equal(t.status, "paused");
  op("task.resume", { id });
  assert.equal(t.status, "waiting");
  assert.equal(t.question.kind, "handoff");
});

test("Cron 按宿主时间跨周、闰日和月末执行，支持步长及日/星期择一", () => {
  const local = (y, m, d, h = 0, min = 0) =>
    new Date(y, m - 1, d, h, min).getTime();
  assert.equal(
    nextCron("0 9 * * 1-5", local(2026, 12, 4, 9)),
    local(2026, 12, 7, 9),
  );
  assert.equal(
    nextCron("*/15 9 * * 1,3", local(2026, 12, 7, 9, 14)),
    local(2026, 12, 7, 9, 15),
  );
  assert.equal(
    nextCron("0 8 29 2 *", local(2026, 12, 1)),
    local(2028, 2, 29, 8),
  );
  assert.equal(
    nextCron("0 8 1 * 7", local(2026, 12, 1, 8)),
    local(2026, 12, 6, 8),
  );
  assert.throws(() => nextCron("99 9 * * 1", Date.now()), /范围/);
  assert.throws(() => nextCron("0 8 31 2 *", Date.now()), /没有可执行日期/);
  assert.throws(
    () => configureSchedule({ minutes: 1, cron: "0 * * * *" }),
    /只能选一个/,
  );
});

test("手动执行保留原计划，自动化的暂停、启用、删除保留已生成的会话", () => {
  const state = initial(),
    s = state.spaces[0];
  const cmd = (op, p) => runCommand(state, op, { space: s.id, ...p });
  const params = {
    channel: s.channels[0].id,
    assistant: s.assistants[0].id,
    prompt: "整理排期",
    cron: "0 8 * * 1-5",
  };
  const id = cmd("schedule.create", params),
    job = s.schedules[0],
    due = job.at;
  cmd("schedule.stop", { id });
  const taskId = cmd("schedule.run", { id, note: "临时复核" });
  assert.equal(job.at, due);
  assert.equal(job.active, false);
  assert.equal(s.tasks[0].schedule, id);
  assert.deepEqual(s.tasks[0].notes, ["临时复核"]);
  assert.equal(job.runs[0].manual, true);
  assert.equal(job.runs[0].task, taskId);
  cmd("schedule.edit", { ...params, id, cron: "30 8 * * 1-5" });
  assert.equal(job.runs.length, 1);
  assert.equal(job.active, false);
  cmd("schedule.resume", { id });
  assert.equal(job.active, true);
  cmd("schedule.delete", { id });
  assert.equal(s.schedules.length, 0);
  assert.equal(s.tasks[0].id, taskId);
});
