import test from "node:test";
import assert from "node:assert/strict";
import { searchWorkspace } from "../public/workspace-search.js";
import { configureSchedule, fireSchedule } from "../schedules.mjs";
import { initial, runCommand, complete } from "../model.mjs";

test("按原稿多行记待办，保留原文位置、重复使用原事项、私人原稿继承归属", () => {
  const db = initial(), space = db.spaces[0], channel = space.channels[0];
  const run = (op, p) => runCommand(db, op, { space: space.id, actorId: "owner", ...p });
  const id = run("task.create", { channel: channel.id, assistant: space.assistants[0].id, text: "现场交接" });
  const task = space.tasks.find((row) => row.id === id);
  complete(space, task, "回访会计\n核对出入库");
  const doc = task.versions[0];
  const params = { doc, lines: [0, 1], version: 1 };
  assert.throws(() => run("item.fromDelivery", { ...params, lines: [0, 99] }), /原文行/);
  assert.equal(space.items?.length || 0, 0);
  const ids = run("item.fromDelivery", params);
  assert.equal(ids.length, 2);
  assert.deepEqual(run("item.fromDelivery", params), ids);
  assert.equal(space.items.find((it) => it.id === ids[1]).sourceDelivery.line, 1);
  complete(space, task, "私人反馈");
  const privateDoc = space.docs.find((row) => row.id === task.versions.at(-1));
  privateDoc.privateOwner = "owner";
  const privateParams = { doc: privateDoc.id, version: privateDoc.version, lines: [0] };
  assert.throws(() => run("item.fromDelivery", { ...privateParams, actorId: "someone-else" }), /访问/);
  const [privateId] = run("item.fromDelivery", privateParams);
  assert.equal(space.items.find((it) => it.id === privateId).privateOwner, "owner");
});

test("批改遇到旧版本或私人事项时保持整批原状，成功后逐项留痕", () => {
  const db = initial(), space = db.spaces[0], channel = space.channels[0].id;
  const run = (op, p) => runCommand(db, op, { space: space.id, actorId: "owner", ...p });
  const selection = ["核对报价", "补交样本"].map((title) => {
    const id = run("item.create", { title, channel });
    return { id, revision: space.items.find((it) => it.id === id).revision };
  });
  const second = space.items.find((it) => it.id === selection[1].id);
  second.privateOwner = "other-member";
  const before = structuredClone(space.items);
  assert.throws(() => run("item.bulkMove", { selection, status: "doing" }), /访问/);
  assert.deepEqual(space.items, before);
  delete second.privateOwner;
  assert.throws(() => run("item.bulkMove", { selection: [selection[0], { ...selection[1], revision: 0 }], status: "doing" }), /更新/);
  assert.equal(space.items.find((it) => it.id === selection[0].id).status, "todo");
  assert.equal(run("item.bulkMove", { selection, status: "doing", owner: "owner" }), 2);
  for (const it of space.items) {
    assert.equal(it.status, "doing");
    assert.equal(it.owner, "owner");
    assert.match(it.log.at(-1).text, /进行中/);
  }
});

test("按 T-编号派单只挂同频道单个可见开放事项，重复提及不覆盖旧关联", () => {
  const db = initial(), space = db.spaces[0], channel = space.channels[0].id;
  const run = (op, p) => runCommand(db, op, { space: space.id, actorId: "owner", ...p });
  const id = run("item.create", { title: "收集单据", channel });
  const item = space.items.find((it) => it.id === id);
  const task = (text, target = channel) => run("task.create", { channel: target, assistant: space.assistants[0].id, text });
  const ref = "T-" + item.seq;
  const otherRoom = run("channel.create", { name: "另一个现场" });
  task(ref, otherRoom);
  task(ref + " 和 T-999");
  assert.ok(!item.task);
  item.privateOwner = "other-member";
  task(ref);
  assert.ok(!item.task);
  delete item.privateOwner;
  const linked = task("请补 " + ref + " 的材料");
  task("再看 " + ref);
  assert.equal(item.task, linked);
});

test("现场关键词能从证据回到对应问题，撤回和删除的内容不会进入搜索", () => {
  const space = {
    loops: [
      { id: "case", title: "审批耗时", evidence: [{ location: "C3", observation: "等待财务复核" }] },
      { id: "gone", title: "财务复核", deletedAt: "today" },
    ],
    channels: [{ id: "room", name: "现场", messages: [
      { id: "hidden", body: "财务复核", withdrawn: true },
      { id: "visible", body: "财务复核" },
    ] }],
  };
  const items = searchWorkspace(space, "财务复核");
  assert.deepEqual(items.map((item) => [item.kind, item.id]), [
    ["问题证据", "case"], ["消息", "room:visible"],
  ]);
  assert.match(items[0].excerpt, /C3/);
  assert.ok(searchWorkspace(space, "").some((item) => item.label === "自动化"));
});

test("有共享待采集卡才运行，无材料则记录检查并推进下次触发", () => {
  const space = { channels: [{ id: "ch" }], assistants: [{ id: "a" }], loops: [] };
  const now = Date.now();
  const job = { id: "job", channel: "ch", assistant: "a", prompt: "汇总需要补的依据",
    condition: "pending-evidence", minutes: 30, active: true, at: now };
  const prompts = [];
  function makeTask(_space, _channel, _assistant, prompt) {
    prompts.push(prompt);
    return { id: "run", notes: [] };
  }
  assert.equal(fireSchedule(space, job, makeTask, { time: now }), null);
  assert.equal(job.lastCheck.count, 0);
  assert.equal(job.at, now + 1800000);
  space.loops = [
    { title: "审批", collectionCards: [{ title: "最近三张单据", status: "pending" }] },
    { title: "已消项", stage: "closed", collectionCards: [{ title: "旧卡", status: "pending" }] },
    { title: "私密", privateOwner: "someone", collectionCards: [{ title: "私信", status: "pending" }] },
  ];
  fireSchedule(space, job, makeTask, { time: now, manual: true });
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /审批 · 最近三张单据/);
  assert.doesNotMatch(prompts[0], /旧卡|私信/);
  assert.equal(job.lastCheck.count, 1);
  assert.equal(job.at, now + 1800000);
  assert.throws(() => configureSchedule({ at: new Date(now + 30000), condition: "unknown" }, now), /未知/);
});
