import assert from "node:assert/strict";
import test from "node:test";
import { editLibrary, readLibrary, librarySummary } from "../library.mjs";

test("资料编辑保留 Markdown 空白，以独立版本核对并恢复原稿", () => {
  const doc = {
    id: "doc",
    title: "章程",
    body: "    保留缩进\n",
    created: "2025-01-01",
  };
  const space = { docs: [doc] };
  const read = (params = {}) =>
    readLibrary(space, new URLSearchParams({ id: doc.id, ...params }));
  const edit = (expectedRevision, p) =>
    editLibrary(space, "doc.edit", {
      id: "doc",
      expectedRevision,
      actorName: "编辑",
      ...p,
    });
  assert.equal(read()[0].revision, 1);
  edit(1, { title: "新章程", body: "    新文本\n" });
  assert.throws(
    () => edit(1, { title: "冲突", body: "草稿" }),
    (e) => e.httpStatus === 409,
  );
  edit(2, { title: "新章程", body: "    新文本\n" });
  assert.equal(read().length, 2);
  assert.deepEqual(
    read().map((v) => v.revision),
    [2, 1],
  );
  assert.equal(read({ to: 1 }).body, "    保留缩进\n");
  const diff = read({ from: 1, to: 2 });
  assert.equal(diff.beforeTitle, "章程");
  assert.deepEqual(
    diff.patch.rows.filter((x) => x.kind === "add").map((x) => x.text),
    ["    新文本"],
  );
  assert.equal(read()[0].body, undefined);
  assert.equal(librarySummary(doc).history, undefined);
  editLibrary(space, "doc.restore", {
    id: "doc",
    expectedRevision: 2,
    version: 1,
    actorName: "我",
  });
  assert.equal(doc.title, "章程");
  assert.equal(doc.revision, 3);
  assert.equal(read({ to: 3 }).restoredFrom, 1);
  assert.deepEqual(read({ to: 3 }).body, read({ to: 1 }).body);
  assert.throws(() => read({ to: 4 }), /不存在/);
  assert.throws(
    () =>
      editLibrary(space, "doc.restore", {
        id: "doc",
        expectedRevision: 3,
        version: 3,
      }),
    /更早/,
  );
});

test("资料版本操作限定至所选空间的独立文本，不可改写交付或二进制资料", () => {
  const space = {
    docs: [
      { id: "a", task: "t", body: "原始交付" },
      { id: "b", blob: { mime: "image/png" } },
    ],
  };
  for (const id of ["a", "b", "外部空间"]) {
    assert.throws(
      () =>
        editLibrary(space, "doc.edit", {
          id,
          expectedRevision: 1,
          title: "新",
          body: "改",
        }),
      /空间文本资料/,
    );
    assert.throws(
      () => readLibrary(space, new URLSearchParams({ id, to: 1 })),
      /空间文本资料/,
    );
  }
  assert.equal(space.docs[0].body, "原始交付");
});
