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
test("表情收藏按人保存，图片按受众发送，发送与撤回不会启动任务", () => {
  const { room, space, cmd } = fixture();
  const dm = space.channels[1];
  dm.privateOwner = "alice";
  const pub = { id: "pub", title: "收到", blob: { mime: "image/png" } };
  const priv = { ...pub, id: "priv", privateOwner: "alice" };
  space.docs.push(pub, priv, { ...pub, id: "svg", blob: { mime: "image/svg+xml" } });
  for (const doc of ["pub", "priv", "pub"]) cmd("mailbox.sticker", { doc, value: true }, "alice");
  assert.deepEqual(readerPrefs(space, "alice").stickers.sort(), ["priv", "pub"]);
  assert.equal(readerPrefs(space, "owner").stickers, undefined);
  assert.throws(() => cmd("mailbox.sticker", { doc: "priv", value: true }), /不可用/);
  assert.throws(() => cmd("mailbox.sticker", { doc: "svg", value: true }), /不可用/);
  assert.throws(() => cmd("message.emote", { doc: "pub" }), /请先收藏/);
  assert.throws(() => cmd("message.emote", { doc: "priv" }, "alice"), /私信图片/);
  cmd("message.emote", { channel: dm.id, doc: "priv" }, "alice");
  const image = cmd("message.emote", { doc: "pub", reply: "1" }, "alice");
  assert.deepEqual(room.messages.at(-1).docs, ["pub"]);
  assert.equal(room.messages.at(-1).reply, "1");
  cmd("message.withdraw", { id: image }, "alice");
  assert.equal(room.messages.at(-1).emote, undefined);
  assert.equal(room.messages.at(-1).docs, undefined);
  cmd("mailbox.sticker", { doc: "pub", value: false }, "alice");
  assert.throws(() => cmd("message.emote", { doc: "pub" }, "alice"), /请先收藏/);
  cmd("message.emote", { channel: dm.id, kind: "verify" }, "alice");
  assert.equal(dm.messages.at(-1).authorId, "alice");
  assert.match(dm.messages.at(-1).body, /我来核实/);
  cmd("message.post", { channel: dm.id, text: "👍🏽 ❤️" }, "alice");
  assert.equal(space.tasks.length, 0);
});

test("频道点名只派给对应助手，按岗位拆开请求，共享同一条发起消息", () => {
  const { space, room, cmd } = fixture();
  const origin = cmd("message.post", { text: "@研究助手 核查三条反馈；@写作助手 起草回复" }, "alice");
  assert.equal(space.tasks.length, 2);
  const research = space.tasks.find((t) => t.assistant === space.assistants[0].id);
  const writing = space.tasks.find((t) => t.assistant === space.assistants[1].id);
  assert.equal(research.prompt, "核查三条反馈");
  assert.equal(writing.prompt, "起草回复");
  assert.ok(space.tasks.every((t) => t.origin === origin && t.channel === room.id));
  assert.equal(room.messages.find((m) => m.id === origin).authorId, "alice");
  cmd("message.post", { reply: origin, text: "请更新" });
  assert.ok(room.messages.at(-1).body.includes("多位助手"));
  cmd("message.post", { reply: origin, text: "@研究助手 只看本周" });
  assert.deepEqual(research.notes, ["只看本周"]);
  assert.deepEqual(writing.notes, []);
  const acknowledgement = room.messages.at(-1).id;
  cmd("message.post", { reply: acknowledgement, text: "再排除重复" });
  assert.deepEqual(research.notes, ["只看本周", "再排除重复"]);
  assert.equal(space.tasks.length, 2);
  cmd("message.post", { text: "邮箱 demo@研究助手 或者 @研究助手二号" });
  assert.equal(space.tasks.length, 2);
});

