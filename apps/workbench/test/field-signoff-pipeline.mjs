// Run on an isolated Windows source host. The customer supplies the receipt on
// a separate device; this helper only prepares and verifies the owner's copy.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { excelWorkbook } from "../public/office-export.js";
import { until } from "./network-fixture.mjs";

const byId = (rows, id) => rows.find((row) => row.id === id);

export async function prepareFieldCase(host) {
  const initial = await host.snapshot();
  const channel = initial.channels.find((r) => !r.assistantId && !r.privateOwner && !r.private && !r.participantIds).id;
  const bytes = await readFile(new URL("./fixtures/i01-local-asr.wav", import.meta.url));
  const audio = await host.upload("主管访谈 I-01.wav", bytes);
  const workbook = await host.upload("W-17.xlsx", await excelWorkbook({
    cols: ["工单", "提交", "首次人工响应", "时限（分钟）"], rows: [["W-17", "09:00", "09:12", "30"]],
  }).arrayBuffer());
  const topic = await host.command("message.send", {
    channel, docs: [audio, workbook], text: "结合主管访谈与 W-17 日志核对首次人工响应，交付给客户复核。",
  });
  const item = await host.command("item.create", { channel, message: topic, title: "I-01 / W-17 首次响应核对", owner: "owner" });

  const docById = async (id) => byId((await host.snapshot()).docs, id);
  assert.ok(!(await docById(audio)).original?.entries?.length, "原始录音须无预填转录");
  await host.command("doc.transcribe", { id: audio, expectedRevision: 1 });
  const recording = await docById(audio);
  assert.equal(recording.original.sha, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(recording.original.source, "faster-whisper");
  const segmentIndex = recording.original.entries.findIndex((s) =>
    /超[过過]/.test(s.quote) && /(?:三十|30)\s*分/.test(s.quote));
  assert.notEqual(segmentIndex, -1, "实际识别稿缺少主管关于超时的原话");
  const segment = recording.original.entries[segmentIndex];
  assert.ok(segment.endSeconds > segment.seconds && segment.seconds >= 0);

  return { channel, item, topic, audio, workbook, segment, segmentIndex, revision: recording.revision,
    audioSha: recording.original.sha, workbookSha: (await docById(workbook)).blob.sha,
    assistant: initial.assistants.find((a) => a.engine === "local").id, space: initial.id };
}

export async function prepareFieldDelivery(host, field, networkReceipt) {
  const { channel, item, topic, audio, workbook, segment, segmentIndex, assistant, space } = field;
  const getItem = async () => byId((await host.snapshot()).items, item);
  const reviewId = await host.command("item.inviteReviewer", {
    id: item, assistant,
    text: "核对 W-17 的首次人工响应并保留原件锚点。", docs: [audio, workbook],
    revisions: { [audio]: field.revision, [workbook]: 1 },
  });
  const readReview = async () => {
    const state = await host.snapshot();
    const review = byId(byId(state.items, item).reviews, reviewId);
    return byId(state.tasks, review.task);
  };
  const task = await until(readReview, (t) => t?.versions?.length > 0);
  const sheet = byId(task.inputs, workbook).original.entries;
  const cells = ["B2", "C2"].map((cell) => sheet.findIndex((s) => s.cell === cell));
  assert.ok(cells.every((index) => index >= 0));

  const write = await host.command("item.requestReviewWrite", { id: item, reviewId, doc: workbook, ticket: "W-17" });
  const readWrite = async () => byId((await getItem()).reviewWrites, write);
  assert.ok(!(await readWrite()).evidence && !(await readWrite()).receipt);
  await host.stop();
  await host.start();
  assert.ok(!(await readWrite()).evidence && !(await readWrite()).receipt);
  const approval = { id: item, write };
  await host.command("item.approveReviewWrite", approval);
  const saved = await until(readWrite, (w) => w?.evidence && w?.receipt);
  await host.stop();
  await host.start();
  await host.command("item.approveReviewWrite", approval);
  const repeated = await readWrite();
  assert.equal(repeated.evidence, saved.evidence);
  assert.equal(repeated.receipt, saved.receipt);
  const state = await host.snapshot();
  const replies = byId(state.channels, channel).messages.filter((m) => m.reviewWrite === write);
  assert.equal(replies.length, 1);
  const reply = byId(replies, saved.receipt);
  assert.equal(reply.reply, topic);
  assert.deepEqual(reply.docs, [saved.evidence]);
  assert.deepEqual(state.docs.filter((d) => d.reviewWrite === write).map((d) => d.id), [saved.evidence]);
  assert.equal(saved.source.doc, workbook);
  assert.equal(saved.source.sha, byId(state.docs, workbook).blob.sha);
  assert.match(byId(state.docs, saved.evidence).body, /W-17.*09:00.*09:12/);
  const { submittedAt, respondedAt, minutes, limit } = saved.result;
  assert.deepEqual([submittedAt, respondedAt, minutes, limit], ["09:00", "09:12", 12, 30]);
  const remote = byId(byId(state.channels, channel).messages, networkReceipt);
  assert.equal(remote.reply, topic);
  assert.ok(remote.networkJob);
  assert.ok(remote.body.includes(minutes + " 分钟，时限 " + limit + " 分钟"));
  const timeLine = "W-17 提交 " + submittedAt + "，首次人工响应 " + respondedAt + "，用时 " + minutes + " 分钟。";
  const summary = timeLine + " 此样本在 " + limit + " 分钟时限内，整体超时率待补样本。";
  const decision = await host.command("item.decideReview", {
    id: item, expectedRevision: (await getItem()).revision, expectedDiagnosisVersion: 0,
    reviewId, draft: task.versions.at(-1), outcome: "adopt", reason: "用已核对的工单时间戳检验访谈判断",
    baseline: segment.quote, summary,
    citations: [{ doc: audio, entry: segmentIndex }, ...cells.map((entry) => ({ doc: workbook, entry }))],
  });
  const verdict = byId((await getItem()).decisions, decision);
  assert.equal(verdict.task, task.id);
  assert.deepEqual(verdict.citations.map((c) => c.quote), [segment.quote, submittedAt, respondedAt]);
  const title = "W-17 首次响应核对";
  const doc = await host.command("doc.save", { channel, title, body: "待复核的访谈摘录：" + segment.quote });
  const body = [title, "I-01 " + segment.stamp + " " + segment.quote, timeLine, verdict.after.summary].join("\n");
  await host.command("doc.edit", { id: doc, title, body, expectedRevision: 1 });
  await host.command("doc.finalize", { id: doc, revision: 2, expectedFinal: null });
  const recipient = await host.command("member.save", { name: "现场签收测试员", role: "viewer" });
  const publication = await host.command("publish.deliverFinal", {
    id: doc, version: 2, recipient, expiresAt: new Date(Date.now() + 3600000).toISOString(),
  });
  const published = byId((await host.snapshot()).publications, publication);
  const link = published.clientLinks.find((r) => r.recipient === recipient && r.version === 2).id;
  const deliveryMessage = await host.command("message.send", {
    channel, reply: topic, docs: [doc], text: "W-17 核对稿 v2 已定稿，交由客户核对首次响应时间。",
  });
  await host.command("doc.edit", { id: doc, title, expectedRevision: 2, body: "内部 v3：待补全当日其余样本。" });
  return { space, item, topic, channel, deliveryMessage, networkReceipt, audio, workbook, reviewId, task: task.id, write,
    evidence: saved.evidence, toolReceipt: saved.receipt, decision, doc, revision: 2,
    publication, link, recipient, line: 3, quote: timeLine };
}

export async function verifyFieldReceipt(host, handoff) {
  const state = await host.snapshot();
  assert.equal(state.id, handoff.space);
  const message = byId(byId(state.channels, handoff.channel).messages, handoff.deliveryMessage);
  assert.equal(message.reply, handoff.topic);
  assert.deepEqual(message.docs, [handoff.doc]);
  const live = byId(state.docs, handoff.doc);
  assert.equal(live.revision, 3);
  assert.equal(live.libraryFinal.revision, handoff.revision);
  const pub = byId(state.publications, handoff.publication);
  const receipt = byId(pub.clientLinks, handoff.link).receipt;
  assert.ok(receipt, "客户设备尚未提交签收");
  assert.equal(receipt.decision, "accept");
  assert.equal(receipt.actorId, handoff.recipient);
  assert.equal(receipt.doc, handoff.doc);
  assert.equal(receipt.sourceRevision, handoff.revision);
  assert.equal(receipt.version, handoff.revision);
  assert.equal(receipt.line, handoff.line);
  assert.equal(receipt.quote, handoff.quote);
  return receipt;
}
