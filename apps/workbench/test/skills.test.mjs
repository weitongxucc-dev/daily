import test from "node:test";
import assert from "node:assert/strict";
import { initial, runCommand } from "../model.mjs";
import { promptFor } from "../engines.mjs";

test("规则可跨助手复用；任务保留准确的派单版本并传给真实引擎入口", () => {
  const db = initial(),
    s = db.spaces[0],
    a = s.assistants[0];
  const cmd = (op, p) => runCommand(db, op, { ...p, space: s.id });
  const key = cmd("skill.create", {
    name: "编辑规范",
    body: "## 初稿\n保留原始计量单位。",
  });
  const enable = (assistant, enabled) =>
    cmd("skill.assign", { id: key, assistant: assistant.id, enabled });
  enable(a, true);
  enable(s.assistants[1], true);
  enable(a, true);
  const dispatch = () => {
    const id = cmd("task.create", {
      assistant: a.id,
      channel: s.channels[0].id,
      text: "整理报告",
    });
    return s.tasks.find((t) => t.id === id);
  };
  const first = dispatch();
  assert.deepEqual(
    first.skills.map((s) => s.version),
    [1],
  );
  const firstPrompt = promptFor(first, "");
  assert.match(firstPrompt, /工作技能《编辑规范》 v1/);
  assert.match(firstPrompt, /保留原始计量单位/);
  cmd("skill.update", {
    id: key,
    expectedVersion: 1,
    name: "编辑规范",
    body: "统一用米。",
  });
  assert.throws(
    () =>
      cmd("skill.update", {
        id: key,
        expectedVersion: 1,
        name: "编辑规范",
        body: "过期草稿",
      }),
    /新修订/,
  );
  const second = dispatch();
  assert.match(promptFor(second, ""), /统一用米/);
  assert.equal(promptFor(first, ""), firstPrompt);
  enable(a, false);
  assert.equal(dispatch().skills.length, 0);
  assert.deepEqual(s.assistants[1].skillIds, [key]);
  assert.equal(s.skills[0].versions.length, 2);
  const old = structuredClone(first);
  delete old.skills;
  assert.doesNotMatch(promptFor(old, ""), /工作技能/);
});
test("编辑助手可显式清空技能，旧客户端不传技能时保留绑定，空间间技能隔离", () => {
  const db = initial(),
    s = db.spaces[0],
    a = s.assistants[0];
  const cmd = (op, p) => runCommand(db, op, { space: s.id, ...p });
  const key = cmd("skill.create", {
    name: "导出规范",
    body: "# 说明\n采用 UTF-8。",
  });
  cmd("assistant.save", { ...a, skillIds: [key, key] });
  assert.deepEqual(a.skillIds, [key]);
  cmd("assistant.save", {
    id: a.id,
    name: "新名字",
    role: "编辑",
    engine: a.engine,
  });
  assert.deepEqual(a.skillIds, [key]);
  const other = cmd("space.create", { name: "第二空间" });
  assert.throws(
    () =>
      cmd("skill.update", {
        space: other,
        id: key,
        expectedVersion: 1,
        name: "越界",
        body: "无效",
      }),
    /不存在/,
  );
  assert.throws(
    () => cmd("assistant.save", { ...a, skillIds: ["outside-space"] }),
    /不存在/,
  );
  cmd("assistant.save", { ...a, skillIds: [] });
  assert.deepEqual(a.skillIds, []);
  assert.throws(
    () => cmd("skill.create", { name: "导出规范", body: "重复名称" }),
    /同名/,
  );
});
