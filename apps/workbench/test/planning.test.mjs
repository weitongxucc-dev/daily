import assert from "node:assert/strict";
import test from "node:test";
import { beginDelegation, delegationReason } from "../delegation.mjs";
import { complete, initial, makeTask, runCommand } from "../model.mjs";

function fixture() {
  const db = initial(),
    s = db.spaces[0],
    channel = s.channels[0];
  const run = (op, p) =>
    runCommand(db, op, {
      space: s.id,
      actorId: "member-1",
      actorName: "小陆",
      ...p,
    });
  return { db, s, channel, run };
}

test("消息转事项重复操作复用编号，事项校验空间、日期与编辑版本", () => {
  const { db, s, channel, run } = fixture();
  const message = run("message.send", {
    channel: channel.id,
    text: "整理规格",
  });
  const params = {
    channel: channel.id,
    title: "整理规格",
    message,
    due: "2028-02-29",
    labels: ["规格", "规格"],
    priority: "high",
  };
  const id = run("item.create", params),
    i = s.items[0];
  assert.equal(run("item.create", params), id);
  assert.equal(i.seq, 1);
  assert.deepEqual(i.labels, ["规格"]);
  assert.throws(
    () => run("item.update", { ...params, id, due: "2027-02-29" }),
    /日期/,
  );
  assert.throws(
    () => run("item.update", { ...params, id, owner: "wrong-space" }),
    /负责人/,
  );
  assert.throws(
    () => run("item.update", { ...params, id, expectedRevision: 0 }),
    /被更新/,
  );
  run("item.update", {
    ...params,
    id,
    expectedRevision: 1,
    title: "按日期整理",
  });
  run("item.comment", { id, text: "以交付日期排序" });
  assert.equal(i.log.at(-1).author, "小陆");
  assert.equal(i.log.at(-1).type, "comment");
  const other = runCommand(db, "space.create", { name: "第二空间" });
  assert.throws(
    () => runCommand(db, "item.comment", { space: other, id, text: "评论" }),
    /事项/,
  );
  const second = run("item.create", { ...params, message: null });
  assert.equal(s.items.find((x) => x.id === second).seq, 2);
});

test("共用原话题的两个会话分别转为事项，重试复用编号并保留转换时的稿次", () => {
  const { s, channel, run } = fixture();
  const first = makeTask(s, channel, s.assistants[0], "核对 W-17");
  const origin = channel.messages.find((m) => m.id === first.origin);
  const second = makeTask(s, channel, s.assistants[1], "复核 I-01", [], origin);
  complete(s, first, "首响 12 分钟");
  const initialDraft = first.versions[0];
  const tracked = run("item.trackTask", { task: first.id });
  complete(s, first, "补充访谈出处");
  const sibling = run("item.trackTask", { task: second.id });
  assert.notEqual(tracked, sibling);
  const item = s.items.find((row) => row.id === tracked);
  assert.equal(item.owner, first.assistant);
  assert.equal(item.message, origin.id);
  assert.deepEqual(item.sourceSession, { task: first.id, doc: initialDraft, version: 1 });
  run("item.link", { id: tracked, task: null });
  assert.equal(run("item.trackTask", { task: first.id }), tracked);
  assert.equal(s.items.length, 2);
  assert.equal(s.itemSequence, 2);
});

test("储备需由有权人放行，放行后仍须满足前置条件和证据授权", () => {
  const { s, channel, run } = fixture();
  s.members = [{ id: "member-1", role: "member" }];
  const after = run("item.create", { channel: channel.id, title: "核对来源" });
  const id = run("item.create", { channel: channel.id, title: "复核工单" });
  const doc = run("doc.save", { title: "原件", body: "抽样记录" });
  run("item.delegate", { id, assistant: s.assistants[0].id, docs: [doc], held: true, after });
  const item = s.items.find((i) => i.id === id);
  assert.match(delegationReason(s, item), /储备/);
  assert.throws(() => run("item.releaseDelegation", { id, actorId: "another" }), /发起人/);
  assert.throws(() => run("item.releaseDelegation", { id, expectedRevision: 0 }), /已被更新/);
  run("item.revokeEvidence", { id, doc });
  run("item.releaseDelegation", { id, expectedRevision: item.revision });
  assert.match(delegationReason(s, item), /等待前置事项/);
  assert.throws(() => run("item.releaseDelegation", { id }), /仅可放行/);
  run("item.resolve", { id: after });
  assert.match(delegationReason(s, item), /授权已撤回/);
  assert.throws(() => beginDelegation(s, item, makeTask), /开工条件/);
  assert.equal(s.tasks.length, 0);
});

