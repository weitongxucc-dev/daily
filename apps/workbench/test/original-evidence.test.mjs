import assert from "node:assert/strict";
import test from "node:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { beginDelegation } from "../delegation.mjs";
import { attachmentReadings, citedDelivery, originalPrompt, indexReviewWorkbooks, saveRecognizedTranscript, saveTranscript } from "../fde-inputs.mjs";
import { saveMedia } from "../media.mjs";
import { containsModelAction, usesOriginalEvidence } from "../fde-inputs.mjs";
import { promptFor } from "../engines.mjs";
import { originalReplyFailed } from "../public/agent-turn.js";
import { host, seedEvidence, until } from "./network-fixture.mjs";
import { initial, runCommand, makeTask, complete } from "../model.mjs";
import { excelWorkbook } from "../public/office-export.js";

test("普通文件交付和现场任务保留原运行方式，附件核对保留角色和未撤权前稿", () => {
  const task = { chatAttachments: true, role: "访谈核对员", prompt: "核对原件", notes: [], inputs: [
    { title: "流程.pdf", sha: "pdf", body: "制度", files: [] },
  ] };
  assert.equal(usesOriginalEvidence(task), false);
  assert.match(promptFor(task, "上一稿"), /files/);
  task.inputs = [{ title: "访谈", original: { kind: "audio", entries: [{ stamp: "00:03", quote: "回忆" }] } }];
  assert.equal(usesOriginalEvidence({ ...task, fde: { loopId: "field" } }), false);
  const prompt = promptFor(task, "上一稿");
  assert.match(prompt, /访谈核对员/);
  assert.match(prompt, /上一稿/);
  assert.match(prompt, /"files"/);
  assert.doesNotMatch(promptFor({ ...task, revokedInputs: ["table"] }, "已撤回的数据"), /已撤回的数据/);
});

test("会议录音缺稿不能引用，补录需由原派活人确认准确版本且不覆盖首稿", () => {
  const state = initial(), s = state.spaces[0];
  const cmd = (op, p) => runCommand(state, op, { space: s.id, actorId: "sender", ...p });
  const audio = { id: "recording", title: "会议.wav", body: "仅有附件元数据",
    blob: { mime: "audio/wav", sha: "audio", duration: 20 } };
  s.docs.push(audio);
  const channel = s.channels.find(c => !c.assistantId);
  const assistant = s.assistants.find(a => a.engine === "local");
  const origin = cmd("message.post", { channel: channel.id, text: "@" + assistant.name + " 请记录分工", docs: [audio.id] });
  const task = s.tasks.find(t => t.origin === origin);
  const issued = structuredClone(task);
  const readings = attachmentReadings(s, issued);
  assert.equal(readings[0].pending, true);
  assert.equal(usesOriginalEvidence(issued), true);
  assert.match(promptFor(issued), /未读取录音/);
  assert.doesNotMatch(promptFor(issued), /仅有附件元数据/);
  assert.equal(citedDelivery("会议【出处1.1】", issued.inputs).citations.length, 0);
  complete(s, task, "本次未能核对会议内容", [], readings);
  assert.match(channel.messages.at(-1).body, /待补录音/);
  const args = { id: task.id, doc: audio.id, expectedRevision: 2, expectedVersion: task.versions[0] };
  saveTranscript(audio, { expectedRevision: 1, text: "00:04 下周复盘" });
  assert.equal(task.inputs[0].original, undefined);
  assert.throws(() => cmd("session.useTranscript", { ...args, actorId: "other" }), /仅派活人/);
  assert.throws(() => cmd("session.useTranscript", { ...args, expectedVersion: "old" }), /新版/);
  saveTranscript(audio, { expectedRevision: 2, text: "00:04 周五复盘" });
  assert.throws(() => cmd("session.useTranscript", args), /转录已变更/);
  assert.equal(task.status, "review");
  args.expectedRevision = 3;
  cmd("session.useTranscript", args);
  assert.equal(task.status, "queued");
  assert.equal(task.inputs[0].revision, 3);
  assert.throws(() => cmd("session.useTranscript", args), /最新待验收稿/);
  saveTranscript(audio, { expectedRevision: 3, text: "00:04 取消会议" });
  assert.match(originalPrompt(task.inputs[0], 0), /周五复盘/);
  assert.equal(s.docs.find(d => d.id === args.expectedVersion).attachmentReadings[0].pending, true);
});

