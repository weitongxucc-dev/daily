import assert from "node:assert/strict";
import test from "node:test";
import { initial } from "../model.mjs";
import { finalizeLibrary, reviseDocument } from "../library.mjs";
import { applySourceInput, draftBlocks, readerEditTarget } from "../public/draft-editor.js";

test("编辑选中原下标的 Markdown，独立文件交付不回退到摘要", () => {
  const doc = { id: "delivery", task: "session", version: 3, title: "报告", body: "摘要",
    files: [{ path: "A.txt", text: "附件" }, { path: "子目录/B.md", text: "正文" }] };
  assert.equal(readerEditTarget(doc, "", "owner"), null);
  assert.equal(readerEditTarget(doc, "0", "owner"), null);
  assert.deepEqual(readerEditTarget(doc, "1", "owner"), {
    docId: "delivery", fileIndex: 1, revision: 3, path: "子目录/B.md", text: "正文", inPlace: false,
  });
  assert.equal(readerEditTarget({ ...doc, files: [], filePath: "文稿.md" }, -1, "owner").path, "文稿.md");
});

test("源文保留 BOM、混合换行、对齐标记和围栏内部的空行", () => {
  const original = "\uFEFF# 标题\r\n\r\n观察一。\n\n| 左 | 右 |\r\n| :--- | ---: |\r\n\r\n" +
    "```md\r\n一\r\n\r\n二\r\n```\r\n";
  assert.equal(draftBlocks(original).map(({ text, suffix }) => text + suffix).join(""), original);
  assert.ok(draftBlocks(original).some(({ text }) => text.includes("一\r\n\r\n二")));
  const typed = original.replaceAll("\r\n", "\n").replace("观察一。", "观察一：记录晨光。");
  assert.equal(applySourceInput(original, typed), original.replace("观察一。", "观察一：记录晨光。"));
});

test("旧稿保存发生冲突，定稿后转私人续稿并保留历史和访问范围", () => {
  const space = initial().spaces[0], actor = { id: "owner", role: "owner", name: "我" };
  const privateDoc = { id: "sample", privateOwner: actor.id, title: "科学的春天", body: "旧版", created: "2026-12-12" };
  space.docs.push(privateDoc);
  const base = { id: privateDoc.id, fileIndex: -1, path: privateDoc.title, expectedRevision: 1, expectedInPlace: true };
  assert.equal(reviseDocument(space, actor, { ...base, title: "春天观察", body: "最新观察" }), privateDoc.id);
  assert.throws(() => reviseDocument(space, actor, { ...base, title: "我的编辑", body: "本地编辑" }), error =>
    error.code === "doc_revision_conflict" && error.draftConflict.latest.revision === 2 &&
    error.draftConflict.latest.path === "春天观察");
  finalizeLibrary(space, actor, { id: privateDoc.id, revision: 2, expectedFinal: null });
  const finalized = { ...base, path: privateDoc.title, expectedRevision: 2, title: "本机续稿", body: "续稿" };
  assert.throws(() => reviseDocument(space, actor, finalized), error =>
    error.httpStatus === 409 && error.draftConflict.latest.inPlace === false);
  const derived = reviseDocument(space, actor, { ...finalized, expectedInPlace: false });
  assert.equal(privateDoc.libraryFinal.revision, 2);
  assert.equal(privateDoc.body, "最新观察");
  assert.equal(privateDoc.history[0].body, "旧版");
  assert.equal(space.docs.find(doc => doc.id === derived).privateOwner, actor.id);
  assert.throws(() => reviseDocument(space, { id: "other", role: "admin" }, finalized),
    error => error.httpStatus === 403 && error.draftConflict === undefined);
});
