import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { deliveryChanges, workspaceChanges } from "../review.mjs";
import { inspectTree } from "../worktrees.mjs";

const query = (obj) => new URLSearchParams(obj);

test("交付对照按逻辑文件路径匹配旧稿、当前稿并校验任务范围", () => {
  const docs = [
    {
      id: "draft1",
      body: "同一份交付",
      files: [
        { path: "src/任务.md", text: "一\n旧值\n三\n" },
        { path: "obsolete.txt", text: "删去\n" },
      ],
    },
    {
      id: "draft2",
      body: "同一份交付",
      files: [
        { path: "src/任务.md", text: "一\n新值\n三\n" },
        { path: "new.txt", text: "新建\n" },
      ],
    },
    { id: "draft3", body: "第三版", files: [] },
    { id: "other", body: "其他会话的稿件" },
  ];
  const task = { versions: ["draft1", "draft2", "draft3"] };
  const run = (p) => deliveryChanges({ docs }, task, query(p));
  assert.deepEqual(
    run({ doc: "draft2" }).files.map((f) => [f.path, f.status]),
    [
      ["src/任务.md", "M"],
      ["obsolete.txt", "D"],
      ["new.txt", "A"],
    ],
  );
  const d = run({ doc: "draft2", file: "file:src/任务.md" }).sections[0];
  assert.equal(d.added, 1);
  assert.equal(d.removed, 1);
  assert.equal(d.rows.find((r) => r.kind === "remove").oldNo, 2);
  assert.equal(d.rows.find((r) => r.kind === "add").newNo, 2);
  assert.equal(
    run({ doc: "draft2", file: "file:obsolete.txt" }).sections[0].removed,
    1,
  );
  assert.equal(
    run({ doc: "draft2", file: "file:new.txt" }).sections[0].added,
    1,
  );
  assert.equal(run({ doc: "draft2", q: "任务" }).total, 1);
  assert.equal(run({ doc: "draft2", base: "" }).total, 3);
  assert.equal(
    run({ doc: "draft3", base: "draft1", file: "body" }).sections[0].added,
    1,
  );
  assert.throws(() => run({ doc: "other" }), /不属于/);
  assert.throws(() => run({ doc: "draft1", base: "draft3" }), /更早/);
  assert.throws(() => run({ doc: "draft2", file: "file:../outside" }), /清单/);
});

test("Git 工作树显示暂存和未暂存两层变更、未跟踪文件以及分层文件导航", () => {
  const cwd = mkdtempSync(join(tmpdir(), "miradesk-git-review-"));
  const git = (args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=test",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "commit.gpgsign=false",
        "-C",
        cwd,
        ...args,
      ],
      { stdio: "ignore", windowsHide: true },
    );
  try {
    git(["init"]);
    mkdirSync(join(cwd, "src"));
    const file = join(cwd, "src", "with space.txt");
    writeFileSync(file, "const a = 1;\n");
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    writeFileSync(file, "const a = 2;\n");
    git(["add", "--", "src/with space.txt"]);
    writeFileSync(file, "const a = 3;\n");
    writeFileSync(join(cwd, "新文件.md"), "新增内容\n");
    const files = workspaceChanges(cwd, query({})).files;
    assert.ok(files.find((f) => f.path === "新文件.md" && f.status === "??"));
    assert.ok(
      files.find((f) => f.path === "src/with space.txt" && f.status === "MM"),
    );
    const both = workspaceChanges(
      cwd,
      query({ file: "src/with space.txt" }),
    ).sections;
    assert.deepEqual(
      both.map((s) => s.title),
      ["已暂存", "未暂存"],
    );
    assert.ok(
      both[0].rows.some((r) => r.kind === "add" && r.text === "const a = 2;"),
    );
    assert.ok(
      both[1].rows.some((r) => r.kind === "add" && r.text === "const a = 3;"),
    );
    assert.equal(
      workspaceChanges(cwd, query({ file: "新文件.md" })).sections[0].added,
      1,
    );
    assert.throws(
      () => workspaceChanges(cwd, query({ file: "../other-file" })),
      /状态/,
    );
    assert.ok(
      inspectTree(cwd, null, "", "").files.find(
        (f) => f.path === "src" && f.directory,
      ),
    );
    const nested = inspectTree(cwd, null, "", "src").files[0];
    assert.equal(nested.path, "src/with space.txt");
    assert.equal(inspectTree(cwd, nested.oid).body, "const a = 1;\n");
  } finally {
    rmSync(cwd, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 100,
    });
  }
});
