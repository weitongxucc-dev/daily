import assert from "node:assert/strict";
import test from "node:test";
import { traceSnapshot, traceTotals, traceTree } from "../public/trace-panel.js";

const time = offset => new Date(1000000 + offset).toISOString();
const event = (id, epoch, seq, kind, options = {}) => ({
  id, epoch, seq, kind, status: "completed", started: time(seq), finished: time(seq + 20), ...options,
});
const task = (id, assistant, trace, usage = []) => ({
  id, origin: "topic", teamOrigin: "topic", channel: "group", assistant, trace, usage,
});
const scope = (tasks, extra = {}) => ({
  id: "unit", tasks, assistants: [{ id: "author", name: "写作助手" }, { id: "review", name: "研究助手" }],
  channels: [{ id: "group", messages: [{ id: "topic" }] }], docs: [], ...extra,
});

test("按任务和尝试使用已上报计量，重放同序号以及正文事件不增加模型调用", () => {
  const model = event("model", 1, 1, "model", { responseCount: 2, counts: { input: 75, output: 30, cacheRead: 20 } });
  const author = task("draft", "author", [
    model, { ...model, status: "running" }, model,
    event("model", 2, 3, "model", { counts: { input: 30, output: 10 } }),
    event("fragment", 2, 4, "output"),
  ], [{ epoch: 1, counts: { input: 100, output: 40, cacheRead: 20 } }]);
  const reviewer = task("review", "review", [
    event("model", 1, 2, "model", { counts: { input: 0, output: 20 } }),
    event("tool", 1, 5, "tool"),
  ]);
  const { entries, related } = traceSnapshot(scope([author, reviewer]), { origin: "topic" });
  const totals = traceTotals(entries, related);
  assert.equal(totals.requests, 4);
  assert.equal(totals.engineTurns, 2);
  assert.equal(totals.tools, 1);
  assert.equal(totals.fields.input.value, 130);
  assert.equal(totals.fields.output.value, 70);
  assert.deepEqual(totals.fields.cacheRead, { value: 20, reported: 1, unknown: 2 });
  assert.equal(entries.find(row => row.taskId === "draft" && row.epoch === 1).status, "completed");
});

test("只投影仍可见的正文和任务，既有用量不推导工具或实际调用次数", () => {
  const old = task("draft", "author", [], [{ epoch: "history", counts: { input: 30, output: 8 } }]);
  const restricted = { ...task("hidden", "review", [event("tool", 1, 1, "tool")]), revokedInputs: ["source"] };
  const unrelated = { ...task("another", "review", [event("tool", 1, 1, "tool")]), teamOrigin: "other" };
  const state = scope([old, restricted, unrelated], { docs: [{ id: "kept" }, { id: "deleted", deletedAt: time(1) }] });
  const view = traceSnapshot(state, { origin: "topic" });
  assert.deepEqual(view.entries.map(row => [row.taskId, row.legacy]), [["draft", true]]);
  assert.deepEqual([...view.visibleDocs.keys()], ["kept"]);
  assert.equal(traceTotals(view.entries, view.related).requests, 0);
  assert.equal(traceTotals(view.entries, view.related).fields.input.value, 30);
  assert.equal(traceSnapshot(state, { taskId: "hidden" }), undefined);
  assert.equal(traceSnapshot(scope([old], { channels: [] }), { origin: "topic" }), undefined);
  assert.equal(traceSnapshot(scope([old], { channels: [{ id: "group", messages: [{ id: "topic", withdrawn: true }] }] }),
    { taskId: "draft" }), undefined);
});

test("筛中子调用仍显示父级，折叠后不把子调用移到根层", () => {
  const writer = task("draft", "author", [
    event("root", 1, 1, "model"),
    event("tool", 1, 2, "tool", { parentId: "root", status: "failed" }),
    event("another", 2, 3, "model"),
  ]);
  const { entries } = traceSnapshot(scope([writer]), { origin: "topic" });
  assert.deepEqual(traceTree(entries, [entries[1]]).map(node => [node.row.kind, node.depth, node.expandable]),
    [["model", 0, true], ["tool", 1, false]]);
  assert.deepEqual(traceTree(entries, [entries[1]], new Set([entries[0].id])).map(node => node.row.id),
    [entries[0].id]);
});
