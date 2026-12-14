import { appearance, portrait } from "../public/bot-portrait.js";
import test from "node:test";
import assert from "node:assert/strict";
import { initial, makeTask, runCommand } from "../model.mjs";
import { applyFdeResponse } from "../host.mjs";
import { authorize, publicSpace } from "../access.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { promptFor } from "../engines.mjs";

test("配置变更有版本、操作者和权限差异；旧客户端保存时保留未传笔记", () => {
  const state = initial(), space = state.spaces[0];
  const settings = { space: space.id, name: "现场核查", role: "核验回执", engine: "codex", actorId: "admin-1" };
  const save = (overrides) => runCommand(state, "assistant.save", { ...settings, ...overrides });
  const id = save({ memory: "核对签收主体", lessons: "按原稿核对", fieldActions: ["collect"],
    expectedRevision: 0, confirmFieldActions: ["collect"] });
  const a = space.assistants.find((a) => a.id === id);
  const original = makeTask(space, space.channels[0], a, "核查回执");
  assert.equal(original.profileRevision, 1);
  assert.match(promptFor(original), /按原稿核对/);
  save({ id, expectedRevision: 1, lessons: "优先核对日期", fieldActions: [] });
  assert.deepEqual(a.profileHistory.at(-1).fields, ["工作经验", "关闭派发现场采集卡"]);
  assert.equal(a.profileHistory.at(-1).actorId, "admin-1");
  assert.throws(() => save({ id, expectedRevision: 1, memory: "覆盖" }), /已更新/);
  save({ id });
  assert.equal(a.profileRevision, 2);
  assert.equal(a.memory, "核对签收主体");
  assert.equal(original.lessons, "按原稿核对");
  assert.equal(makeTask(space, space.channels[0], a, "再次核查").lessons, "优先核对日期");
  assert.throws(() => save({ id, fieldActions: ["unavailable"] }), /权限无效/);
  for (const role of ["viewer", "member"]) assert.throws(() => authorize({ role, space: space.id }, "assistant.save", settings));
});

test("收回权限后旧任务无法写入；新授权只对之后派发的任务生效", () => {
  const state = initial(), space = state.spaces[0], a = space.assistants[0];
  const cmd = (op, p) => runCommand(state, op, { space: space.id, ...p });
  const save = (fieldActions, confirmFieldActions) => cmd("assistant.save", { id: a.id, name: a.name, role: a.role,
    engine: a.engine, fieldActions, confirmFieldActions, expectedRevision: a.profileRevision || 0 });
  const loopId = cmd("loop.create", { title: "签收缺失" }), loop = space.loops.find((l) => l.id === loopId);
  const sourceDocId = cmd("doc.save", { title: "登记表", body: "L1 原始资料" });
  const assign = () => Object.assign(makeTask(space, space.channels[0], a, "取证"), { fde: { loopId } });
  const response = { collect: [{ kind: "interview", title: "补资料", prompt: "核实回执", why: "核对" }],
    graphProposals: [{ kind: "term", title: "回执", evidenceRefs: [{ sourceDocId, location: "L1" }] }] };
  save(["collect", "propose"], ["collect", "propose"]);
  const running = assign();
  save([]);
  assert.match(applyFdeResponse(space, running, response).join(" "), /没有.*权限/);
  assert.equal(loop.collectionCards.length, 0);
  assert.equal(space.pendingProposals.length, 0);
  const restricted = assign();
  save(["propose"], ["propose"]);
  applyFdeResponse(space, restricted, response);
  assert.equal(space.pendingProposals.length, 0);
  applyFdeResponse(space, assign(), response);
  assert.equal(loop.collectionCards.length, 0);
  assert.equal(space.pendingProposals.length, 1);
  assert.equal(space.enterpriseGraph.nodes.length, 0);
});

test("new assistants start with no field actions, and model reset preserves empty, single and legacy grants", () => {
  const state = initial(), space = state.spaces[0];
  assert.ok(space.assistants.every(row => row.fieldActions.length === 0));
  const setup = { space: space.id, name: "课题助手", role: "整理课堂记录", engine: "claude" };
  const save = overrides => runCommand(state, "assistant.save", { ...setup, ...overrides });
  const id = save({}), profile = space.assistants.find(row => row.id === id);
  assert.deepEqual(profile.fieldActions, []);
  assert.throws(() => save({ id, fieldActions: ["collect"] }), /确认授权/);
  assert.throws(() => save({ id, expectedRevision: 1, fieldActions: ["collect"], confirmFieldActions: ["propose"] }), /确认授权/);
  assert.equal(profile.profileRevision, 1);
  save({ id, modelSelection: null });
  assert.deepEqual(profile.fieldActions, []);
  save({ id, expectedRevision: profile.profileRevision, fieldActions: ["collect"], confirmFieldActions: ["collect"] });
  save({ id, modelSelection: null });
  assert.deepEqual(profile.fieldActions, ["collect"]);
  delete profile.fieldActions;
  save({ id, modelSelection: null });
  assert.deepEqual(profile.fieldActions, ["collect", "propose"]);
});

test("助手动态的数据源按查看者过滤私信会话", () => {
  const state = initial(), space = state.spaces[0], a = space.assistants[0];
  synchronizePrivacy(space);
  const shared = makeTask(space, space.channels[0], a, "公共工作");
  const dm = space.channels.find((c) => c.assistantId === a.id && c.privateOwner === "owner");
  const privateTask = makeTask(space, dm, a, "私信工作");
  synchronizePrivacy(space);
  const tasks = publicSpace(space, { id: "guest", role: "viewer" }).tasks;
  assert.ok(tasks.some((t) => t.id === shared.id));
  assert.ok(!tasks.some((t) => t.id === privateTask.id));
});

test("市场预览与安装后头像一致，旧客户端改名保留头像，非预设值被拒绝", () => {
  for (const id of ["fde-lead", "fde-evidence", "fde-delivery", "fde-review"]) {
    assert.equal(portrait({ id, name: "预览" }), portrait({ marketRole: id, id: "new", name: "已安装" }));
  }
  const state = initial(), space = state.spaces[0];
  const save = change => runCommand(state, "assistant.save", {
    space: space.id, name: "周末策划", role: "整理活动安排", engine: "codex", ...change,
  });
  const look = { shape: "双峰", tone: "墨黑" };
  const id = save(look);
  save({ id, name: "假日策划" });
  assert.throws(() => save({ id, shape: "<div>" }), /头像形状无效/);
  assert.throws(() => save({ id, tone: "url()" }), /头像颜色无效/);
  assert.deepEqual(appearance(space.assistants.find(a => a.id === id)), look);
});