test("进度来自原话题的宿主状态，多助手逐个回答，已验收的任务也可查询", () => {
  const { db, space, room, cmd } = fixture();
  const origin = cmd("message.post", { text: "@研究助手 核实；@写作助手 草拟" });
  const [a, b] = space.assistants.slice(0, 2).map((assistant) => space.tasks.find((t) => t.assistant === assistant.id));
  a.status = "running";
  a.events.push({ kind: "event", body: "宿主已开始执行 · " + a.engine, runEpoch: a.epoch },
    { kind: "engine", body: "完成 · 搜索" }, { kind: "engine", body: "unfiltered private arguments" });
  b.status = "waiting";
  b.question = { kind: "handoff", text: "私有的操作详情" };
  const query = (reply, text) => runCommand(db, "message.post", { space: space.id, channel: room.id, reply, text },
    () => assert.fail("查询不需要执行许可"));
  const before = structuredClone(space.tasks);
  const q = query(origin, "请问，现在做到哪一步了？");
  const replies = room.messages.filter((m) => m.reply === q);
  assert.deepEqual(replies.map((m) => m.relatedTask), [a.id, b.id]);
  assert.deepEqual(replies.map((m) => m.body), ["正在执行。本轮最近记录：完成 · 搜索。", "等待本人接手操作。"]);
  assert.deepEqual(space.tasks, before);
  a.status = "accepted";
  a.versions = ["first", "second"];
  query(replies[0].id, "完成了吗？");
  assert.match(room.messages.at(-1).body, /已验收。最新交付是第 2 稿/);
  assert.equal(space.docs.length, 0);
  assert.equal(space.tasks.length, 2);
  b.status = "running";
  cmd("message.post", { reply: origin, text: "@写作助手 进展如何，顺便改成美元" });
  assert.match(b.followups.at(-1).text, /改成美元/);
});

test("查进度不会向频道披露私有任务，找不到任务也不执行", () => {
  const { db, space, room, cmd } = fixture();
  const origin = cmd("message.post", { text: "@研究助手 核实这条记录" });
  const t = space.tasks[0];
  t.privateOwner = "owner";
  for (const reply of [origin, undefined]) {
    const q = cmd("message.post", { text: "@研究助手 /进度", reply });
    const answer = room.messages.find((m) => m.reply === q);
    assert.match(answer.body, /回复派活的原消息/);
    assert.equal(answer.relatedTask, undefined);
  }
  const dm = space.channels[1];
  runCommand(db, "message.post", { space: space.id, channel: dm.id, text: "做完了吗？" },
    () => assert.fail("没有对应任务时也不应触发引擎"));
  assert.equal(dm.messages.at(-1).relatedTask, undefined);
  assert.equal(space.tasks.length, 1);
});

