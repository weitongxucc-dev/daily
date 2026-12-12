import test from "node:test";
import assert from "node:assert/strict";
import { initial, runCommand, complete } from "../model.mjs";

function fixture() {
  const db = initial(),
    space = db.spaces[0],
    room = space.channels[0];
  const command = (op, params) => runCommand(db, op, { space: space.id, channel: room.id, ...params });
  const doc = command("doc.save", { title: "议程", body: "周四 10 点讨论花园开放日。" });
  const id = command("message.post", { text: "整理周四会议安排", docs: [doc] });
  const lead = space.assistants.find((a) => a.engine === "local").id;
  const reviewer = space.assistants.find((a) => a.id !== lead).id;
  const original = room.messages[0];
  const send = (changes = {}) =>
    command("message.handoff", {
      id,
      expectedRevision: 0,
      assistant: lead,
      profileRevision: 0,
      docs: [],
      draft: null,
      ...changes,
    });
  return { space, room, command, doc, original, lead, reviewer, send };
}

test("无人点名不执行，确认后只交办一次，复核锁定稿件并回原话题", () => {
  const { space, room, doc, original, lead, reviewer, send } = fixture();
  assert.equal(space.tasks.length, 0);
  space.repository = { path: "not-shared" };
  const id = send({ docs: [doc], revisions: { [doc]: 1 } });
  assert.throws(() => send(), /已交办/);
  const task = space.tasks[0];
  assert.equal(task.assistant, lead);
  assert.equal(task.repository, null);
  assert.deepEqual(task.tools, []);
  assert.deepEqual(task.fieldActions, []);
  assert.deepEqual(
    task.inputs.map((x) => x.id),
    [doc],
  );
  complete(space, task, "周四 10 点讨论开放日。");
  const draft = task.versions[0];
  assert.throws(() => send({ draft }), /其他助手/);
  assert.throws(() => send({ draft, assistant: reviewer, docs: [doc] }), /仅分享/);
  send({ draft, assistant: reviewer });
  assert.throws(() => send({ draft, assistant: reviewer }), /已交办/);
  const review = space.tasks[0];
  assert.equal(review.assistant, reviewer);
  assert.deepEqual(
    review.inputs.map((x) => x.id),
    [draft],
  );
  complete(space, review, "时间无误，建议补充地点。");
  assert.equal(original.task, id);
  assert.equal(space.tasks.length, 2);
  assert.ok(room.messages.slice(1).every((m) => m.reply === original.id));
  assert.deepEqual(
    room.messages.filter((m) => m.artifact).map((m) => m.artifact),
    [draft, review.versions[0]],
  );
  assert.equal(space.items?.length || 0, 0);
  complete(space, task, "改为周五。");
  assert.throws(() => send({ draft, assistant: reviewer }), /已变化/);
  task.revokedInputs = [doc];
  assert.throws(() => send({ draft: task.versions[1], assistant: reviewer }), /不可用/);
});

test("频道交办拒绝跨频道、他人、私信和变更后的原件", () => {
  const { space, command, original, doc, send } = fixture();
  const to = command("channel.create", { name: "另一个频道" });
  assert.throws(() => send({ channel: to }), /不存在/);
  assert.throws(() => send({ actorId: "alice" }), /不可用/);
  const dm = space.channels[1];
  const privateId = command("message.send", { channel: dm.id, text: "仅限本人" });
  assert.throws(() => send({ channel: dm.id, id: privateId }), /不可用/);
  const other = command("doc.save", { title: "其他文件", body: "未附上" });
  assert.throws(() => send({ docs: [other], revisions: { [other]: 1 } }), /不属于/);
  const d = space.docs.find((d) => d.id === doc);
  d.revision = 2;
  assert.throws(() => send({ docs: [doc], revisions: { [doc]: 1 } }), /更新/);
  d.privateOwner = "owner";
  assert.throws(() => send({ docs: [doc], revisions: { [doc]: 2 } }), /不属于/);
  assert.throws(() => send({ profileRevision: 1 }), /配置/);
  original.editRevision = 1;
  assert.throws(() => send(), /变化/);
  original.withdrawn = true;
  assert.throws(() => send({ expectedRevision: 1 }), /不可用/);
  assert.equal(space.tasks.length, 0);
});
