import assert from "node:assert/strict";
import test from "node:test";
import { annotationCommand, annotationFeedback, annotationInput, finishAnnotation } from "../annotations.mjs";
import { initial, runCommand } from "../model.mjs";
import { scopedSpace, synchronizePrivacy } from "../privacy.mjs";

const text = "# 科学的春天\r\n嫩芽长高了。晴天写下观察。\r\n私存记录。";
const change = { before: "嫩芽长高了。", after: "嫩芽拱出了土。" };
const changed = JSON.stringify({ status: "changed", reason: "保留观察的含义。", changes: [change] });

function fixture() {
  const state = initial(), space = state.spaces[0];
  space.members = [{ id: "reviewer", role: "member" }, { id: "other", role: "member" }, { id: "visitor", role: "viewer" }];
  synchronizePrivacy(space);
  const model = (op, p) => runCommand(state, op, { space: space.id, ...p });
  const bots = space.assistants.filter((bot) => ["codex", "claude"].includes(bot.engine));
  const title = "科学的春天.md";
  function document(channel) {
    const id = model("doc.save", { title, body: text, channel, actorId: "reviewer" });
    const doc = space.docs.find((row) => row.id === id);
    doc.filePath = "作品/科学的春天.md";
    return { doc, target: { docId: id, fileIndex: -1, path: doc.filePath, revision: 1, text } };
  }
  function cmd(name, p, actorId = "reviewer") {
    const result = annotationCommand(state, space, "annotation." + name, { ...p, actorId, actorName: actorId });
    synchronizePrivacy(space);
    return result;
  }
  function note(target, quote = change.before, note = "改写所选句") {
    const start = target.text.indexOf(quote);
    return cmd("add", { target, scope: "selection", quote, start, end: start + quote.length, note });
  }
  return { space, bots, cmd, note, model, document };
}

test("宿主限定引文和收件范围，两条分发后重试保持原任务，第三条留在审阅者手里", () => {
  const { space, bots, cmd, note, document } = fixture();
  const { doc, target } = document();
  const first = note(target), second = note(target, "晴天写下观察。", "核对根据"), third = note(target, "私存记录。", "不发");
  assert.throws(() => cmd("add", { target: { ...target, revision: 2 }, scope: "whole", quote: text, note: "旧版" }), /版本/);
  assert.throws(() => cmd("add", { target, scope: "selection", start: 0, end: 1, quote: "不存在", note: "伪造" }), /引文/);
  const assignments = [{ note: first, assistant: bots[0].id }, { note: second, assistant: bots[1].id }];
  assert.throws(() => cmd("dispatch", { target, assignments: [...assignments, { note: third, assistant: "invalid" }] }), /收件/);
  assert.equal(space.tasks.length, 0);
  cmd("dispatch", { target, assignments });
  cmd("dispatch", { target, assignments });
  assert.equal(space.tasks.length, 2);
  assert.equal(doc.annotationReviews[2].assignment, undefined);
  assert.equal(scopedSpace(space, "other").docs.find((row) => row.id === doc.id).annotationReviews.length, 0);
  for (const task of space.tasks) {
    const { row, quote } = annotationInput(space, task);
    assert.equal(task.privateOwner, "reviewer");
    assert.deepEqual(task.inputs, []);
    assert.deepEqual(task.tools, []);
    assert.equal(quote, row.id === first ? change.before : "晴天写下观察。");
  }
});