test("能力简介使用真实岗位，不产生交付；私信执行和原话题追问接受同一授权检查", () => {
  const { db, space, room, cmd } = fixture();
  const dm = space.channels[1];
  const args = { space: space.id, channel: dm.id };
  const rejectExecution = () => { throw Error("需先激活"); };
  runCommand(db, "message.post", { ...args, text: "你能做什么？" }, rejectExecution);
  assert.ok(dm.messages.at(-1).body.includes(space.assistants[0].role));
  assert.match(dm.messages.at(-1).body, /例如/);
  assert.equal(space.docs.length, 0);
  assert.equal(space.tasks.length, 0);
  assert.throws(() => runCommand(db, "message.post", { ...args, text: "交付周报" }, rejectExecution), /激活/);
  assert.equal(dm.messages.length, 2);
  const origin = cmd("message.post", { text: "@研究助手 交付周报" });
  const t = space.tasks[0];
  t.status = "running";
  cmd("message.post", { reply: origin, text: "加入新结论" });
  assert.equal(t.followups[0].text, "加入新结论");
  assert.equal(t.followups[0].steerEpoch, t.epoch);
  assert.equal(t.status, "running");
  assert.throws(() => runCommand(db, "message.post", { space: space.id, channel: room.id, reply: origin, text: "继续" }, rejectExecution), /激活/);
  assert.equal(t.followups.length, 1);
  const doc = cmd("doc.save", { title: "原始反馈", body: "本周访谈" });
  cmd("message.post", { reply: origin, text: "加入附件", docs: [doc] });
  assert.equal(t.inputs[0].body, "本周访谈");
  assert.equal(t.followups.at(-1).steerEpoch, undefined);
});
test("找出处按时间、关键词和答复受众过滤，返回原消息或资料；查不到不会派活", () => {
  const { space, room, cmd } = fixture();
  const dm = space.channels[1];
  dm.privateOwner = "owner";
  const old = new Date();
  old.setHours(12, 0, 0, 0);
  old.setDate(old.getDate() - (old.getDay() + 6) % 7 - 2);
  room.messages.push({ id: "shared", author: "客户", at: old.toISOString(), body: "方案需要先试点" });
  const secret = cmd("doc.save", { title: "个人方案", body: "专属记录", channel: dm.id });
  const localOnly = new Error("不应启动模型");
  const blocked = () => { throw localOnly; };
  cmd("message.post", { text: "@研究助手 找上周那份方案" });
  assert.deepEqual(room.messages.at(-1).lookup.map((hit) => hit.id), ["shared"]);
  cmd("message.post", { text: "@研究助手 找回方案" });
  assert.ok(room.messages.at(-1).lookup.every((hit) => hit.doc !== secret));
  cmd("message.post", { channel: dm.id, text: "找回个人方案" });
  assert.deepEqual(dm.messages.at(-1).lookup.map((hit) => hit.doc), [secret]);
  assert.doesNotThrow(() => runCommand({ spaces: [space] }, "message.post",
    { space: space.id, channel: dm.id, text: "找回不存在的资料" }, blocked));
  assert.deepEqual(dm.messages.at(-1).lookup, []);
  assert.equal(space.tasks.length, 0);
  cmd("message.post", { channel: dm.id, text: "找三家供应商并整理报价" });
  assert.equal(space.tasks.length, 1);
});

