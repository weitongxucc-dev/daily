import assert from "node:assert/strict";
import test from "node:test";
import { authorize, publicSpace } from "../access.mjs";
import { initial, runCommand } from "../model.mjs";
import { synchronizePrivacy, authorizeContent } from "../privacy.mjs";
import { parsePlan } from "../public/desk-plans.js";
const now = Date.UTC(2032, 0, 1, 18);
test("自动化示例按宿主时区解析，可在确认前修改", () => {
  assert.deepEqual(
    parsePlan("每个工作日早上 9 点，总结昨天的提交", now, "Asia/Shanghai"),
    { prompt: "总结昨天的提交", cron: "0 9 * * 1-5", timeZone: "Asia/Shanghai" },
  );
  assert.deepEqual(parsePlan("每 30 分钟检查一次 CI，挂了就告诉我", now), {
    prompt: "检查一次 CI，挂了就告诉我",
    minutes: 30,
    at: now + 1800000,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  assert.deepEqual(
    parsePlan("明天下午 3 点提醒我回客户邮件", now, "Asia/Shanghai"),
    { prompt: "提醒我回客户邮件", at: Date.UTC(2032, 0, 3, 7), timeZone: "Asia/Shanghai" },
  );
  assert.deepEqual(parsePlan("每周一上午 10 点整理上周的周报", now), {
    prompt: "整理上周的周报",
    cron: "0 10 * * 1",
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  assert.equal(parsePlan("下个季度第一天统计销售"), null);
  assert.throws(() => parsePlan("每天 25 点检查"));
});
function hostFixture() {
  const db = initial(),
    s = db.spaces[0],
    channel = s.channels[0].id;
  const run = (op, p, actor = "owner") =>
    runCommand(db, op, { ...p, space: s.id, actorId: actor });
  return { s, channel, run, db };
}
test("归档与恢复留住创建者、运行记录，恢复后按需启用", () => {
  const { s, run, channel } = hostFixture();
  const job = run(
    "schedule.create",
    {
      prompt: "检查",
      channel,
      assistant: s.assistants[0].id,
      cron: "0 9 * * 1",
    },
    "a",
  );
  run("schedule.run", { id: job });
  run("schedule.archive", { id: job });
  assert.equal(s.schedules[0].active, false);
  assert.equal(s.schedules[0].createdById, "a");
  assert.equal(s.schedules[0].runs.length, 1);
  for (const op of ["schedule.run", "schedule.resume"])
    assert.throws(() => run(op, { id: job }), /归档/);
  run("schedule.restore", { id: job });
  assert.equal(s.schedules[0].active, false);
  run("schedule.resume", { id: job });
  assert.equal(s.schedules[0].active, true);
});
test("空间目标、个人视角、规则与手动工单重复导入", () => {
  const { s, channel, run } = hostFixture(),
    rule = run("item.ruleCreate", {
      keyword: "发版",
      owner: s.assistants[0].id,
    });
  const id = run("item.import", {
    url: "https://github.com/o/r/issues/1",
    title: "发版清单",
    channel,
  });
  assert.equal(s.items[0].owner, s.assistants[0].id);
  assert.equal(
    run("item.import", {
      url: "https://github.com/o/r/issues/1/",
      title: "发版清单修订",
      channel,
    }),
    id,
  );
  assert.equal(s.items.length, 1);
  assert.equal(s.items[0].title, "发版清单修订");
  assert.throws(
    () =>
      run("item.import", {
        url: "https://u:p@example.com/issues/2",
        title: "甲",
        channel,
      }),
    /工单/,
  );
  const goal = run("item.goalCreate", {
    title: "周五上线",
    criteria: "发布记录可查",
  });
  run("item.goalLink", { id, goal, expectedRevision: s.items[0].revision });
  assert.equal(s.items[0].goal, goal);
  assert.throws(
    () => run("item.goalLink", { id, goal: "another-space" }),
    /目标/,
  );
  run(
    "item.viewCreate",
    { title: "我的发版", query: "发版", owner: "mine", status: "" },
    "a",
  );
  assert.equal(publicSpace(s, { id: "a" }).itemViews.length, 1);
  assert.equal(publicSpace(s, { id: "b" }).itemViews.length, 0);
  assert.throws(
    () =>
      authorize({ id: "a", space: s.id, role: "member" }, "item.ruleCreate", {
        space: s.id,
      }),
    /管理员/,
  );
  const dm = s.channels.find((r) => r.assistantId);
  const privateItem = run("item.create", {
    title: "私信里的工作",
    channel: dm.id,
  });
  run("item.goalLink", { id: privateItem, goal });
  synchronizePrivacy(s);
  assert.ok(
    !publicSpace(s, { id: "b" }).items.some((i) => i.id === privateItem),
  );
  assert.throws(() =>
    authorizeContent(s, "b", "item.goalLink", { id: privateItem, goal }),
  );
  run("item.ruleRemove", { id: rule });
  assert.equal(s.itemRules.length, 0);
});
