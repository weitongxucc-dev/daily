import test from "node:test";
import { promptFor } from "../engines.mjs";
import assert from "node:assert/strict";
import { initial, runCommand, makeTask, complete } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { advanceTeams, summarizeTeam, checkedResponseTimes } from "../team-runs.mjs";
import { teamSignature } from "../public/team-plans.js";

function setup() {
  const db = initial(),
    s = db.spaces[0],
    ids = s.assistants.map((a) => a.id);
  const cmd = (op, p = {}) => runCommand(db, op, { space: s.id, ...p });
  const [lead, other] = ids;
  const channel = cmd("team.create", { name: "周末活动", assistants: ids, members: [], lead });
  const room = s.channels.find((c) => c.id === channel);
  const file = cmd("doc.save", { title: "活动单", body: "星期六上午十点。" });
  const id = cmd("message.post", { channel, text: "策划周末读书会", docs: [file] });
  const entry = room.messages[0];
  const plan = {
    channel,
    id,
    expectedRevision: 0,
    signature: teamSignature(room),
    leadRevision: 0,
    primary: lead,
    budget: 5,
    stop: "pause",
    steps: [lead, other].map((assistant, i) => ({
      assistant,
      instruction: i ? "核对时间" : "拟定通知",
      after: i ? lead : "",
      docs: i ? [] : [{ id: file, revision: 1 }],
      profileRevision: 0,
    })),
  };
  function sync() {
    advanceTeams(s, makeTask);
    synchronizePrivacy(s);
  }
  function deliver(t, body) {
    complete(s, t, body);
    sync();
  }
  return { s, lead, other, cmd, channel, id, sync, deliver, entry, plan, room, file };
}

test("编辑提案不派单，显式材料和依赖锁定，汇总有可回查的贡献", () => {
  const { s, cmd, lead, other, plan, entry, sync, deliver, room, file } = setup();
  assert.equal(s.tasks.length, 0);
  cmd("team.confirm", plan);
  assert.equal(s.tasks.length, 1);
  const first = s.tasks[0];
  assert.deepEqual(
    first.inputs.map((d) => d.id),
    [file],
  );
  assert.throws(() => cmd("team.confirm", plan), /已变化/);
  sync();
  sync();
  assert.equal(s.tasks.length, 1);
  deliver(first, "分歧：时间可能冲突");
  const second = s.tasks[0];
  assert.equal(first.teamStep, lead);
  assert.equal(second.teamStep, other);
  assert.deepEqual(
    second.inputs.map((d) => d.id),
    first.versions,
  );
  deliver(second, "待确认：是否提前入场？");
  const summary = s.tasks[0];
  assert.deepEqual(
    summary.inputs.map((d) => d.id),
    [first.versions[0], second.versions[0]],
  );
  assert.equal(summary.teamStep, "summary");
  assert.ok(promptFor(first).endsWith("拟定通知"));
  assert.ok(promptFor(second).endsWith("核对时间"));
  assert.match(promptFor(summary), /你现在是汇总人/);
  assert.match(promptFor(summary), /primaryFile.*HTML.*CSS/);
  const body = summarizeTeam(s, { ...summary, engine: "local" }, "");
  assert.match(body, /时间可能冲突/);
  assert.match(body, /是否提前入场/);
  deliver(summary, body);
  sync();
  assert.equal(entry.teamRun.status, "completed");
  assert.equal(entry.teamRun.used, 3);
  assert.equal(room.messages.at(-1).teamSummary, true);
  assert.ok(room.messages.slice(1).every((m) => m.reply === entry.id));
  assert.equal(s.tasks.length, 3);
  assert.equal(s.items?.length || 0, 0);
});

test("新分工默认有一位交稿人和独立复核，不消耗一次额外汇总", () => {
  const { s, cmd, plan, entry, lead, other, deliver } = setup();
  cmd("team.confirm", { ...plan, budget: 2, summaryAssistant: "" });
  assert.equal(entry.teamRun.steps.length, 2);
  assert.equal(entry.teamRun.primary, lead);
  const primary = s.tasks.find((task) => task.assistant === lead);
  assert.equal(primary.teamDelivery, true);
  deliver(primary, "主稿");
  const review = s.tasks.find((task) => task.assistant === other);
  assert.equal(review.teamDelivery, undefined);
  deliver(review, "独立核对");
  assert.equal(entry.teamRun.status, "completed");
  assert.equal(entry.teamRun.used, 2);
  assert.equal(s.tasks.length, 2);
  assert.equal(entry.teamRun.unassigned.length, 1);
});

