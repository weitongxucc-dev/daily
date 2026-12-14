import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { applyCollectionCards } from "../fde-loops.mjs";
import { beginDelegation } from "../delegation.mjs";
import { manageSpace } from "../access.mjs";
import { editLibrary } from "../library.mjs";
import { applyFdeResponse } from "../host.mjs";
import { initial, runCommand, makeTask, complete } from "../model.mjs";
import { authorizeContent, scopedSpace, synchronizePrivacy } from "../privacy.mjs";

function scenario() {
  const state = initial(), space = state.spaces[0], channel = space.channels[0].id;
  const cmd = (op, p) => runCommand(state, op, { space: space.id, actorId: "owner", ...p });
  const id = cmd("loop.create", { title: "续费漏单" });
  return { space, channel, cmd, id, loop: space.loops.find((row) => row.id === id) };
}

function diagnosis(version, changes = {}) {
  return {
    expectedVersion: version,
    summary: "以可续约合同为分母，交接记录缺少确认",
    options: [
      { kind: "process", title: "每日交接复核", description: "设当班交接岗" },
      { kind: "software", title: "系统提示", description: "保存待处理提示" },
    ],
    selectedOptionIndex: 0,
    acceptanceMetric: { definition: "漏单数 / 可续约合同数", baseline: "8/40", observationWindow: "两周" },
    draftIssues: [{ title: "调整交接制度" }, { title: "增加待处理列表回归用例" }],
    ...changes,
  };
}

test("负责人用冻结引文定案，保留原稿并校验闭环当前版本与确认人", () => {
  const { space, channel, cmd, id, loop } = scenario();
  cmd("loop.diagnosisUpdate", { id, ...diagnosis(0) });
  cmd("loop.generateIssues", { id, channel, expectedVersion: 1 });
  const item = space.items[0];
  const owner = manageSpace(space, "member.save", { name: "现场负责人", role: "member" });
  cmd("item.update", { ...item, owner, expectedRevision: item.revision });
  const doc = cmd("doc.save", { title: "工单日志", body: "当日工单\n09:00 提交，09:12 首次人工响应。" });
  const reviewId = cmd("item.inviteReviewer", { id: item.id, assistant: space.assistants[0].id,
    docs: [doc], revisions: { [doc]: 1 }, text: "请核对首次响应时限" });
  const task = beginDelegation(space, item, makeTask, reviewId);
  complete(space, task, "审查一稿");
  complete(space, task, "审查二稿");
  editLibrary(space, "doc.edit", { id: doc, actorId: owner, actorName: "现场负责人", expectedRevision: 1, title: "订正后的日志", body: "新版记录" });
  const decide = (params) => cmd("item.decideReview", { id: item.id, reviewId, draft: task.versions[0],
    expectedRevision: item.revision, actorId: owner, actorName: "现场负责人", expectedDiagnosisVersion: loop.diagnosisDoc.version,
    citations: [{ doc, line: 2 }], outcome: "partial", reason: "补正有直接证据的样本", summary: "样本未超时", ...params });
  assert.throws(() => decide({ actorId: "owner" }), /负责人/);
  assert.throws(() => decide({ actorId: task.assistant }), /负责人/);
  assert.throws(() => decide({ expectedDiagnosisVersion: 0 }), /更新/);
  assert.throws(() => decide({ reason: " " }), /理由/);
  assert.throws(() => decide({ citations: [] }), /原文/);
  assert.equal(item.decisions, undefined);
  const decision = decide({});
  assert.equal(loop.diagnosisDoc.summary, "样本未超时");
  assert.equal(loop.diagnosisDoc.version, 2);
  assert.equal(item.fdeSnapshot.diagnosisVersion, 1);
  const first = structuredClone(item.decisions[0]);
  assert.deepEqual([first.id, first.draft, first.actor, first.before.summary], [decision, task.versions[0], owner, item.fdeSnapshot.summary]);
  assert.deepEqual(first.citations, [{ doc, title: "工单日志", revision: 1, line: 2, quote: "09:00 提交，09:12 首次人工响应。" }]);
  decide({ outcome: "retain", draft: task.versions[1], summary: "不应覆盖", reason: "新稿继续支持当前结论" });
  assert.deepEqual(item.decisions[0], first);
  assert.deepEqual(item.decisions[1].after, first.after);
  assert.equal(loop.diagnosisDoc.version, 2);
  assert.equal(loop.verification.decision, "pending");
});

