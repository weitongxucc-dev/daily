import assert from "node:assert/strict";
import test from "node:test";
import { taskTraceSummary, teamTraceSummary, traceKey, traceSelection } from "../public/chat-trace.js";

const at = seconds => new Date(Date.UTC(2026, 11, 13, 1, 0, seconds)).toISOString();
const event = (seq, kind, status, started, finished, label) => ({
  id: String(seq), epoch: 3, seq, kind, status, started: at(started), finished: finished == null ? undefined : at(finished), label,
});

test("旧稿、用量、当前尝试和群原话题分别定位，失去可见目标时不产生面板参数", () => {
  const space = {
    tasks: [{ id: "task-id", epoch: 5, trace: [event(1, "model", "completed", 1, 3)], usage: [{ epoch: 4 }] }],
    docs: [{ task: "task-id", runEpoch: 2 }],
    channels: [{ messages: [{ id: "origin-id", teamRun: {} }] }],
  };
  const key = traceKey({ taskId: "task-id", epoch: 2, origin: "origin-id" });
  assert.deepEqual(traceSelection(space, key), { taskId: "task-id", epoch: 2 });
  for (const epoch of [3, 4, 5]) assert.deepEqual(traceSelection(space, traceKey({ taskId: "task-id", epoch })), { taskId: "task-id", epoch });
  assert.equal(traceSelection(space, "task:task-id:9"), null);
  assert.equal(traceSelection(space, "task:task-id:2:extra"), null);
  assert.deepEqual(traceSelection(space, traceKey({ origin: "origin-id" })), { origin: "origin-id" });
  space.channels[0].messages[0].withdrawn = true;
  space.tasks = [];
  assert.equal(traceSelection(space, "origin:origin-id"), null);
  assert.equal(traceSelection(space, key), null);
});

test("从一次尝试的实际边界计算耗时，区分工具和模型，工具和阻塞优先于等待", () => {
  const trace = [
    event(1, "model", "completed", 1, 16, "完成模型请求"),
    event(2, "tool", "completed", 4, 9, "读取课堂日记"),
    event(3, "output", "completed", 8, 17, "交回观察稿"),
  ];
  const task = { status: "review", epoch: 3, trace,
    usage: [{ epoch: 3, started: at(0), finished: at(17), counts: { input: 12, output: 5 } }] };
  assert.deepEqual(taskTraceSummary(task, { completed: true }), { show: true, label: "用时 17 秒 · 1 次模型调用" });
  assert.deepEqual(taskTraceSummary({ ...task, trace: [], usage: [] }, { completed: true }), { show: false, label: "" });
  const running = { ...task, status: "running", trace: [...trace.slice(0,2), event(4, "tool", "running", 17, undefined, "核对测量")] };
  const summary = taskTraceSummary(running);
  assert.equal(summary.label, "核对测量");
  assert.deepEqual(summary.tools.map(tool => tool.label), ["核对测量", "读取课堂日记"]);
  assert.equal(taskTraceSummary({ ...running, status: "waiting" }).label, "等你确认");
  assert.equal(taskTraceSummary({ ...running, status: "failed" }).label, "执行中断");
  const group = {steps:[{ status:"running", assistant:"writer" },{ status:"waiting" },{ status:"failed" }]};
  assert.equal(teamTraceSummary(group, () => ({name:"写作助手"})), "1 位助手等你答复 · 1 步待重试 · 写作助手正在处理");
});