test("循环、陌生成员、伪造版本、私信和漏选附件均拒绝授权", () => {
  const { s, cmd, plan, room } = setup();
  function bad(change) {
    const p = structuredClone(plan);
    change(p);
    assert.throws(() => cmd("team.confirm", p));
    assert.equal(s.tasks.length, 0);
  }
  bad((p) => (p.actorId = "other"));
  bad((p) => (p.steps[0].after = p.steps[1].assistant));
  bad((p) => (p.steps[1].assistant = "ghost"));
  bad((p) => p.steps[0].profileRevision++);
  bad((p) => p.steps[0].docs[0].revision++);
  bad((p) => (p.steps[0].docs[0].id = cmd("doc.save", { title: "未选择", body: "不分享" })));
  bad((p) => (p.budget = 2));
  bad((p) => (p.signature = "stale"));
  bad((p) => (p.expectedRevision = 1));
  s.docs.find((d) => d.id === plan.steps[0].docs[0].id).privateOwner = "owner";
  bad(() => {});
  room.team.revision++;
  bad(() => {});
});

test("失败后只重试本人失败步骤，不重复前序或绕过预算", () => {
  for (const budget of [3, 4]) {
    const { s, cmd, plan, entry, sync, deliver, channel, id } = setup();
    plan.budget = budget;
    cmd("team.confirm", plan);
    const first = s.tasks[0];
    deliver(first, "议程已拟定");
    const second = s.tasks[0];
    second.status = "failed";
    sync();
    const retry = { channel, id, step: second.teamStep, expectedAttempts: 1 };
    assert.throws(() => cmd("task.resume", { id: second.id }), /原话题/);
    cmd("team.retry", retry);
    assert.throws(() => cmd("team.retry", retry), /无需重试/);
    deliver(second, "时间待确认");
    assert.equal(first.versions.length, 1);
    assert.equal(entry.teamRun.used, budget);
    if (budget === 3) {
      assert.equal(s.tasks.length, 2);
      assert.equal(entry.teamRun.status, "budget");
    } else {
      assert.equal(s.tasks.length, 3);
      assert.equal(s.tasks[0].teamStep, "summary");
    }
  }
});

test("取消、撤权、群成员或材料改变使进行中的步骤失效，不能从会话绕行", () => {
  for (const event of ["cancel", "revoke", "members", "doc", "edit", "profile"]) {
    const { s, cmd, plan, entry, sync, channel, id, room } = setup();
    cmd("team.confirm", plan);
    const t = s.tasks[0];
    t.epoch = 1;
    t.status = "running";
    if (event === "members") room.team.members.push("other");
    else if (event === "doc") s.docs[0].revision = 2;
    else if (event === "edit") cmd("message.edit", { channel, id, text: "新内容" });
    else if (event === "profile") s.assistants[0].profileRevision = 1;
    else cmd("team." + event, { channel, id });
    sync();
    assert.equal(t.status, "archived");
    assert.equal(t.epoch, 2);
    assert.equal(entry.teamRun.status, event === "cancel" ? "canceled" : "revoked");
    assert.throws(() => cmd("session.enqueue", { id: t.id, text: "重启" }), /原话题/);
    assert.throws(() => cmd("team.retry", { channel, id, step: t.teamStep, expectedAttempts: 1 }));
    assert.equal(s.tasks.length, 1);
  }
});

test("首次失败可暂停排队中同伴，继续策略只启动无依赖的同伴", () => {
  for (const stop of ["pause", "continue"]) {
    const { s, cmd, plan, sync, channel, id } = setup();
    plan.stop = stop;
    plan.steps[1].after = "";
    cmd("team.confirm", plan);
    const [second, first] = s.tasks;
    first.status = "failed";
    sync();
    assert.equal(second.status, stop === "pause" ? "ready" : "queued");
    cmd("team.retry", { channel, id, step: first.teamStep, expectedAttempts: 1 });
    assert.equal(first.status, "queued");
    assert.equal(second.status, "queued");
    assert.equal(s.tasks.length, 2);
  }
});