test("现场验收观察绑定共享任务、交付稿次和网页，重试保留同一证据", () => {
  const { space, cmd, id, loop } = scenario();
  const bot = space.assistants[0], room = space.channels[0];
  const task = makeTask(space, room, bot, "复核报表");
  const path = "报告/index.html";
  complete(space, task, "初稿", [{ path, text: "12 个" }, { path: "../旧稿.htm", text: "不应引用" }]);
  complete(space, task, "定稿", [{ path, text: "18 个" }]);
  const other = makeTask(space, room, bot, "另一会话");
  const observation = { id, task: task.id, sourceDocId: task.versions[0], sourceRevision: 1,
    pagePath: path, stance: "contradicting", observationType: "record", expected: "18 个", observation: "12 个" };
  const record = (change) => cmd("loop.evidenceAdd", { ...observation, ...change });
  const first = record();
  assert.equal(record({ expected: "  18 个" }), first);
  assert.equal(loop.evidence.length, 1);
  assert.deepEqual([loop.evidence[0].sourceTaskId, loop.evidence[0].sourceRevision, loop.evidence[0].pagePath,
    loop.evidence[0].recordedBy], [task.id, 1, path, "owner"]);
  for (const invalid of [{ task: other.id }, { sourceRevision: 2 }, { sourceDocId: task.versions[1] },
    { pagePath: "../旧稿.htm" }, { pagePath: "missing.html" }, { expected: " " }, { observation: "" }])
    assert.throws(() => record(invalid));
  assert.notEqual(record({ stance: "limitation", observation: "仅显示部分记录" }), first);
  synchronizePrivacy(space);
  const dm = makeTask(space, space.channels.find((r) => r.assistantId === bot.id), bot, "私信网页");
  complete(space, dm, "初稿", [{ path, text: "私信正文" }]);
  assert.throws(() => record({ task: dm.id, sourceDocId: dm.versions[0] }), /共享/);
  assert.equal(loop.evidence.length, 2);
});

test("同空间并行闭环、阶段跳转、采集卡派发与回填、反证追加", () => {
  const { space, cmd, id, loop } = scenario();
  const other = cmd("loop.create", { title: "工单响应延误" });
  assert.notEqual(other, id);
  cmd("loop.stage", { id, stage: "cocreate" });
  cmd("loop.stage", { id, stage: "collect" });
  assert.equal(loop.stage, "collect");
  assert.equal(space.loops.find((row) => row.id === other).stage, "intake");

  const document = cmd("doc.save", { title: "访谈笔记", body: "第 4 行记录当班同事陈述" });
  const response = {
    collect: [{ kind: "interview", title: "交接访谈", prompt: "询问谁核验分母", why: "核对统计口径" }],
    graphProposals: [{ kind: "term", title: "分母", evidenceRefs: [{ sourceDocId: document, location: "L4" }] }],
  };
  const profile = space.assistants[0], fieldActions = ["collect", "propose"];
  cmd("assistant.save", { id: profile.id, name: profile.name, role: profile.role, engine: profile.engine,
    expectedRevision: profile.profileRevision || 0, fieldActions, confirmFieldActions: fieldActions });
  const task = { id: "agent-run", assistant: profile.id, fieldActions, fde: { loopId: id } };
  assert.match(applyFdeResponse(space, { ...task, comparisonOf: "baseline" }, response).join(" "), /对照稿/);
  assert.equal(loop.collectionCards.length, 0);
  assert.equal(space.pendingProposals.length, 0);
  assert.match(applyFdeResponse(space, task, response).join(" "), /现场采集卡.*图谱提案/);
  assert.equal(space.pendingProposals[0].sourceRunId, task.id);
  assert.deepEqual(space.enterpriseGraph.nodes, []);
  applyFdeResponse(space, { ...task, privateOwner: "owner" }, response);
  assert.equal(space.pendingProposals.length, 1);
  assert.equal(loop.collectionCards.length, 1);
  const card = loop.collectionCards[0].id;
  cmd("loop.cardRespond", {
    id, cardId: card, status: "fulfilled", responseText: "实际由当班同事确认",
    attachmentDocIds: [document, document],
  });
  assert.deepEqual(loop.collectionCards[0].attachmentDocIds, [document]);
  assert.ok(loop.collectionCards[0].fulfilledAt);
  assert.equal(loop.collectionCards[0].sourceRunId, "agent-run");
  cmd("loop.cardRespond", { id, cardId: card, status: "unavailable", responseText: "原始录音已过保管期" });
  assert.equal(loop.collectionCards[0].fulfilledAt, null);
  assert.throws(() => applyCollectionCards(loop, [
    { kind: "recording", prompt: "上传录音", why: "定位原文" }, { kind: "unknown" },
  ], "invalid"), /采集类别/);
  assert.equal(loop.collectionCards.length, 1);
  const sourceDocId = document;
  cmd("loop.evidenceAdd", { id, sourceDocId, location: "08:42", stance: "supporting", observationType: "statement" });
  const first = structuredClone(loop.evidence[0]);
  cmd("loop.evidenceAdd", { id, sourceDocId, location: "L4-9", stance: "contradicting", observationType: "record" });
  assert.deepEqual(loop.evidence[0], first);
  assert.equal(loop.evidence[1].stance, "contradicting");
  assert.throws(() => cmd("loop.evidenceAdd", {
    id, sourceDocId: "foreign", location: "L2", stance: "limitation", observationType: "unknown",
  }), /来源资料不存在/);
  cmd("loop.update", { id: other, title: "工单处理时长" });
  cmd("loop.delete", { id: other });
  assert.equal(scopedSpace(space, "owner").loops.length, 1);
});

