import test from "node:test";
import assert from "node:assert/strict";
import { initial, runCommand } from "../model.mjs";
import { publicSpace, authorize } from "../access.mjs";

function fixture(config = {}) {
  const db = initial(),
    s = db.spaces[0],
    room = s.channels[0];
  const run = (op, params = {}, who = "owner") =>
    runCommand(db, op, {
      space: s.id,
      channel: room.id,
      actorId: who,
      actorName: "姓名-" + who,
      ...params,
    });
  const id = run("poll.create", {
    question: "选日期",
    options: ["周一", "周二", "周三"],
    ...config,
  });
  const snap = (who, role = "member") => publicSpace(s, { id: who, role });
  const poll = (who, role) =>
    snap(who, role).channels[0].messages.find((m) => m.id === id).poll;
  return { db, s, room, run, id, snap, poll };
}
test("匿名票在所有客户端只提供合计与本人选择，改选与撤回不重复计数", () => {
  const { s, run, id, poll, snap, room } = fixture({ anonymous: true, max: 2 });
  run("poll.vote", { id, choices: [2, 0] }, "voter-a");
  assert.deepEqual(poll("owner").counts, [1, 0, 1]);
  assert.deepEqual(poll("voter-a").mine, [0, 2]);
  assert.equal(poll("other").counts, undefined);
  run("poll.vote", { id, choices: [1] }, "voter-a");
  run("poll.vote", { id, choices: [1] }, "voter-b");
  for (const [who, role] of [
    ["owner", "owner"],
    ["viewer", "viewer"],
    ["voter-a", "member"],
  ]) {
    const out = snap(who, role);
    assert.equal(out.pollBoxes, undefined);
    assert.equal(JSON.stringify(out).includes("voter-b"), false);
    assert.equal(JSON.stringify(out).includes(s.pollBoxes[id].key), false);
    assert.deepEqual(poll(who, role).counts, [0, 2, 0]);
    assert.equal(poll(who, role).voters, undefined);
  }
  assert.equal(JSON.stringify(s.pollBoxes).includes("voter-a"), false);
  run("poll.vote", { id, choices: [] }, "voter-b");
  assert.equal(poll("owner").turnout, 1);
  assert.throws(
    () => run("poll.vote", { id, choices: [6] }, "voter-a"),
    /无效/,
  );
  const to = s.channels.find((c) => c.id !== room.id);
  run("message.forward", { id, to: to.id });
  assert.equal(to.messages.at(-1).poll, undefined);
  assert.throws(() => run("poll.close", { id }, "voter-a"), /发起人/);
  run("poll.close", { id });
  assert.deepEqual(poll("other").counts, [0, 1, 0]);
  assert.throws(
    () => run("poll.vote", { id, choices: [0] }, "other"),
    /已结束/,
  );
  run("message.withdraw", { id });
  assert.equal(s.pollBoxes[id], undefined);
  assert.equal(poll("owner"), undefined);
  assert.throws(() => run("poll.vote", { id, choices: [1] }), /不存在/);
});

test("实名票显示选项明细，单选不可超额，宿主拒绝过期、锁票及访客写操作", () => {
  const { run, s, id, room, poll } = fixture({
    changeable: false,
    due: new Date(Date.now() + 60000).toISOString(),
  });
  assert.throws(
    () => run("poll.vote", { id, choices: [0, 1] }, "member"),
    /最多选择/,
  );
  run("poll.vote", { id, choices: [1] }, "member");
  assert.deepEqual(poll("owner").voters, [[], ["姓名-member"], []]);
  assert.throws(
    () => run("poll.vote", { id, choices: [] }, "member"),
    /不允许/,
  );
  assert.throws(
    () => run("poll.create", { question: "重复", options: ["A", "a"] }),
    /重复/,
  );
  assert.throws(
    () =>
      run("poll.create", {
        question: "截止",
        options: ["A", "B"],
        due: "2020-01-01",
      }),
    /截止时间/,
  );
  assert.throws(
    () =>
      run("poll.create", {
        channel: s.channels.find((c) => c.assistantId).id,
        question: "私聊",
        options: ["A", "B"],
      }),
    /空间频道/,
  );
  room.messages.find((m) => m.id === id).poll.due = "2020-01-01T00:00:00Z";
  assert.throws(
    () => run("poll.vote", { id, choices: [0] }, "other"),
    /已结束/,
  );
  assert.equal(poll("other").ended, true);
  assert.deepEqual(poll("other").counts, [0, 1, 0]);
  assert.throws(
    () =>
      authorize({ id: "g", space: s.id, role: "viewer" }, "poll.vote", {
        space: s.id,
      }),
    /仅可/,
  );
});