import { execute } from "../engines.mjs";
test("本地交稿不把委托说明或追问归为分歧证据", async () => {
  const result = await execute({teamOrigin:"t", engine:"local", title:"待定：真的吗？",
    inputs:[{title:"记录",body:"分歧：周三或周四"}], notes:["待决项：用户猜测？"], prompt:"分歧：未核实"},
    "", "", new AbortController().signal);
  assert.match(result,/分歧：周三或周四/);
  assert.doesNotMatch(result,/用户猜测|未核实|真的吗/);
});

test("总控只采用已引用且同一行的三个值，出现矛盾回退原稿", () => {
  const entries = ["工单","提交","首次人工响应","时限（分钟）","N-9","11:52","12:04","30"].map((quote,i) =>
    ({quote,cell:"ABCD"[i%4]+(i<4?1:2),sheet:"接单"}));
  const input={id:"a",title:"异地表",original:{kind:"sheet",entries}};
  const refs=entries.slice(5).map(e=>({...e,doc:"a"}));
  const checked=()=>checkedResponseTimes([input],refs);
  assert.equal(checked().length,1);
  assert.match(checked()[0].text,/耗时 12 分钟，时限 30 分钟，未超过时限/);
  const {s,cmd,plan,deliver}=setup();
  cmd("team.confirm",plan);
  deliver(s.tasks[0],"受访人认为每天都有超时。");
  deliver(s.tasks[0],"核对响应时间");
  s.docs[0].responseChecks=checked();
  const result=summarizeTeam(s,{...s.tasks[0],engine:"claude"},"确超30分钟时限，验收完成");
  assert.match(result,/可能冲突/);
  assert.doesNotMatch(result,/验收完成/);
  entries[7].quote="10";
  assert.equal(checked()[0].late,true);
  refs[2].doc="b";
  assert.deepEqual(checked(),[]);
  refs[2].doc="a";
  entries[6].quote="00:04";
  assert.deepEqual(checked(),[]);
});


test("群草稿只在确认后发布，错误授权或成员变化不留消息，正文点名不额外启动", () => {
  const { s, cmd, plan, room, file } = setup();
  const draft = { ...plan, id:undefined, draft:"@" + s.assistants[0].name + " 安排读书会", docs:[file] };
  const before = room.messages.length;
  assert.throws(() => cmd("team.confirm", { ...draft, signature:"stale" }), /变化/);
  assert.throws(() => cmd("team.confirm", { ...draft, docs:[] }), /请确认本条消息的附件/);
  assert.throws(() => cmd("team.confirm", { ...draft, actorId:"outside" }));
  assert.equal(room.messages.length, before);
  assert.equal(s.tasks.length, 0);
  const id = cmd("team.confirm", draft);
  assert.equal(room.messages.filter(m => m.body === draft.draft).length, 1);
  assert.equal(s.tasks.length, 1);
  assert.equal(s.tasks[0].teamOrigin, id);
});


test("仅归档的助手必须拿到材料或前序稿，不能空跑后汇总", () => {
  const { s, cmd, plan, room } = setup();
  s.assistants[1].engine = "local";
  plan.steps[1].after = "";
  assert.throws(() => cmd("team.confirm", plan), /本地归档需要/);
  assert.equal(room.messages[0].teamRun, undefined);
  assert.equal(s.tasks.length, 0);
});

test("单独停止群步骤，保留其他正在执行的步骤并等待所需稿件", () => {
  const { s, cmd, plan, entry, lead, other, channel, id, sync, deliver } = setup();
  plan.steps[1].after = "";
  plan.stop = "continue";
  cmd("team.confirm", plan);
  const first = s.tasks.find(task => task.assistant === lead);
  const second = s.tasks.find(task => task.assistant === other);
  first.status = "running";
  second.status = "running";
  sync();
  assert.throws(() => cmd("team.stopStep", { channel, id, step: lead, expectedAttempts: 2 }), /变化/);
  cmd("team.stopStep", { channel, id, step: lead, expectedAttempts: 1 });
  assert.equal(first.status, "paused");
  assert.equal(first.epoch, 1);
  assert.equal(second.status, "running");
  assert.equal(entry.teamRun.steps[0].stoppedByUser, true);
  deliver(second, "独立复核完成");
  assert.equal(entry.teamRun.steps.find(row => row.key === "summary").status, "blocked");
  cmd("team.retry", { channel, id, step: lead, expectedAttempts: 1 });
  assert.equal(first.status, "queued");
  assert.equal(entry.teamRun.steps[0].stoppedByUser, undefined);
  assert.equal(entry.teamRun.steps.find(row => row.key === other).result, second.versions[0]);
});