test("撤回未转录录音后，补稿不能借旧的继续按钮重新授权", async () => {
  const h = await host("audio-revocation");
  try {
    const audio = await h.upload("会议.wav", readFileSync(new URL("./fixtures/i01-local-asr.wav", import.meta.url)));
    const s = await h.snapshot();
    const room = s.channels.find(c => c.assistantId === s.assistants.find(a => a.engine === "local").id);
    const origin = await h.command("message.post", { channel: room.id, text: "整理会议记录", docs: [audio] });
    const first = await until(h.snapshot, sp => sp.tasks.some(t => t.origin === origin && t.status === "review"));
    const task = first.tasks.find(t => t.origin === origin);
    const params = { id: task.id, doc: audio };
    await h.command("session.revokeAttachment", params);
    await h.command("doc.transcript", { id: audio, text: "00:09 后来的转录", expectedRevision: 1 });
    await assert.rejects(h.command("session.useTranscript", { ...params, expectedRevision: 2,
      expectedVersion: task.versions[0] }), /撤回/);
    const next = (await h.snapshot()).tasks.find(t => t.id === task.id);
    assert.equal(next.inputs.length, 0);
    assert.equal(next.status, "review");
    assert.deepEqual(next.versions, task.versions);
  } finally { await h.close(); }
});

const dsml = '<｜｜DSML｜｜ calls><｜｜DSML｜｜ invoke name="bash">';