test("来源批注冻结旧版选段与意见，重复引用不会产生第二条证据", () => {
  const { cmd, space, id, loop } = scenario();
  const sourceDocId = cmd("doc.save", { title: "访谈", body: "原始材料" });
  const source = space.docs.find((d) => d.id === sourceDocId);
  source.comments = [{ id: "note", revision: 1, start: 2, end: 4, quote: "材料", note: "客户已核实" }];
  source.revision = 2;
  const payload = { id, sourceDocId, commentId: "note", stance: "supporting", observationType: "record",
    observation: "错误的观察", location: "伪造位置" };
  const ev = cmd("loop.evidenceAdd", payload);
  assert.equal(cmd("loop.evidenceAdd", payload), ev);
  const [row] = loop.evidence;
  assert.equal(loop.evidence.length, 1);
  assert.deepEqual([row.sourceRevision, row.start, row.end, row.quote, row.observation], [1, 2, 4, "材料", "客户已核实"]);
  assert.throws(() => cmd("loop.evidenceAdd", { ...payload, commentId: "unknown" }), /批注不存在/);
});

test("定案按版本拆出真实事项，完成所有事项仍待业务验证，人工消项后可重开", () => {
  const { space, cmd, id, loop, channel } = scenario();
  assert.throws(() => cmd("loop.generateIssues", { id, channel, expectedVersion: 0 }), /选定方案/);
  cmd("loop.diagnosisUpdate", { id, ...diagnosis(0) });
  assert.equal(loop.diagnosisDoc.version, 1);
  const sourceDocId = cmd("doc.save", { title: "合同台账", body: "40 份可续约，8 份漏单" });
  cmd("loop.evidenceAdd", { id, sourceDocId, location: "L1", stance: "supporting", observationType: "record" });
  cmd("loop.generateIssues", { id, channel, expectedVersion: 1 });
  cmd("loop.generateIssues", { id, channel, expectedVersion: 1 });
  cmd("loop.agreeAcceptance", {
    id, expectedVersion: 1, expectedRevision: loop.revision, mode: "quantitative",
    comparison: "lte", targetValue: 0.05, requiredSamples: 40,
    observeUntil: "2020-02-01T00:00:00Z", reviewer: "owner",
  });
  assert.equal(space.items.length, 2);
  assert.equal(loop.stage, "deliver_verify");
  for (const itemId of loop.linkedIssueIds) cmd("item.resolve", { id: itemId });
  assert.ok(space.items.every((item) => item.status === "done"));
  assert.equal(loop.stage, "deliver_verify");
  assert.equal(loop.verification.decision, "pending");
  assert.equal(loop.verification.decidedAt, null);
  cmd("loop.diagnosisUpdate", { id, ...diagnosis(1, { summary: "第二版诊断" }) });
  assert.equal(loop.diagnosisDoc.version, 2);
  assert.equal(space.items[0].diagnosisVersion, 1);
  assert.equal(space.items[0].fdeSnapshot.option.kind, "process");
  assert.deepEqual(space.items[0].fdeSnapshot.evidence, loop.evidence);
  assert.throws(() => cmd("loop.generateIssues", { id, channel, expectedVersion: 1 }), /方案已更新/);
  assert.throws(() => cmd("loop.stage", { id, stage: "closed" }), /人工验收/);
  const verified = {
    id, expectedRevision: loop.revision, decision: "closed", baseline: "8/40", observed: "1/40",
    sampleCount: 40, requiredSamples: 0, observedValue: 0.025, evidenceId: loop.evidence[0].id,
    clientFeedback: "业务负责人认可",
  };
  assert.throws(() => cmd("loop.verify", { ...verified, sampleCount: 39 }), /样本数/);
  assert.throws(() => cmd("loop.verify", { ...verified, observedValue: 0.2 }), /尚未达标/);
  assert.throws(() => cmd("loop.verify", { ...verified, actorId: "other" }), /验收人/);
  cmd("loop.verify", verified);
  assert.equal(loop.stage, "closed");
  assert.equal(loop.verification.decidedBy, "owner");
  assert.equal(loop.verification.requiredSamples, 40);
  assert.equal(loop.verification.plan.diagnosisVersion, 1);
  assert.ok(loop.verification.decidedAt);
  cmd("loop.stage", { id, stage: "cocreate", expectedRevision: loop.revision });
  assert.equal(loop.verification.decision, "iterate");
  assert.equal(loop.verificationHistory[0].decision, "closed");
  assert.equal(loop.stage, "cocreate");
  cmd("loop.delete", { id });
  assert.equal(scopedSpace(space, "owner").loops.length, 0);
  assert.equal(space.items[0].fdeSnapshot.diagnosisVersion, 1);
});

