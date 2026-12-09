import test from "node:test";
import assert from "node:assert/strict";
import { initial, runCommand, space } from "../model.mjs";
import { fileDeskCommand } from "../file-desk.mjs";
import { editLibrary } from "../library.mjs";
import { authorize, publicSpace } from "../access.mjs";
const host = { role: "owner", id: "owner", name: "我", local: true };
test("选段审阅固定原稿版本和位置，改稿后仍保留旧评语，派单防止版本漂移", () => {
  const db = initial(), s = db.spaces[0];
  const d = { id: "draft", title: "现场记录", body: "原文\r\n费用过高\n", privateOwner: "owner" };
  s.docs.push(d);
  const p = { id: d.id, start: 3, end: 7, quote: "费用过高", note: "请给出三个样本", revision: 1 };
  const add = (actor, patch = {}) => fileDeskCommand(s, actor, "filedesk.comment", { ...p, ...patch });
  assert.throws(() => add({ id: "visitor", role: "viewer" }), /访客/);
  assert.throws(() => add({ id: "other", role: "member" }), /不可用/);
  assert.throws(() => add(host, { end: 8 }), /选择/);
  assert.throws(() => add(host, { revision: 2 }), /版本/);
  add(host);
  const room = s.channels.find((r) => r.assistantId), task = {
    space: s.id, assistant: room.assistantId, channel: room.id, text: "核实摘录",
    docs: [d.id], sourceRevision: { id: d.id, revision: 1 },
  };
  runCommand(db, "task.create", task);
  assert.equal(s.tasks[0].inputs[0].body, d.body);
  editLibrary(s, "doc.edit", { id: d.id, expectedRevision: 1, title: d.title, body: "已核实" });
  assert.deepEqual(d.comments.map(({ start, end, quote, revision }) => [start, end, quote, revision]),
    [[3, 7, "费用过高", 1]]);
  assert.throws(() => runCommand(db, "task.create", task), /资料版本已变化/);
  assert.equal(s.tasks.length, 1);
});
test("工作区批量导入保留层级、拒绝同名、冲突与非法路径，不会留下部分文件", () => {
  const s = space("测试"),
    run = (op, p) => fileDeskCommand(s, host, "filedesk." + op, p);
  const id = run("workspace", { title: "设计组" }),
    w = s.fileWorkspaces.find((w) => w.id === id);
  const a = run("import", {
    workspace: id,
    entries: [
      { path: "notes/one.md", body: "1" },
      { path: "notes/two.md", body: "2" },
    ],
  });
  assert.equal(s.docs.find((d) => d.id === a).filePath, "notes/one.md");
  assert.deepEqual(w.folders, ["notes"]);
  for (const bad of [
    "notes/one.md/nested",
    "notes/../secret",
    "/bad",
    "notes/one.md",
    "notes",
  ]) {
    assert.throws(() =>
      run("import", {
        workspace: id,
        entries: [
          { path: "surplus", body: "copy" },
          { path: bad, body: "wrong" },
        ],
      }),
    );
    assert.ok(!s.docs.some((d) => d.filePath === "surplus"));
    assert.deepEqual(w.folders, ["notes"]);
  }
  run("memory", { workspace: id, previous: "", text: "讨论产品" });
  assert.throws(
    () => run("memory", { workspace: id, previous: "", text: "stale" }),
    /修改/,
  );
});
test("资料库个人分组、收藏和回收站不会在另一个成员的快照中出现", () => {
  const s = space("demo"),
    m = { id: "reader", role: "viewer", space: s.id, name: "读者" };
  s.docs.push(
    { id: "shared", title: "共享" },
    { id: "private", privateOwner: "owner", title: "私信" },
  );
  const run = (p) => fileDeskCommand(s, m, "filedesk.personal", p);
  authorize(m, "filedesk.personal", { space: s.id });
  assert.throws(() => authorize(m, "filedesk.file", { space: s.id }), /访客/);
  const g = run({ action: "group.create", title: "参考资料" });
  run({ id: "shared", action: "group", group: g });
  run({ id: "shared", action: "favorite", enabled: true });
  run({ id: "shared", action: "trash", enabled: true });
  assert.deepEqual(
    publicSpace(s, m).mailboxes["u:reader"].fileDesk.marks.shared,
    { group: g, favorite: true, trash: true },
  );
  assert.equal(publicSpace(s, host).mailboxes["u:reader"], undefined);
  assert.throws(() =>
    run({ id: "private", action: "favorite", enabled: true }),
  );
});
