import assert from "node:assert/strict";
import test from "node:test";
import { readDelivery } from "../deliveries.mjs";
import { deliveryFiles, incomingDelivery, primaryDelivery } from "../public/chat-deliveries.js";

const file = (path, text = "实测正文") => ({ path, text });
const doc = (id, files, extras = {}) => ({ id, title: "交付说明", task: id + "-run", version: 1, files, ...extras });
const message = (d) => ({ id: d.id + "-message", artifact: d.id });

test("文件列表保留同名路径和稿次，无主稿不选第一项", () => {
  const files = [file("甲/科学的春天.md"), file("乙/科学的春天.md")];
  const draft = doc("group", files, { version: 2 });
  assert.deepEqual(deliveryFiles(draft).map((row) => [row.fileIndex, row.revision, row.showPath]),
    [[0, 2, true], [1, 2, true]]);
  assert.equal(primaryDelivery(draft), undefined);
  assert.equal(primaryDelivery({ ...draft, primaryFile: files[1].path }).fileIndex, 1);
  assert.equal(primaryDelivery(doc("summary", [])), undefined);
  assert.equal(primaryDelivery(doc("bad", [file("筛选器.css")])), undefined);
  assert.equal(primaryDelivery(doc("empty", [file("稿子.md", "")])), undefined);
  assert.equal(primaryDelivery({ id: "export", title: "导出.md", markdownSource: "answer", body: "原文" }).fileIndex, -1);
  assert.equal(readDelivery(JSON.stringify({ delivery: "说明", files, primaryFile: files[1].path })).primaryFile, files[1].path);
  assert.equal(readDelivery(JSON.stringify({ delivery: "说明", files, primaryFile: "科学的春天.md" })).primaryFile, undefined);
});

test("只接收前台可见话题中的新版本并拒绝重放", () => {
  const draft = doc("one", [file("科学的春天.md")]);
  const visible = { messages: [message(draft)] };
  const current = { docs: [draft], tasks: [{ id: draft.task }] };
  const roots = new Map([[message(draft).id, "topic"]]);
  const input = { current, room: visible, roots, topic: "topic",
    previous: { docs: [] }, previousRoom: { messages: [] } };
  assert.equal(incomingDelivery(input).docId, draft.id);
  const running = { id: message(draft).id, turnState: "running" };
  assert.equal(incomingDelivery({ ...input, previousRoom: { messages: [running] } }).docId, draft.id);
  assert.equal(incomingDelivery({ ...input, topic: "other" }), undefined);
  assert.equal(incomingDelivery({ ...input, previousRoom: visible }), undefined);
  assert.equal(incomingDelivery({ ...input, previous: current }), undefined);
  assert.equal(incomingDelivery({ ...input, current: { ...current, docs: [] } }), undefined);
  assert.equal(incomingDelivery({ ...input, current: { ...current, tasks: [{ id: draft.task, revokedInputs: ["closed"] }] } }), undefined);
});

test("分稿回传不触发，新完成的群分工只选汇总或指定交稿人", () => {
  const draft = doc("lead", [file("科学的春天.md")]);
  const review = doc("research", [file("独立复核.md")]);
  const summary = doc("summary", [file("总稿.md")]);
  const tasks = [draft, review, summary].map((d) => ({ id: d.task, teamOrigin: "origin" }));
  const plan = { primary: "lead", status: "active", steps: [{ key: "lead", result: draft.id }, { key: "review" }] };
  const origin = { id: "origin", teamRun: plan };
  const current = { docs: [draft, review, summary], tasks };
  const input = { current, previous: { docs: [draft] }, previousRoom: { messages: [origin, message(draft)] },
    room: { messages: [origin, message(draft), message(review)] }, roots: new Map() };
  assert.equal(incomingDelivery(input), undefined);
  function finish(steps) {
    return incomingDelivery({ ...input, room: { messages: [{ ...origin, teamRun: { ...plan, status: "completed", steps } },
      message(draft), message(review), message(summary)] } });
  }
  const completed = [plan.steps[0], { key: "review", result: review.id }];
  assert.equal(finish(completed).docId, draft.id);
  assert.equal(finish([...completed, { key: "summary", result: summary.id }]).docId, summary.id);
});


test("前台群主稿按完整 HTML 路径选定同名文件，CSS 留作同稿资源", () => {
  const first = "甲组/科学的春天.html", second = "乙组/科学的春天.html";
  const draft = doc("group-html", [file(first), file(second), file("乙组/spring.css")], { primaryFile: second });
  const root = { id: "topic", teamRun: { status: "active", primary: "lead", steps: [{ key: "lead" }] } };
  const input = {
    previous: { docs: [] }, previousRoom: { messages: [root] },
    current: { docs: [draft], tasks: [] },
    room: { messages: [{ ...root, teamRun: { ...root.teamRun, status: "completed",
      steps: [{ key: "lead", result: draft.id }] } }] },
    roots: new Map(), topic: "topic",
  };
  assert.equal(incomingDelivery(input).fileIndex, 1);
  assert.equal(incomingDelivery(input).path, second);
  assert.equal(primaryDelivery({ ...draft, primaryFile: "科学的春天.html" }), undefined);
});