test("客户消息建闭环可重试，私信正文和来源只返回本人，可共享标题须明确确认", () => {
  const { space, cmd, channel } = scenario();
  synchronizePrivacy(space);
  const source = cmd("message.send", { channel, text: "客户审批太慢" });
  const id = cmd("message.createLoop", { id: source, channel });
  assert.equal(cmd("message.createLoop", { id: source, channel }), id);
  const loop = space.loops.find((entry) => entry.id === id);
  assert.equal(loop.title, "客户审批太慢");
  assert.equal(loop.intakeMessages[0].body, "客户审批太慢");
  assert.equal(loop.intakeMessages[0].source.id, source);
  const dm = space.channels.find((room) => room.privateOwner === "owner").id;
  const message = cmd("message.send", { channel: dm, text: "只在私信出现的资料" });
  const args = { id: message, channel: dm, title: "交接流程改进" };
  assert.throws(() => cmd("message.createLoop", args), /确认受众/);
  assert.throws(() => cmd("message.createLoop", { ...args, actorId: "other", confirmSharedTitle: true }), /其他成员/);
  const privateIntake = cmd("message.createLoop", { ...args, confirmSharedTitle: true });
  const project = scopedSpace(space, "other").loops.find((entry) => entry.id === privateIntake);
  assert.equal(project.title, args.title);
  assert.equal(project.createdFromMessage, null);
  assert.deepEqual(project.intakeMessages, []);
  const taskId = cmd("loop.startSession", { id: privateIntake, channel, assistant: space.assistants[0].id, text: "梳理共享线索" });
  assert.deepEqual(space.tasks.find((t) => t.id === taskId).fde.intakeMessages, []);
});

test("阻止空线索消项，定量观察有截止日期，定性签收保留约定版本和依据", () => {
  const { space, cmd, id, loop } = scenario();
  const close = (extra = {}) => cmd("loop.verify", { id, decision: "closed", expectedRevision: loop.revision,
    baseline: "基线", observed: "现场确认", ...extra });
  assert.throws(close, /约定业务验收/);
  cmd("loop.diagnosisUpdate", { id, ...diagnosis(0) });
  const agree = (extra) => cmd("loop.agreeAcceptance", { id, expectedRevision: loop.revision, expectedVersion: 1, ...extra });
  const quantitative = { mode: "quantitative", comparison: "gte", requiredSamples: 3,
    targetValue: 80, observeUntil: "2199-01-01T00:00:00Z" };
  agree(quantitative);
  assert.throws(() => close({ sampleCount: 3, observedValue: 92 }), /观察期/);
  agree({ mode: "qualitative" });
  assert.equal(loop.acceptanceHistory.length, 2);
  assert.throws(close, /定性签收意见/);
  assert.throws(() => close({ clientFeedback: "客户签收" }), /依据/);
  const doc = cmd("doc.save", { title: "客户签收", body: "验收记录" });
  const evidenceId = cmd("loop.evidenceAdd", { id, sourceDocId: doc, location: "L1", stance: "supporting", observationType: "record" });
  close({ clientFeedback: "复核通过", evidenceId });
  assert.equal(loop.verification.plan.mode, "qualitative");
  assert.equal(loop.verification.evidence.sourceDocId, doc);
  assert.equal(loop.verification.baseline, "8/40");
});

