import assert from "node:assert/strict";
import test from "node:test";
import { editLibrary, readLibrary, librarySummary, libraryCatalog, finalizeLibrary } from "../library.mjs";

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

test("内部定稿固定文本修订，拒绝过期操作，区分共享资料的编辑和定稿权限", () => {
  const d = { id: "note", title: "首次响应诊断", body: "I-01 初稿" };
  const space = { docs: [d] };
  const actor = { id: "consultant", role: "admin", name: "顾问" };
  const pin = { id: d.id, revision: 2, expectedFinal: null };
  editLibrary(space, "doc.edit", { id: d.id, expectedRevision: 1, title: d.title, body: "W-17 核实稿" });
  for (const role of ["viewer", "member"])
    assert.throws(() => finalizeLibrary(space, { ...actor, role }, pin), { httpStatus: 403 });
  finalizeLibrary(space, actor, pin);
  assert.equal(d.libraryFinal.actorId, actor.id);
  editLibrary(space, "doc.edit", { id: d.id, expectedRevision: 2, title: "内部续稿", body: "v3 草稿" });
  const reopened = JSON.parse(JSON.stringify(space));
  assert.deepEqual(librarySummary(reopened.docs[0]).finalText, { title: "首次响应诊断", body: "W-17 核实稿" });
  assert.throws(() => finalizeLibrary(space, actor, { ...pin, revision: 3 }), { httpStatus: 409 });
  assert.throws(() => finalizeLibrary(space, actor, { ...pin, expectedFinal: 2 }), { httpStatus: 409 });
  finalizeLibrary(space, actor, { ...pin, revision: 3, expectedFinal: 2 });
  assert.equal(d.libraryFinal.revision, 3);
});

test("旧交付按初始材料找回项目，跨项目输入保留助手工作区归属", () => {
  const docs = [{ id: "I", fileWorkspace: "project" }, { id: "W", fileWorkspace: "another" },
    { id: "v2", task: "review", version: 2 }];
  const task = { id: "review", inputs: [{ id: "I" }, { id: "W" }], initialInputCount: 1 };
  const read = () => libraryCatalog({ docs, tasks: [task] }).at(-1);
  assert.equal(read().fileWorkspace, "project");
  task.initialInputCount = 2;
  assert.equal(read().fileWorkspace, undefined);
  assert.equal(docs.at(-1).fileWorkspace, undefined);
});