test("委派限本话题受众，拒绝私有证据、陈旧版本、循环依赖和代他人改授权", () => {
  const { s, channel, run } = fixture();
  s.members = [{ id: "member-1", role: "member", name: "小陆" }];
  const a = run("item.create", { channel: channel.id, title: "复核" });
  const b = run("item.create", { channel: channel.id, title: "定案" });
  const assistant = s.assistants[0].id, args = { id: a, assistant, after: b };
  const doc = run("doc.save", { title: "工单样本", body: "原始样本" });
  s.docs[0].privateOwner = "member-1";
  assert.throws(() => run("item.delegate", { ...args, docs: [doc] }), /不可授权/);
  delete s.docs[0].privateOwner;
  assert.throws(() => run("item.delegate", { ...args, docs: [doc], revisions: { [doc]: 0 } }), /版本/);
  s.items.find((i) => i.id === b).privateOwner = "another";
  assert.throws(() => run("item.delegate", { ...args, docs: [] }), /前置事项/);
  delete s.items.find((i) => i.id === b).privateOwner;
  run("item.delegate", { ...args, docs: [doc] });
  assert.throws(() => run("item.delegate", { id: b, assistant, after: a, docs: [] }), /循环/);
  assert.throws(() => run("item.revokeEvidence", { id: a, doc, actorId: "another" }), /发起人/);
  assert.throws(() => run("item.dispatch", { id: a, assistant }), /先撤销/);
  run("item.cancelDelegation", { id: a });
  run("item.resolve", { id: b });
  assert.equal(s.tasks.length, 0);
});

test("独立审查按版本授权，开工前复查撤权与受众，普通评论不派单", () => {
  const { s, channel, run } = fixture();
  s.members = [{ id: "member-1", role: "member", name: "小陆" }];
  const owner = s.assistants[0].id, assistant = s.assistants[1].id;
  const id = run("item.create", { channel: channel.id, title: "抽样复核", owner });
  const item = s.items[0];
  const doc = run("doc.save", { title: "共享样本", body: "工单第 2 行" });
  const p = { id, assistant, text: "核对第 2 行", docs: [doc], revisions: { [doc]: 1 } };
  run("item.comment", { id, text: "知悉" });
  assert.equal(item.reviews, undefined);
  assert.throws(() => run("item.inviteReviewer", { ...p, assistant: owner }), /负责人以外/);
  assert.throws(() => run("item.inviteReviewer", { ...p, revisions: { [doc]: 0 } }), /版本/);
  s.docs[0].privateOwner = "member-1";
  assert.throws(() => run("item.inviteReviewer", p), /不可授权/);
  delete s.docs[0].privateOwner;
  const a = run("item.inviteReviewer", p), b = run("item.inviteReviewer", p);
  run("item.revokeEvidence", { id, reviewId: a, doc });
  assert.match(delegationReason(s, item, item.reviews[0]), /撤回/);
  assert.throws(() => beginDelegation(s, item, makeTask, a), /开工条件/);
  assert.throws(() => run("item.cancelDelegation", { id, reviewId: b, actorId: "stranger" }), /发起人/);
  s.docs[0].revision = 2;
  assert.match(delegationReason(s, item, item.reviews[1]), /版本/);
  s.docs[0].revision = 1;
  const t = beginDelegation(s, item, makeTask, b);
  assert.equal(item.owner, owner);
  assert.equal(item.task, null);
  assert.equal(channel.messages.find((m) => m.id === item.message).task, undefined);
  assert.equal(t.reviewId, b);
  assert.equal(t.repository, null);
  assert.deepEqual(t.fieldActions, []);
  assert.deepEqual(t.inputs.map((d) => d.id), [doc]);
  assert.throws(() => beginDelegation(s, item, makeTask, b), /开工条件/);
});

test("事项状态与实际会话独立流转，分派沿用来源消息，已经结束的事项可重开", () => {
  const { s, channel, run } = fixture();
  const assistant = s.assistants[0].id;
  const message = run("message.send", {
    channel: channel.id,
    text: "准备素材",
  });
  const id = run("item.create", {
    channel: channel.id,
    title: "素材处理",
    body: "整理原图",
    message,
  });
  const task = run("item.dispatch", { id, assistant }),
    i = s.items[0],
    t = s.tasks[0];
  assert.equal(t.id, task);
  assert.equal(t.origin, message);
  assert.equal(i.task, task);
  assert.equal(i.owner, assistant);
  assert.equal(i.status, "doing");
  assert.throws(() => run("item.dispatch", { id, assistant }), /已有会话/);
  run("item.move", { id, status: "review" });
  run("item.resolve", { id });
  assert.equal(i.status, "done");
  assert.equal(t.status, "queued");
  assert.throws(() => run("item.move", { id, status: "doing" }), /重新打开/);
  run("item.reopen", { id });
  run("item.resolve", { id, canceled: true });
  assert.equal(i.status, "canceled");
  run("item.reopen", { id });
  run("item.link", { id, task: "" });
  assert.equal(i.task, null);
  run("item.link", { id, task });
  assert.equal(i.task, task);
  const large = "a".repeat(16000),
    another = run("item.create", {
      channel: channel.id,
      title: "长说明",
      body: large,
    });
  run("item.dispatch", { id: another, assistant });
  assert.equal(s.tasks[0].notes[0], large);
  assert.equal(channel.messages.at(-1).authorId, "member-1");
});