test("任意消息保留来源引用，私信线索限定给当前成员，共享会话拒绝接收私信", () => {
  const { space, cmd, id, loop, channel } = scenario();
  synchronizePrivacy(space);
  const privateChannel = space.channels.find((room) => room.privateOwner === "owner").id;
  const privateMessage = cmd("message.send", { channel: privateChannel, text: "私密线索" });
  const sharedMessage = cmd("message.send", { channel, text: "共享线索" });
  cmd("message.toLoop", { id: privateMessage, channel: privateChannel, to: id });
  cmd("message.toLoop", { id: sharedMessage, channel, to: id });
  cmd("message.toLoop", { id: sharedMessage, channel, to: id });
  assert.equal(loop.intakeMessages.length, 2);
  assert.deepEqual(scopedSpace(space, "teammate").loops[0].intakeMessages.map((entry) => entry.source.id), [sharedMessage]);
  const assistant = cmd("assistant.installMarket", { kind: "role", id: "fde-lead", engine: "codex" });
  const task = cmd("loop.startSession", { id, channel, assistant, text: "列出采集卡" });
  assert.deepEqual(loop.linkedSessionIds, [task]);
  assert.equal(space.tasks[0].fde.intakeMessages[0].source.id, sharedMessage);
  assert.throws(() => authorizeContent(space, "owner", "message.toSession", {
    channel: privateChannel, id: privateMessage, to: task,
  }), /私信内容/);
  const queue = cmd("message.toSession", { channel, id: sharedMessage, to: task });
  assert.equal(space.tasks[0].followups[0].sourceMessage.id, sharedMessage);
  assert.equal(space.tasks[0].messageSources[0].queueId, queue);
});

async function start(data) {
  const child = spawn(process.execPath, [
    fileURLToPath(new URL("./host-fixture.mjs", import.meta.url)), "--regression-license",
  ], {
    env: { ...process.env, DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  let output = "", stderr = "";
  child.stderr.on("data", (chunk) => stderr += chunk);
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(Error("宿主启动超时 " + stderr));
    }, 10000);
    child.once("exit", () => { clearTimeout(timer); reject(Error(stderr)); });
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const found = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (found) { clearTimeout(timer); resolve(found[0]); }
    });
  });
  return { base, async stop() {
    if (child.exitCode !== null || child.signalCode) return;
    const done = once(child, "exit");
    child.kill();
    await done;
  } };
}

test("重启真实宿主恢复闭环、采集答复、事项快照、确认图谱和待确认提案", async () => {
  const data = mkdtempSync(join(tmpdir(), "daily-fde-restart-"));
  let host;
  try {
    host = await start(data);
    const read = async (route) => {
      const response = await fetch(host.base + route);
      assert.equal(response.status, 200);
      return response.json();
    };
    const space = (await read("/api/state")).spaces[0];
    const cmd = async (op, params) => {
      const response = await fetch(host.base + "/api/command", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op, requestId: randomUUID(), params: { space: space.id, ...params } }),
      });
      const result = await response.json();
      assert.equal(response.status, 200, result.error);
      return result.id;
    };
    const id = await cmd("loop.create", { title: "真实宿主重启" });
    const sourceDocId = await cmd("doc.save", { title: "生产台账", body: "需要复核业务数据" });
    const cardId = await cmd("loop.cardAdd", { id, kind: "document", prompt: "上传生产台账", why: "核验" });
    await cmd("loop.cardRespond", { id, cardId, status: "fulfilled", attachmentDocIds: [sourceDocId] });
    await cmd("loop.diagnosisUpdate", { id, ...diagnosis(0) });
    await cmd("loop.generateIssues", { id, channel: space.channels[0].id, expectedVersion: 1 });
    const reference = { kind: "term", detail: { definition: "批次复核" }, evidenceRefs: [{ sourceDocId, location: "L1" }] };
    const proposal = await cmd("graph.propose", { ...reference, title: "交接复核" });
    await cmd("graph.confirm", { id: proposal });
    const pending = await cmd("graph.propose", { ...reference, title: "草稿术语" });
    const before = (await read("/api/loops?space=" + space.id + "&id=" + id)).loop;
    await host.stop();
    host = await start(data);
    const restored = (await read("/api/state")).spaces[0];
    assert.deepEqual(restored.loops[0], before);
    assert.ok(restored.items.every((item) => item.diagnosisVersion === 1));
    assert.equal(restored.pendingProposals[0].id, pending);
    const query = await read("/api/graph?space=" + space.id + "&kind=term");
    assert.deepEqual(query.nodes.map((node) => node.title), ["交接复核"]);
    assert.equal(query.nodes[0].evidenceRefs[0].sourceTitle, "生产台账");
  } finally {
    await host?.stop();
    rmSync(data, { recursive: true, force: true });
  }
});