test("共享问题只由指定同事确认一次，答案留在原话题，私信无法提交到公共频道", () => {
  const { space, room, cmd } = fixture();
  space.members = [{ id: "alice", name: "客户负责人", role: "member" }, { id: "bob", name: "只读", role: "viewer" }];
  const ask = cmd("message.consult", { id: "1", recipient: "alice", text: "按含税口径吗？" });
  const card = room.messages.find((m) => m.id === ask);
  assert.equal(card.reply, "1");
  assert.throws(() => cmd("message.consultAnswer", { id: ask, text: "我代答" }), /被请教/);
  const answer = cmd("message.consultAnswer", { id: ask, text: "按含税口径" }, "alice");
  assert.equal(card.consult.answer, answer);
  assert.equal(roomThreads(room).rootOf.get(answer), "1");
  assert.throws(() => cmd("message.consultAnswer", { id: ask, text: "重复答复" }, "alice"), /已有答复/);
  assert.throws(() => cmd("message.consult", { id: "1", recipient: "bob", text: "请确认" }), /可答复成员/);
  assert.throws(() => cmd("message.consult", { channel: space.channels[1].id, id: "1", recipient: "alice", text: "私信" }), /共享频道/);
});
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
test("合并转发按原顺序生成单条摘录，保留附件位置，限制受众与重复选择", () => {
  const { space, room, cmd } = fixture();
  const destination = cmd("channel.create", { name: "项目复盘" });
  const doc = cmd("doc.save", { title: "验收记录", body: "签收" });
  room.messages[0].docs = [doc];
  const target = space.channels.find((c) => c.id === destination);
  const value = cmd("message.forwardBatch", { ids: ["2", "1"], to: destination });
  assert.equal(target.messages.length, 1);
  assert.equal(target.messages[0].id, value);
  assert.deepEqual(target.messages[0].bundle.ids, ["1", "2"]);
  assert.deepEqual(target.messages[0].docs, [doc]);
  assert.ok(target.messages[0].body.indexOf("初稿") < target.messages[0].body.indexOf("已完成"));
  assert.throws(() => cmd("message.forwardBatch", { ids: ["1", "1"], to: destination }));
  space.docs.find((d) => d.id === doc).privateOwner = "owner";
  assert.throws(() => cmd("message.forwardBatch", { ids: ["1", "2"], to: destination }), /私信/);
  assert.equal(target.messages.length, 1);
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


test("私信残句和归档帮助不执行，附有材料的短要求仍可派发", () => {
  const { db, space } = fixture();
  const dm = space.channels[1];
  const args = {space:space.id,channel:dm.id};
  const reject = () => { throw Error("不可执行"); };
  for (const text of ["的", "你好", "在吗？"]) {
    runCommand(db, "message.post", {...args,text}, reject);
    assert.ok(dm.messages.at(-1).quickReply);
  }
  const local = space.assistants.find(a=>a.engine==="local");
  const room = space.channels.find(c=>c.assistantId===local.id);
  runCommand(db,"message.post",{...args,channel:room.id,text:"你能做什么"},reject);
  assert.match(room.messages.at(-1).body,/点输入框下的「＋」/);
  assert.equal(space.tasks.length,0);
  const doc = runCommand(db,"doc.save",{space:space.id,title:"读书会",body:"准备书签"});
  assert.throws(() => runCommand(db,"message.post",{...args,text:"的",docs:[doc]},reject),/不可执行/);
});

test("群里点名后从话题继续同一个助手，待答复时不把回答吞成备注", () => {
  const { db, space } = fixture();
  const [a,b] = space.assistants;
  const cmd = (op, p) => runCommand(db,op,{space:space.id,...p});
  const channel = cmd("team.create",{name:"策划",assistants:[a.id,b.id],lead:a.id,members:[]});
  const id = cmd("message.post",{channel,text:"@" + a.name + " 查两份通知"});
  const room = space.channels.find(c=>c.id===channel);
  const task = space.tasks[0];
  task.privateOwner = room.privateOwner;
  room.messages[0].privateOwner = room.privateOwner;
  task.status = "waiting";
  task.question = {id:"q1",text:"先看哪一篇？",options:["初稿","复稿"]};
  assert.throws(()=>cmd("message.post",{channel,reply:id,text:"复稿"}),/答复/);
  assert.deepEqual(task.notes,[]);
  const answer = {id:task.id,text:"复稿",inChat:true,question:"q1"};
  const previous = room.messages.length;
  assert.throws(()=>cmd("task.answer",{...answer,question:"q2"}),/更新/);
  assert.throws(()=>cmd("task.answer",{...answer,text:"其他"}),/选项/);
  assert.equal(room.messages.length,previous);
  cmd("task.answer",answer);
  assert.equal(task.status,"queued");
  assert.equal(room.messages.at(-1).body,"复稿");
  assert.equal(roomThreads(room).rootOf.get(room.messages.at(-1).id),id);
  assert.throws(()=>cmd("task.answer",answer),/已经处理/);
  cmd("message.post",{channel,reply:id,text:"只看周三"});
  assert.equal(space.tasks.length,1);
  assert.equal(task.notes.at(-1),"只看周三");
});

test("确认转发前若原文或收件群版本变化，单条和合并均不得提交旧预览", () => {
  const { space, room, cmd } = fixture();
  const to = cmd("channel.create", { name: "复盘" });
  const target = space.channels.find(c => c.id === to);
  const preview = {teamRevision:0, edits:[0,0]};
  room.messages[0].editRevision = 1;
  assert.throws(() => cmd("message.forward", {id:"1", to, forwardCheck:{...preview, edits:[0]}}), /重新预览/);
  assert.throws(() => cmd("message.forwardBatch", {ids:["1","2"], to, forwardCheck:preview}), /重新预览/);
  assert.equal(target.messages.length,0);
  target.team = {revision:2, members:["owner"], assistants:[]};
  assert.throws(() => cmd("message.forward", {id:"2", to, forwardCheck:{...preview, edits:[0]}}), /重新预览/);
  assert.throws(() => cmd("message.forwardBatch", {ids:["1","2"], to, forwardCheck:{...preview, edits:[1,0]}}), /重新预览/);
  assert.equal(target.messages.length,0);
});
