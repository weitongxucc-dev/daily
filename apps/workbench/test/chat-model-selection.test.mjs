import assert from "node:assert/strict";
import test from "node:test";
import { advanceFollowup, complete, initial, makeTask, runCommand } from "../model.mjs";
import { modelReference, projectModelCatalog, runSelectedModel } from "../model-selection.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { advanceTeams } from "../team-runs.mjs";
import { modelDisplay, modelPickerScope, modelReferenceFor } from "../public/chat-model-picker.js";
import { teamSignature } from "../public/team-plans.js";

const one = { providerId: "one", engine: "test", modelId: "atlas", effort: "high", source: "credit" };
const two = { providerId: "two", engine: "test", modelId: "atlas" };
const allowed = { validate(_space, actor, ref) {
  assert.equal(actor, "owner");
  if (![one, two].some(choice => JSON.stringify(ref) === JSON.stringify(choice)))
    throw Error("所选模型或费用来源已撤回。");
} };

function setup(models = allowed) {
  const state = initial(), space = state.spaces[0], [research, writer] = space.assistants;
  synchronizePrivacy(space);
  const room = space.channels.find(row => row.assistantId === writer.id);
  const cmd = (op, p = {}) => runCommand(state, op, { space: space.id, ...p }, undefined, models);
  return { state, space, research, writer, room, cmd };
}

test("目录只投影可展示字段，选项与偏好作用域互相独立", () => {
  const catalog = projectModelCatalog([{
    ...one, providerName: "甲", displayName: "同名模型", efforts: ["high"], sources: ["credit"],
    available: true, internalOnly: "不投影这个字段",
  }]);
  assert.equal(Object.hasOwn(catalog[0], "internalOnly"), false);
  assert.deepEqual(modelReferenceFor(catalog[0], "high", "credit"), one);
  assert.equal(modelDisplay(catalog, one).label, "同名模型 · 甲");
  assert.match(modelDisplay(catalog, two).invalid, /不可用/);
  assert.match(modelDisplay(catalog, { ...one, source: "retired" }).invalid, /费用来源/);
  assert.notDeepEqual(modelPickerScope("owner", "A", "D", "topic1"), modelPickerScope("owner", "A", "D", "topic2"));
  assert.notDeepEqual(modelPickerScope("owner", "A", "D"), modelPickerScope("member", "B", "D"));
  assert.throws(() => modelReference({ ...one, extra: true }), /模型选择无效/);
});

test("默认和私信覆盖按出站消息冻结，后续轮次按队列快照执行", () => {
  const { space, writer, room, cmd } = setup();
  cmd("assistant.save", { ...writer, modelSelection: one });
  const id = cmd("message.post", { channel: room.id, text: "请写一封周末活动通知。" });
  const task = space.tasks[0];
  assert.deepEqual(room.messages.find(row => row.id === id).modelSelections, { [writer.id]: one });
  assert.deepEqual(task.modelSelection, one);
  task.status = "running";
  const reply = cmd("message.post", { channel: room.id, reply: id, text: "补充具体场地。", modelSelection: two });
  assert.deepEqual(task.followups[0].modelSelection, two);
  assert.equal(room.messages.find(row => row.id === reply).modelQueueIds[writer.id], task.followups[0].id);
  cmd("assistant.save", { ...writer, modelSelection: null });
  cmd("session.enqueue", { id: task.id, text: "再补一条报名截止时间。" });
  assert.deepEqual(task.modelSelection, one);
  assert.deepEqual(task.followups[0].modelSelection, two);
  complete(space, task, "第一版已完成");
  advanceFollowup(task);
  assert.deepEqual(space.docs.at(0).modelSelection, one);
  assert.deepEqual(task.modelSelection, two);
  complete(space, task, "第二版已完成");
  advanceFollowup(task);
  assert.deepEqual(space.docs.at(0).modelSelection, two);
  assert.equal(task.modelSelection, undefined);
  assert.equal((space.items || []).length, 0);
});

test("群分工冻结已参加助手和总控，后续步骤与失败重试沿用引用", () => {
  const { space, writer, research, cmd } = setup();
  const channel = cmd("team.create", { name: "测试协作群", assistants: [research.id, writer.id], lead: research.id, members: [] });
  const room = space.channels.find(row => row.id === channel);
  const original = cmd("team.confirm", {
    channel, draft: "分头核对再汇总", docs: [], expectedRevision: 0, signature: teamSignature(room),
    leadRevision: 0, primary: research.id, budget: 5, stop: "continue",
    steps: [research, writer].map((bot, index) => ({ assistant: bot.id, instruction: bot.role, profileRevision: 0,
      docs: [], after: index ? research.id : "" })),
    modelSelections: { [research.id]: one, [writer.id]: two },
  });
  const run = room.messages.find(row => row.id === original).teamRun;
  assert.deepEqual(run.steps.map(row => row.modelSelection), [one, two, one]);
  assert.deepEqual(space.tasks[0].modelSelection, one);
  complete(space, space.tasks[0], "先完成核对");
  advanceTeams(space, makeTask);
  const second = space.tasks.find(row => row.teamStep === writer.id);
  assert.deepEqual(second.modelSelection, two);
  second.status = "failed";
  advanceTeams(space, makeTask);
  cmd("team.retry", { channel, id: original, step: writer.id, expectedAttempts: 1 });
  assert.deepEqual(second.modelSelection, two);
  assert.equal(second.origin, original);
});

test("未接入目录、已撤权和失效成本来源都不调用执行器", () => {
  const { space, writer, room, cmd } = setup();
  const messageCount = room.messages.length;
  assert.throws(() => cmd("message.post", { channel: room.id, text: "请写具体文稿。", modelSelection: { ...one, source: "retired" } }), /撤回/);
  assert.equal(room.messages.length, messageCount);
  const task = makeTask(space, room, writer, "本次需要执行", [], undefined, { modelSelection: one, actorId: "removed" });
  let calls = 0;
  const service = { ...allowed, execute: () => calls++ };
  assert.throws(() => runSelectedModel(service, space, task, { signal: new AbortController().signal }), /授权已撤回/);
  assert.throws(() => runSelectedModel(undefined, space, task, {}), /暂时|不可用/);
  assert.equal(calls, 0);
});
