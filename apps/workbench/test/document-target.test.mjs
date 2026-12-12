import assert from "node:assert/strict";
import test from "node:test";
import { documentTarget } from "../public/document-target.js";

test("document target preserves original file index, path, text and draft version", () => {
  const doc = { id: "package", title: "研发记录", task: "run", version: 2, revision: 9, body: "交付说明",
    files: [{ path: "first/notes.md", text: "第一份" }, { path: "second/notes.md", text: "" }] };
  assert.deepEqual(documentTarget(doc, 1),
    { docId: "package", fileIndex: 1, revision: 2, path: "second/notes.md", text: "" });
  for (const invalid of [-2, 2, 0.5, "0", null]) assert.equal(documentTarget(doc, invalid), null);
});

test("a direct body uses the library revision and original path", () => {
  const doc = { id: "library", title: "研究手记", filePath: "docs/历史.md", revision: 4, body: "正文" };
  assert.deepEqual(documentTarget(doc),
    { docId: "library", fileIndex: -1, revision: 4, path: "docs/历史.md", text: "正文" });
  assert.equal(documentTarget(doc, 0), null);
  assert.equal(documentTarget({ ...doc, revision: undefined }).revision, 1);
});
