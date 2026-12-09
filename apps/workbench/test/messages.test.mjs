import test from "node:test";
import assert from "node:assert/strict";
import { initial, runCommand } from "../model.mjs";
import {
  readerPrefs,
  inboxEntries,
  unreadCount,
  roomThreads,
  sharedContent,
} from "../public/messages.js";

function fixture() {
  const db = initial(),
    space = db.spaces[0],
    room = space.channels[0];
  room.messages = [
    { id: "1", at: "2026-01-01T00:00:00Z", body: "初稿", author: "我" },
    {
      id: "2",
      at: "2026-01-01T00:01:00Z",
      body: "已完成",
      author: "研究助手",
      reply: "1",
    },
    {
      id: "3",
      at: "2026-01-01T00:02:00Z",
      body: "成本 @小林",
      author: "同事",
      authorId: "alice",
    },
    {
      id: "4",
      at: "2026-01-01T00:03:00Z",
      body: "新增成本",
      author: "同事",
      authorId: "alice",
    },
  ];
  return {
    db,
    space,
    room,
    cmd: (op, p = {}, actorId = "owner") =>
      runCommand(db, op, { space: space.id, channel: room.id, actorId, ...p }),
  };
}
test("每位读者独立的未读游标，乱序请求不覆盖手动标记", () => {
  const { room, cmd } = fixture();
  assert.equal(unreadCount(room, "owner"), 3);
  cmd("mailbox.read", { id: "4", epoch: 0 });
  assert.equal(unreadCount(room, "owner"), 0);
  cmd("mailbox.unread", { id: "3" });
  cmd("mailbox.read", { id: "4", epoch: 0 });
  assert.equal(unreadCount(room, "owner"), 2);
  cmd("mailbox.read", { id: "4", epoch: 1 });
  cmd("mailbox.read", { id: "2", epoch: 1 });
  assert.equal(unreadCount(room, "owner"), 0);
  assert.equal(unreadCount(room, "alice"), 2);
  cmd("mailbox.unread", { id: "1", actorId: "owner" });
  assert.equal(unreadCount(room, "owner"), 4);
});
test("旧记录、收件箱的回复、关键词、单条已读和免打扰", () => {
  const { space, room, cmd } = fixture();
  cmd("mailbox.keywords", { words: ["成本"] });
  const entries = () => inboxEntries(space, "owner", "我");
  assert.deepEqual(
    entries().map((i) => i.message.id),
    ["4", "3", "2"],
  );
  assert.equal(inboxEntries(space, "lin", "小林")[0].why, "提及了你");
  cmd("mailbox.seen", { id: "4", only: true });
  assert.deepEqual(
    entries()
      .filter((i) => i.unseen)
      .map((i) => i.message.id),
    ["3", "2"],
  );
  cmd("mailbox.seen", { id: "3" });
  assert.equal(entries().filter((i) => i.unseen).length, 0);
  cmd("mailbox.pref", { key: "muted", value: true });
  assert.ok(entries().every((i) => i.quiet));
  assert.equal(readerPrefs(room, "alice").muted, undefined);
  assert.throws(() => cmd("mailbox.pref", { key: "__proto__", value: true }));
  assert.throws(() => cmd("mailbox.read", { id: "no-such-message" }));
});
test("置顶、归档与收藏按读者持久化，消息回应按成员合并", () => {
  const { room, cmd } = fixture();
  for (const key of ["pinned", "archived"])
    cmd("mailbox.pref", { key, value: true });
  cmd("mailbox.bookmark", { id: "3", value: true });
  cmd("mailbox.bookmark", { id: "3", value: true });
  const p = readerPrefs(JSON.parse(JSON.stringify(room)), "owner");
  assert.deepEqual(p.saved, ["3"]);
  assert.ok(p.pinned && p.archived);
  for (const actor of ["owner", "alice"])
    cmd("message.react", { id: "3", emoji: "👍", value: true }, actor);
  cmd("message.react", { id: "3", emoji: "👍", value: false });
  assert.deepEqual(room.messages[2].reactions["👍"], ["alice"]);
  cmd("mailbox.pref", { key: "archived", value: false });
  assert.equal(readerPrefs(room, "owner").archived, false);
});
test("话题嵌套关联到原消息，转发保留源位置及资料", () => {
  const { space, room, cmd } = fixture();
  const nested = cmd("message.send", { reply: "2", text: "回复第一稿" });
  const { threads, rootOf } = roomThreads(room);
  assert.equal(rootOf.get(nested), "1");
  assert.deepEqual(
    threads.get("1").map((m) => m.id),
    ["1", "2", nested],
  );
  const doc = cmd("doc.save", { title: "附件", body: "样例" });
  room.messages[1].docs = [doc];
  const to = space.channels[1];
  const id = cmd(
    "message.forward",
    { id: "2", to: to.id, actorName: "小林" },
    "lin",
  );
  const forwarded = to.messages.find((m) => m.id === id);
  assert.equal(forwarded.authorId, "lin");
  assert.deepEqual(forwarded.docs, [doc]);
  assert.deepEqual(forwarded.forward, {
    channel: room.id,
    id: "2",
    author: "研究助手",
  });
  assert.throws(() =>
    cmd("message.forward", { id: "2", to: "other-space-room" }),
  );
});
test("作者编辑和撤回保留任务、回复与旧转发，冲突或身份不符时拒绝操作", () => {
  const { room, space, cmd } = fixture(),
    m = room.messages[0];
  assert.throws(
    () =>
      cmd(
        "message.edit",
        { id: m.id, text: "冒名编辑", actorName: "我" },
        "alice",
      ),
    (e) => e.httpStatus === 403,
  );
  assert.throws(
    () => cmd("message.withdraw", { id: "3" }),
    (e) => e.httpStatus === 403,
  );
  assert.throws(
    () => cmd("message.edit", { id: "2", text: "伪造助手" }),
    (e) => e.httpStatus === 403,
  );
  cmd("message.edit", { id: m.id, expectedRevision: 0, text: "第二稿" });
  assert.ok(m.editedAt);
  assert.equal(m.editRevision, 1);
  assert.throws(
    () => cmd("message.withdraw", { id: m.id, expectedRevision: 0 }),
    /发生变化/,
  );
  cmd("message.resolve", { id: m.id, value: true }, "alice");
  assert.ok(m.resolved);
  const dest = space.channels[1],
    forward = cmd("message.forward", { id: m.id, to: dest.id });
  const task = cmd("task.create", {
    origin: m.id,
    assistant: space.assistants[0].id,
  });
  cmd("message.withdraw", { id: m.id, expectedRevision: 1 });
  assert.equal(m.task, task);
  assert.equal(space.tasks.find((t) => t.id === task).origin, m.id);
  assert.equal(room.messages[1].reply, m.id);
  assert.equal(dest.messages.find((x) => x.id === forward).body, "第二稿");
  assert.ok(m.withdrawn);
  assert.equal(m.body, "已撤回一条消息");
  assert.equal(m.resolved, undefined);
  for (const op of [
    "message.react",
    "message.resolve",
    "message.forward",
    "message.pin",
    "message.edit",
  ])
    assert.throws(
      () => cmd(op, { id: m.id, to: dest.id, value: true }),
      /已经撤回/,
    );
});
test("频道资料按频道和最近来源去重，并在撤回或取消置顶后更新", () => {
  const { room, space, cmd } = fixture();
  space.docs.push(
    { id: "image1", title: "封面", blob: { mime: "image/png" } },
    { id: "text1", title: "记录" },
  );
  Object.assign(room.messages[0], {
    docs: ["image1", "text1"],
    body: "旧来源 https://example.com/a",
  });
  Object.assign(room.messages[3], {
    docs: ["image1"],
    artifact: "text1",
    pinned: true,
    body: "[带括号](https://example.org/book_(A)) 和 https://example.com/a。",
  });
  const another = space.channels[1];
  another.messages.push({
    body: "https://elsewhere.test",
    docs: ["text1"],
    id: "outside",
  });
  const shared = () => sharedContent(space, room);
  assert.deepEqual(
    shared().media.map((i) => i.message.id),
    ["4"],
  );
  assert.equal(shared().files.length, 1);
  assert.deepEqual(
    shared().links.map((i) => i.url),
    ["https://example.org/book_(A)", "https://example.com/a"],
  );
  assert.equal(shared().pins.length, 1);
  cmd("message.pin", { id: "4", pinned: false });
  assert.equal(shared().pins.length, 0);
  cmd("message.withdraw", { id: "4" }, "alice");
  assert.ok(!room.messages[3].docs && !room.messages[3].artifact);
  assert.deepEqual(
    shared().links.map((i) => i.url),
    ["https://example.com/a"],
  );
  assert.equal(shared().media[0].message.id, "1");
});