test("保留反馈、用户取舍和解决状态，拒绝旧版本写入并校验建议锚点", () => {
  const { space, bots, cmd, note, document } = fixture();
  const { doc, target } = document();
  const noteId = note(target);
  cmd("dispatch", { target, assignments: [{ note: noteId, assistant: bots[0].id }] });
  const task = space.tasks[0], input = annotationInput(space, task);
  const raw = JSON.stringify({ status: "changed", reason: "非法范围", changes: [{ before: "私存记录。", after: "伪造" }] });
  assert.throws(() => annotationFeedback(raw, input), /获准引文/);
  finishAnnotation(space, task, changed);
  const row = doc.annotationReviews[0];
  assert.equal(row.resolved, false);
  const choice = { target, note: row.id, feedback: row.feedback.id, revision: row.revision };
  cmd("choose", { ...choice, index: 0, accept: true });
  assert.throws(() => cmd("choose", { ...choice, index: 0, accept: false }), /更新/);
  cmd("resolve", { ...choice, revision: row.revision, resolved: true });
  const choices = [{ id: row.id, feedback: row.feedback.id, choices: [true] }];
  const saved = cmd("save", { target, choices });
  assert.equal(cmd("save", { target, choices }), saved);
  assert.equal(space.docs.find((row) => row.id === saved).body, text.replace(change.before, change.after));
  assert.equal(doc.body, text);
  assert.equal((space.items || []).length, 0);
  const another = note(target);
  cmd("dispatch", { target, assignments: [{ note: another, assistant: bots[1].id }] });
  doc.revision = 2;
  finishAnnotation(space, space.tasks[0], changed);
  assert.equal(space.tasks[0].annotationStale, true);
  assert.equal(doc.annotationReviews[1].feedback, undefined);
  assert.throws(() => cmd("save", { target, choices }), /版本/);
  assert.equal(space.docs.filter(row => row.annotationDraft?.doc === doc.id).length, 1);
});

test("全部拒绝时仅保留审阅决定，不能生成新稿", () => {
  const { space, bots, cmd, note, document } = fixture();
  const { doc, target } = document();
  cmd("dispatch", { target, assignments: [{ note: note(target), assistant: bots[0].id }] });
  finishAnnotation(space, space.tasks[0], changed);
  const row = doc.annotationReviews[0], feedback = row.feedback.id;
  cmd("choose", { target, note: row.id, feedback, revision: row.revision, index: 0, accept: false });
  const before = space.docs.length;
  assert.throws(() => cmd("save", { target, choices: [{ id: row.id, feedback, choices: [false] }] }), /接受至少一处/);
  assert.equal(space.docs.length, before);
  assert.equal(doc.body, text);
});

test("封闭群分别校验审阅者、收件助手与成员版本，多文件不接受交付说明", () => {
  const { space, bots, cmd, note, model, document } = fixture();
  const local = space.assistants.find((bot) => bot.engine === "local");
  const channel = model("team.create", { actorId: "reviewer", name: "封闭审稿", assistants: [bots[0].id, local.id],
    members: [], lead: bots[0].id });
  const { doc, target } = document(channel);
  assert.throws(() => cmd("add", { target, scope: "whole", quote: text, note: "越权" }, "other"), /无权/);
  assert.throws(() => cmd("add", { target, scope: "whole", quote: text, note: "访客" }, "visitor"), /权限/);
  const noteId = note(target);
  assert.throws(() => cmd("dispatch", { target, teamRevision: 1,
    assignments: [{ note: noteId, assistant: bots[1].id }] }), /收件/);
  assert.throws(() => cmd("dispatch", { target, teamRevision: 0,
    assignments: [{ note: noteId, assistant: bots[0].id }] }), /群成员/);
  cmd("dispatch", { target, teamRevision: 1, assignments: [{ note: noteId, assistant: bots[0].id }] });
  assert.equal(space.tasks[0].channel, channel);
  model("team.update", { id: channel, actorId: "reviewer", name: "封闭审稿", assistants: [bots[1].id, local.id],
    members: [], lead: bots[1].id, expectedRevision: 1 });
  assert.throws(() => annotationInput(space, space.tasks[0]), /授权/);
  finishAnnotation(space, space.tasks[0], changed);
  assert.equal(space.tasks[0].annotationStale, true);
  doc.files = [{ path: "ignore.html", text: "说明" }, { path: "文章.md", text }];
  assert.throws(() => note(target), /文件/);
  assert.ok(note({ ...target, fileIndex: 1, path: "文章.md" }));
});
