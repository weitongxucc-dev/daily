import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { saveRecognizedTranscript, saveTranscript } from "../fde-inputs.mjs";
import { fdeContext } from "../fde-loops.mjs";
import { initial, runCommand } from "../model.mjs";
import { desktopTranscription } from "../local-asr.mjs";

test("本机选择器取消不改配置，界面不能注入路径，模型自检失败保留旧设置", async t => {
  const folder = mkdtempSync(join(tmpdir(), "daily-local-settings-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const config = join(folder, "local-asr.json");
  const data = { model: join(folder, "small"), python: "python", language: "zh" };
  writeFileSync(config, JSON.stringify(data));
  let chosen;
  const configure = desktopTranscription(folder, async () => chosen);
  assert.deepEqual(await configure("read"), { model: "small", python: "python", language: "zh" });
  assert.equal((await configure("model", "remote/path")).model, "small");
  chosen = join(folder, "unexpected.exe");
  await assert.rejects(configure("python"), /可信/);
  chosen = join(folder, "empty");
  assert.equal((await configure("model")).model, "empty");
  await assert.rejects(configure("save", "zh"), /完整的 Faster Whisper/);
  assert.deepEqual(JSON.parse(readFileSync(config, "utf8")), data);
});

test("采集卡锁定共享录音和分段，拒绝私信、无转录和过期版本，后改转录不进入原卡上下文", () => {
  const state = initial(), space = state.spaces[0];
  const cmd = (op, params) => runCommand(state, op, { space: space.id, ...params });
  const id = cmd("loop.create", { title: "核实会议结论" });
  const cardId = cmd("loop.cardAdd", { id, kind: "recording", prompt: "补充会议原件", why: "确认时间" });
  const audio = { id: "wav", title: "会议.wav", privateOwner: "owner",
    blob: { mime: "audio/wav", sha: "wave", duration: 20 } };
  space.docs.push(audio);
  const submit = revision => cmd("loop.cardRespond", { id, cardId, status: "fulfilled",
    attachmentDocIds: [audio.id], revisions: { wav: revision } });
  assert.throws(() => submit(1), /共享资料/);
  delete audio.privateOwner;
  assert.throws(() => submit(1), /时间戳/);
  saveRecognizedTranscript(audio, 1, "wave", [{ start: 3, end: 5, text: "周五开会" }]);
  assert.throws(() => submit(1), /版本已变化/);
  submit(2);
  saveTranscript(audio, { expectedRevision: 2, text: "00:03 周四开会" });
  const { docIds, context } = fdeContext(space, space.loops[0]);
  const [snapshot] = context.collectionCards[0].recordings;
  assert.equal(snapshot.doc, audio.id);
  assert.equal(snapshot.revision, 2);
  assert.equal(snapshot.entries[0].quote, "周五开会");
  assert.equal(snapshot.source, "faster-whisper");
  assert.equal(snapshot.sha, audio.blob.sha);
  assert.deepEqual(docIds, []);
  assert.doesNotMatch(JSON.stringify(context), /周四开会/);
  submit(3);
  assert.equal(space.loops[0].collectionCards[0].recordings[0].source, undefined);
});
