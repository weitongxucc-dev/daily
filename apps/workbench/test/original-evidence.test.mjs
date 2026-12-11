import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { beginDelegation } from "../delegation.mjs";
import { indexReviewWorkbooks, saveRecognizedTranscript, saveTranscript } from "../fde-inputs.mjs";
import { saveMedia } from "../media.mjs";
import { initial, runCommand, makeTask, complete } from "../model.mjs";
import { excelWorkbook } from "../public/office-export.js";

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