test("原件问答中的模型工具指令不进入交付，Markdown 代码示例可原样引用", async () => {
  assert.ok(containsModelAction("先找一下。\n" + dsml));
  for (const code of ["`" + dsml + "`", "```xml\n" + dsml + "\n```", "~~~xml\n" + dsml + "\n~~~", "    " + dsml])
    assert.equal(containsModelAction(code), false);
  const folder = mkdtempSync(join(tmpdir(), "daily-original-provider-"));
  const windows = process.platform === "win32";
  const cli = windows ? join(folder, "node_modules", "@anthropic-ai", "claude-code", "cli.js") : join(folder, "claude");
  const oldPath = process.env.PATH;
  const response = join(folder, "response.txt");
  writeFileSync(response, dsml);
  let h;
  try {
    mkdirSync(dirname(cli), { recursive: true });
    writeFileSync(cli, '#!/usr/bin/env node\n' +
      'const args = process.argv.slice(2);\n' +
      'if (!args.includes("--strict-mcp-config") || args.includes("--mcp-config") || args[args.indexOf("--tools")+1] !== "") process.exit(2);\n' +
      'process.stdin.resume().once("end", () => console.log(JSON.stringify({type:"result",subtype:"success",result:' +
        'require("node:fs").readFileSync(' + JSON.stringify(response) + ', "utf8")})));');
    if (!windows) chmodSync(cli, 0o755);
    process.env.PATH = folder + delimiter + oldPath;
    h = await host("original-invalid-reply");
    const fixture = await seedEvidence(h);
    const assistant = await h.command("assistant.save", { name: "核对员", engine: "claude", model: "test",
      role: "核对附件", fieldActions: [] });
    const dm = (await h.snapshot()).channels.find(c => c.assistantId === assistant);
    const origin = await h.command("message.post", { channel: dm.id, text: "核对原件", docs: [fixture.workbook.doc] });
    const s = await until(h.snapshot, s => s.tasks.some(t => t.origin === origin && t.status === "failed"));
    const task = s.tasks.find(t => t.origin === origin);
    const reply = s.channels.find(c => c.id === dm.id).messages.find(m => m.id === task.replyMessage);
    assert.equal(reply.reply, origin);
    assert.equal(reply.turnState, "failed");
    assert.deepEqual(task.versions, []);
    assert.equal(reply.body, originalReplyFailed);
    assert.equal(reply.artifact, undefined);
    assert.equal(s.docs.some(d => d.task === task.id), false);
    assert.ok(!JSON.stringify(s).includes(dsml));

    writeFileSync(response, "重新核对结果【出处1.1】");
    await h.command("task.resume", { id: task.id });
    const resumed = await until(h.snapshot, s => s.tasks.find(t => t.id === task.id)?.status === "review");
    const deliveries = resumed.docs.filter(d => d.task === task.id);
    assert.equal(deliveries.length, 1);
    const [draft] = deliveries;
    assert.equal(draft.version, 1);
    assert.match(draft.body, /重新核对结果/);
    assert.equal(draft.citations[0].doc, fixture.workbook.doc);
    assert.ok(resumed.channels.find(c => c.id === dm.id).messages.some(m => m.reply === origin && m.artifact === draft.id));
    writeFileSync(response, JSON.stringify({ kind: "clarification", question: "应核对台账的哪一行？" }));
    const follow = await h.command("message.post", { channel: dm.id, text: "核对另一个范围", docs: [fixture.workbook.doc] });
    const waiting = await until(h.snapshot, s => s.tasks.some(t => t.origin === follow && t.status === "waiting"));
    const clarified = waiting.tasks.find(t => t.origin === follow);
    assert.deepEqual(clarified.versions, []);
    const question = waiting.channels.find(c => c.id === dm.id).messages.find(m => m.id === clarified.replyMessage);
    assert.equal(question.turnState, "clarification");
    assert.equal(question.artifact, undefined);
  } finally {
    process.env.PATH = oldPath;
    if (h) await h.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("回复的出处标签只解析本轮冻结条目，去重并保留所引版本", () => {
  const audio = { id: "a", title: "访谈", revision: 2, original: { sha: "old", kind: "audio",
    entries: [{ stamp: "00:03", seconds: 3, quote: "当时的访谈" }] } };
  const inputs = [audio, { id: "s", title: "台账", revision: 1, original: { sha: "sheet", kind: "sheet",
    entries: [{ sheet: "台账", cell: "C2", quote: "09:12" }] } }];
  assert.match(originalPrompt(inputs[1], 1), /【出处2\.1】 台账!C2 = 09:12/);
  const draft = citedDelivery("访谈【出处1.1】，台账【出处2.1】【出处2.1】，不存在【出处2.9】", inputs);
  assert.equal(draft.citations.length, 2);
  assert.equal(draft.citations[0].revision, 2);
  assert.equal(draft.citations[1].cell, "C2");
  assert.match(draft.text, /不存在〔出处未核实〕/);
  audio.original.entries[0].quote = "后续订正";
  assert.equal(draft.citations[0].quote, "当时的访谈");
});

test("仅派活人或空间所有者可以在本会话撤回附件，正在执行的旧轮次失效", () => {
  const state = initial(), s = state.spaces[0];
  const cmd = (op, p) => runCommand(state, op, { space: s.id, ...p });
  const assistant = s.assistants.find(a => a.engine === "local");
  const room = s.channels.find(c => !c.assistantId);
  const d = cmd("doc.save", { title: "台账.xlsx", body: "占位" });
  s.docs.find(doc => doc.id === d).blob = { sha: "sheet" };
  const origin = cmd("message.post", { channel: room.id, text: "@" + assistant.name + " 核对附件", docs: [d], actorId: "requester" });
  const task = s.tasks.find(t => t.origin === origin);
  task.status = "running";
  const args = { id: task.id, doc: d };
  assert.throws(() => cmd("session.revokeAttachment", { ...args, actorId: "another" }), /仅派活人/);
  const oldEpoch = task.epoch;
  cmd("session.revokeAttachment", { ...args, actorId: "requester" });
  assert.equal(task.status, "paused");
  assert.ok(task.epoch > oldEpoch);
  assert.equal(task.inputs.length, 0);
  cmd("session.revokeAttachment", args);
  assert.deepEqual(task.revokedInputs, [d]);
  assert.throws(() => cmd("task.fork", { id: task.id, compareModel: true }), /撤权/);
  assert.throws(() => cmd("message.post", { channel: room.id, reply: origin, text: "再核对", docs: [d], actorId: "requester" }), /撤回/);
});

test("原件引文只接受当次审查的时间点和工作表坐标，后改转录保留旧引文", async () => {
  const dir = mkdtempSync(join(tmpdir(), "daily-original-"));
  try {
    const state = initial(), s = state.spaces[0];
    const cmd = (op, p) => runCommand(state, op, { space: s.id, ...p });
    const audio = saveMedia(dir, readFileSync(new URL("./fixtures/i01-synthetic-interview.wav", import.meta.url)), "I-01.wav");
    const workbook = excelWorkbook({ cols: ["工单", "提交", "首次响应"], rows: [["W-17", "09:00", "09:12"]],
      details: [[["负责人", "乙"]]] });
    const sheet = saveMedia(dir, Buffer.from(await workbook.arrayBuffer()), "W-17.xlsx");
    s.docs.push(audio, sheet);
    assert.throws(() => saveTranscript(audio, { expectedRevision: 1, text: "00:59 超出录音" }), /时长/);
    assert.throws(() => saveTranscript(audio, { expectedRevision: 1, text: "00:03 原话\n00:01 倒序" }), /先后/);
    const recognized = [{ start: 3, end: 3.6, text: "全部超时" }];
    assert.throws(() => saveRecognizedTranscript(audio, 1, audio.blob.sha, []), /未识别到语音/);
    assert.throws(() => saveRecognizedTranscript(audio, 1, "other-sha", recognized), /原件已变更/);
    assert.throws(() => saveRecognizedTranscript(audio, 1, audio.blob.sha, [{ ...recognized[0], end: 2 }]), /无效的时间段/);
    assert.equal(audio.original, undefined);
    saveRecognizedTranscript(audio, 1, audio.blob.sha, recognized);
    assert.equal(audio.original.source, "faster-whisper");
    assert.equal(audio.body, "00:03.000 全部超时");
    assert.throws(() => saveRecognizedTranscript(audio, 1, audio.blob.sha, recognized), /版本已变更/);
    const id = cmd("item.create", { channel: s.channels[0].id, owner: "owner", title: "首次响应" });
    const item = s.items.find((i) => i.id === id);
    const reviewId = cmd("item.inviteReviewer", { id, assistant: s.assistants[0].id, text: "核对两份原件",
      docs: [audio.id, sheet.id], revisions: { [audio.id]: 2, [sheet.id]: 1 } });
    const task = beginDelegation(s, item, makeTask, reviewId);
    await indexReviewWorkbooks(dir, s, task, new AbortController().signal);
    saveTranscript(audio, { expectedRevision: 2, text: "00:02 后来的订正" });
    const input = task.inputs.find((d) => d.id === sheet.id);
    const entry = input.original.entries.findIndex((e) => e.sheet === "记录" && e.cell === "C2");
    assert.ok(entry >= 0);
    assert.ok(input.original.entries.some((e) => e.sheet === "明细" && e.cell === "C2" && e.quote === "乙"));
    complete(s, task, "单个样本不能说明全部工单超时");
    const decide = (citations) => cmd("item.decideReview", { id, reviewId, draft: task.versions[0], expectedRevision: item.revision,
      expectedDiagnosisVersion: 0, baseline: "全部超时", summary: "样本未超时", reason: "记录为反证", outcome: "adopt", citations });
    assert.throws(() => decide([{ doc: audio.id, line: 2 }]), /位置/);
    assert.throws(() => decide([{ doc: sheet.id, entry: -1 }]), /位置/);
    assert.throws(() => decide([{ doc: sheet.id, entry }, { doc: sheet.id, entry }]), /重复/);
    decide([{ doc: audio.id, entry: 0, seconds: 2 }, { doc: sheet.id, entry, quote: "其他值" }]);
    const [speech, cell] = item.decisions[0].citations;
    assert.deepEqual([speech.revision, speech.sha, speech.seconds, speech.endSeconds, speech.quote],
      [2, audio.blob.sha, 3, 3.6, "全部超时"]);
    assert.deepEqual([cell.sha, cell.sheet, cell.cell, cell.quote], [sheet.blob.sha, "记录", "C2", "09:12"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("模型把时间或单元格写入引文时，双重核对本轮编号和位置", () => {
  const inputs = [
    {id:"a", title:"访谈", revision:2, original:{kind:"audio",entries:[{stamp:"00:09.000",seconds:9}]}},
    {id:"b", title:"表格", revision:1, original:{kind:"sheet",entries:[{sheet:"记录",cell:"B2"}]}}
  ];
  const ok = citedDelivery("【出处1.1.00:09.000】【出处1.1】【出处2.1.记录!B2】", inputs);
  assert.deepEqual(ok.citations.map(c=>c.doc), ["a","b"]);
  const bad = citedDelivery("【出处1.1.00:08.000】【出处2.1.记录!C2】【出处3.1.记录!B2】", inputs);
  assert.deepEqual(bad.citations, []);
  assert.equal(bad.text, "〔出处未核实〕".repeat(3));
});

test("旧提示词的占位后缀只接受指定单元格紧邻的完整值，不按相似值猜原件", () => {
  const inputs = [{id:"sheet",revision:1,original:{kind:"sheet",entries:[{sheet:"表",cell:"B2",quote:"09:00"}]}}];
  assert.equal(citedDelivery("提交：09:00【出处1.1.条目】",inputs).citations[0].cell,"B2");
  for (const text of ["提交：109:00【出处1.1.条目】","09:01【出处1.1.条目】","09:00【出处1.2.条目】","09:00【出处1.1.表!C2】"])
    assert.deepEqual(citedDelivery(text,inputs).citations,[]);
});