test("Windows 优先使用 PATH 中的 PDF 取文工具，也可发现 Git 安装目录", { skip: process.platform !== "win32" }, async () => {
  const { pdfTextCommand } = await import("../fde-inputs.mjs");
  const root = mkdtempSync(join(tmpdir(), "daily-pdf-command-"));
  try {
    const env = { ProgramFiles: root, PATH: "" };
    assert.equal(pdfTextCommand(env), "pdftotext");
    for (const folder of [join(root, "Git", "mingw64", "bin"), join(root, "Git", "ucrt64", "bin"), join(root, "PDF Tools")]) {
      mkdirSync(folder, { recursive: true });
      const file = join(folder, "pdftotext.exe");
      writeFileSync(file, "");
      if (folder.endsWith("PDF Tools")) env.PATH = '"' + folder + '"';
      assert.equal(pdfTextCommand(env), file);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("取证读取实际 PDF 文本层和 XLSX 单元格并保留原始资料 ID", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const { mkdirSync, readFileSync } = await import("node:fs");
  const { hydrateEvidenceInputs, pdfTextCommand } = await import("../fde-inputs.mjs");
  const { saveMedia } = await import("../media.mjs");
  const python = process.platform === "win32" ? "python" : "python3";
  if (spawnSync(python, ["-V"]).error || spawnSync(pdfTextCommand(), ["-v"]).error) {
    t.skip("测试需可用的 pdftotext 与 Python 3");
    return;
  }
  const directory = mkdtempSync(join(tmpdir(), "daily-evidence-files-"));
  try {
    const workbook = join(directory, "test.xlsx");
    const fixture = spawnSync(python, ["-I", "-c", `
from zipfile import ZipFile
import sys
with ZipFile(sys.argv[1], "w") as book:
    book.writestr("xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Contracts" r:id="s1"/></sheets></workbook>')
    book.writestr("xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="s1" Target="worksheets/sheet1.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/></Relationships>')
    book.writestr("xl/worksheets/sheet1.xml", '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="4"><c r="C4" t="inlineStr"><is><t>Denominator</t></is></c><c r="D4"><f>1+39</f><v>40</v></c></row></sheetData></worksheet>')
`, workbook], { encoding: "utf8" });
    assert.equal(fixture.status, 0, fixture.stderr);
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ];
    const stream = "BT /F1 14 Tf 20 200 Td (Policy: Count eligible contracts.) Tj ET";
    objects.push("<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream");
    let pdf = "%PDF-1.4\n";
    const offsets = objects.map((object, index) => {
      const offset = pdf.length;
      pdf += (index + 1) + " 0 obj\n" + object + "\nendobj\n";
      return offset;
    });
    const xref = pdf.length;
    pdf += "xref\n0 6\n0000000000 65535 f \n" + offsets.map((offset) =>
      String(offset).padStart(10, "0") + " 00000 n \n").join("") +
      "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
    mkdirSync(join(directory, "blobs"), { recursive: true });
    const docs = [
      saveMedia(directory, Buffer.from(pdf), "制度.pdf"),
      saveMedia(directory, readFileSync(workbook), "台账.xlsx"),
    ];
    const task = { inputs: docs.map(({ id, title, body }) => ({ id, title, body })) };
    await hydrateEvidenceInputs(directory, { docs }, task, new AbortController().signal);
    assert.match(task.inputs[0].body, /P1:L1 Policy: Count eligible contracts\./);
    assert.match(task.inputs[1].body, /\[Contracts\] C4=Denominator\s+D4=40/);
    assert.deepEqual(task.inputs.map((input) => input.id), docs.map((doc) => doc.id));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
