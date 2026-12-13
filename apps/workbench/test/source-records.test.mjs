import assert from "node:assert/strict";
import test from "node:test";
import { publicSpace } from "../access.mjs";
import { initial, runCommand } from "../model.mjs";
import { authorizeContent, synchronizePrivacy } from "../privacy.mjs";
import { freezeDocumentSources, recordSourceReads } from "../source-records.mjs";

const capturedAt = "2026-12-13T13:05:00.000Z";
const webSources = ["甲", "乙"].map(group => ({ kind: "selection", title: group + "组观察",
  url: "https://example.test/" + group, text: group + "组网页引文", capturedAt }));

function fixture() {
  const state = initial(), space = state.spaces[0];
  synchronizePrivacy(space);
  const room = space.channels.find(row => row.assistantId && row.privateOwner === "owner");
  const make = (id, title, data) => ({ id, title, body: "", privateOwner: "owner", revision: 2, ...data });
  const book = make("excel-source", "课堂.xlsx", { blob: { sha: "a".repeat(64) } });
  const word = make("word-source", "课堂报告.docx", { blob: { sha: "b".repeat(64) } });
  const audio = make("audio-source", "课堂.wav", { blob: { sha: "c".repeat(64), mime: "audio/wav" }, original: { kind: "audio",
    entries: [{ stamp: "00:09", endStamp: "00:12", seconds: 9, quote: "窗边的芽更长" }] } });
  const library = make("library-source", "知识库 · 观察方法", { body: "对照光线。\n逐日记录。", libraryFinal: { revision: 2 } });
  const docs = [book, word, audio, library];
  space.docs.push(...docs);
  function cmd(op, p, target = space) {
    const args = { space: target.id, channel: room.id, actorId: "owner", ...p };
    authorizeContent(target, "owner", op, args);
    const result = runCommand(state, op, args);
    synchronizePrivacy(target);
    return result;
  }
  return { state, space, room, docs, book, word, audio, library, cmd };
}

test("私信显式委托同时携带两份网页、Excel、Word、时间戳和知识库，保留原位置与缺项", () => {
  const f = fixture();
  const input = { text: "核对《科学的春天》的依据", webSources,
    docs: [...f.docs, f.book].map(doc => doc.id) };
  const saved = f.cmd("message.post", input);
  assert.equal(f.space.tasks.length, 0);
  const id = f.cmd("message.post", { ...input, askWithSources: true });
  assert.equal(f.space.tasks.length, 1);
  const message = f.room.messages.find(row => row.id === id);
  const task = f.space.tasks.find(row => row.origin === id);
  assert.equal(task.inputs.length, 6);
  assert.equal(task.inputs.filter(input => input.id).length, 4);
  assert.match(task.inputs.at(-1).body, /仅依据以下引用资料/);
  assert.equal(task.inputs.at(-1).webCitation.title, webSources[1].title);
  assert.equal(new Set(message.sourceRecords.map(row => row.id)).size, 4);
  const [book, word, audio, library] = message.sourceRecords;
  assert.equal(book.kind, "sheet");
  assert.equal(word.kind, "word");
  assert.equal(word.read, 0);
  assert.deepEqual(word.missing, ["尚未读取正文，可打开原件核查"]);
  assert.deepEqual(audio.excerpts[0], { label: "00:09 – 00:12", text: "窗边的芽更长",
    stamp: "00:09", seconds: 9, endStamp: "00:12" });
  assert.equal(library.final, true);
  assert.equal(library.revision, 2);
  assert.equal(library.excerpts[1].label, "第 2 行");
  assert.equal(f.room.messages.find(row => row.id === saved).sourceRecords.length, 4);
  assert.equal((f.space.items || []).length, 0);
});

test("部分读取恢复只更新同一固定原件，重放、重复坐标与编辑后的正文不混入", () => {
  const f = fixture();
  const id = f.cmd("message.post", { text: "核对依据", webSources, askWithSources: true, docs: f.docs.map(doc => doc.id) });
  const message = f.room.messages.find(row => row.id === id);
  const task = f.space.tasks.find(row => row.origin === id);
  const [book, word] = task.inputs;
  const entries = Array.from({ length: 18 }, (_, offset) => ({ sheet: "明细", cell: "B" + (offset + 1), quote: "记录 " + offset }));
  const partial = { ...book, original: { kind: "sheet", entries: [...entries.slice(0, 5), entries[2]], truncated: true } };
  recordSourceReads(f.space, task, [partial]);
  recordSourceReads(f.space, task, [partial]);
  assert.equal(message.sourceRecords[0].read, 5);
  assert.deepEqual(message.sourceRecords[0].missing, ["工作簿只索引了部分单元格"]);
  assert.equal(message.sourceRecords[1].read, 0);
  recordSourceReads(f.space, task, [{ ...book, revision: 3, original: { kind: "sheet", entries } }]);
  assert.equal(message.sourceRecords[0].read, 5);
  const resumed = JSON.parse(JSON.stringify(f.space));
  const resumedTask = resumed.tasks.find(row => row.id === task.id);
  recordSourceReads(resumed, resumedTask, [{ ...book, original: { kind: "sheet", entries } },
    { ...word, readContent: { text: "原报告\n通过班级观察。", missing: ["Word 正文，不含图片。"] } }]);
  const records = resumed.channels.find(room => room.id === f.room.id).messages.find(row => row.id === id).sourceRecords;
  assert.equal(records.length, f.docs.length);
  assert.equal(records[0].read, 18);
  assert.equal(records[0].excerpts[8].label, "明细!B9");
  assert.equal(records[1].excerpts[1].text, "通过班级观察。");
  f.library.body = "新版文字";
  assert.equal(message.sourceRecords[3].excerpts[0].text, "对照光线。");
  const bounded = freezeDocumentSources([{ id: "many", title: "观察记录", body: Array.from({ length: 200 }, (_, i) =>
    "原记录 " + i).join("\n") }])[0];
  assert.equal(bounded.read, 200);
  assert.equal(bounded.excerpts.length, 96);
  assert.equal(bounded.limited, true);
});

test("重开需访问同一空间，撤权和撤回均移除读取记录内容", () => {
  const f = fixture();
  const id = f.cmd("message.post", { text: "核对依据", webSources, askWithSources: true,
    docs: [f.audio.id, f.library.id] });
  const task = f.space.tasks.find(row => row.origin === id);
  const see = space => publicSpace(space, { id: "owner", role: "owner", local: true }).channels
    .find(room => room.id === f.room.id)?.messages.find(row => row.id === id);
  assert.equal(see(f.space).sourceRecords.length, 2);
  assert.equal(publicSpace(f.space, { id: "member", role: "member", local: false }).channels
    .some(room => room.id === f.room.id), false);
  const other = runCommand(f.state, "space.create", { name: "隔离空间" });
  const second = f.state.spaces.find(row => row.id === other);
  assert.throws(() => f.cmd("message.post", { docs: [f.audio.id], webSources,
    channel: second.channels[0].id, text: "越界引用" }, second), /记录不存在/);
  assert.equal(see(second), undefined);
  f.cmd("session.revokeAttachment", { id: task.id, doc: f.audio.id });
  assert.equal(see(f.space).sourceRecords[0].unavailable, true);
  assert.doesNotMatch(JSON.stringify(see(f.space)), /窗边的芽更长/);
  f.library.deletedAt = capturedAt;
  assert.doesNotMatch(JSON.stringify(see(f.space)), /逐日记录/);
  f.cmd("message.withdraw", { id });
  assert.equal(see(f.space).sourceRecords, undefined);
  assert.equal(see(f.space).webSources, undefined);
});
