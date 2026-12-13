import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { openMessageSource, workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const shots = process.env.DAILY_TEST_ASR_SHOTS;
const home = process.env.DAILY_TEST_ASR_HOME;
assert.ok(home, "请指定测试依赖目录 DAILY_TEST_ASR_HOME");
const model = join(home, "issue23-model");
const python = join(home, "issue23-asr", "Scripts", "python.exe");
if (shots) mkdirSync(shots, { recursive: true });
for (const key of Object.keys(process.env)) {
  if (/^(?:DAILY_WORKBENCH|MIRADESK)_ASR_/.test(key)) delete process.env[key];
}
delete process.env.DAILY_TEST_ASR_HOME;
const h = await host("asr-setup", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page, dialog;
const button = (within, name) => within.getByRole("button", { name, exact: true });
const click = name => button(dialog, name).click();
const shot = async name => {
  if (shots) await page.screenshot({ path: join(shots, name + ".png") });
};
const errors = [];
async function launch() {
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  app = await _electron.launch({ cwd, executablePath: binary, args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "ui")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  if (binary) assert.equal(await app.evaluate(({ app }) => app.isPackaged), true);
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(20000);
  page.on("pageerror", e => errors.push(e.message));
  dialog = page.locator("#dialog");
}
async function setup() {
  await button(page, "工作空间设置").click();
  await click("本地转写设置");
}
const responseFor = op => page.waitForResponse(r => r.url().endsWith("/api/command") &&
  r.request().method() === "POST" && r.request().postDataJSON().op === op, { timeout: 180000 });
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
try {
  await launch();
  await setup();
  await click("自检并保存");
  await dialog.getByRole("alert").filter({ hasText: "完整的 Faster Whisper" }).waitFor();
  // Automate only native picker responses. IPC, dependency check, model load
  // and recognition are real and go through the packaged desktop and host.
  await app.evaluate(({ dialog }, { model, python }) => {
    dialog.showOpenDialog = async (_, options) => ({ canceled: false,
      filePaths: [options.properties.includes("openDirectory") ? model : python] });
  }, { model, python });
  await click("选择模型文件夹");
  await dialog.locator("[data-model]").filter({ hasText: "issue23-model" }).waitFor();
  await click("选择 Python 解释器");
  await dialog.locator("[data-python]").filter({ hasText: "python.exe" }).waitFor();
  await dialog.getByLabel("录音语言").selectOption("zh");
  await shot("asr23-settings");
  await click("自检并保存");
  await dialog.getByText("本地转写已就绪", { exact: true }).waitFor({ timeout: 120000 });
  const before = app.process().pid;
  await app.close();
  await h.stop();
  await h.start();
  await launch();
  assert.notEqual(app.process().pid, before);
  await setup();
  assert.equal(await dialog.locator("[data-model]").innerText(), "issue23-model");
  assert.equal(await dialog.locator("[data-python]").innerText(), "python.exe");
  assert.equal(await dialog.getByLabel("录音语言").inputValue(), "zh");
  assert.ok(!JSON.stringify(await h.snapshot()).includes("issue23-model"));
  await page.keyboard.press("Escape");
  console.log("设置自检、宿主和桌面重启通过");
  const broken = await h.upload("无法解码.wav", Buffer.from("RIFF0000WAVE"));
  await assert.rejects(h.command("doc.transcribe", { id: broken, expectedRevision: 1 }), /本地转写失败/);
  assert.equal((await h.snapshot()).docs.find(d => d.id === broken).original, undefined);
  for (const [key, name, semantic] of [
    ["meeting", "周会.wav", /星期五下午[三3][点點]/],
    ["i01", "I-01.wav", /首次人工[响響][应應]/],
  ]) {
    const bytes = readFileSync(new URL("./fixtures/" + key + "-local-asr.wav", import.meta.url));
    const initial = await h.snapshot();
    const bot = initial.assistants.find(a => a.engine === "local");
    const room = initial.channels.find(c => key === "meeting" ? c.assistantId === bot.id : !c.assistantId);
    await page.locator("#side").getByRole("button", { name: new RegExp(room.name) }).first().click();
    const chooser = page.waitForEvent("filechooser");
    await page.locator('#composer [data-act="mailUpload"]').click();
    await (await chooser).setFiles({ name, mimeType: "audio/wav", buffer: bytes });
    await page.locator("#composer .contextchip").getByText(name).waitFor();
    await page.locator("#draft").fill((key === "meeting" ? "" : "@" + bot.name + " ") + "整理录音，逐段标明来源。");
    await button(page.locator("#composer"), "发送").click();
    const first = await until(h.snapshot, s => s.tasks.some(t => t.channel === room.id && t.versions.length === 1));
    const task = first.tasks.find(t => t.channel === room.id);
    const source = first.docs.find(d => d.title === name);
    assert.equal(source.original, undefined);
    assert.equal(source.blob.sha, digest(bytes));
    const start = async () => {
      await button(page.locator("#main"), "补充转录").click();
      await click("本地转写");
      await click("开始转写");
    };
    if (key === "meeting") {
      const cancelled = responseFor("doc.transcribe"), cancel = responseFor("doc.cancelTranscription");
      await start();
      await dialog.getByText("正在本机识别录音…").waitFor();
      await click("取消");
      assert.equal((await cancel).status(), 200);
      assert.match(await (await cancelled).text(), /已取消/);
      assert.equal((await h.snapshot()).docs.find(d => d.id === source.id).original, undefined);
    }
    const result = responseFor("doc.transcribe");
    await start();
    const res = await result;
    assert.equal(res.status(), 200, res.status() === 200 ? "" : await res.text());
    await button(dialog, "重新本地转写").waitFor();
    const audio = (await h.snapshot()).docs.find(d => d.id === source.id);
    assert.equal(audio.original.source, "faster-whisper");
    assert.equal(audio.revision, 2);
    assert.ok(audio.original.entries.every(e => e.endSeconds > e.seconds && e.endSeconds <= audio.blob.duration));
    const segment = audio.original.entries.findLast(e => semantic.test(e.quote));
    assert.ok(segment);
    assert.equal(digest(Buffer.from(await (await fetch(h.base + "/media/" + audio.id)).arrayBuffer())), digest(bytes));
    await shot("asr23-" + key);
    await page.keyboard.press("Escape");
    await button(page.locator("#main"), "用转录继续核对").click();
    await click("授权并继续");
    const second = await until(h.snapshot, s => s.tasks.find(t => t.id === task.id).versions.length === 2);
    const updated = second.tasks.find(t => t.id === task.id);
    assert.equal(updated.origin, task.origin);
    const reply = second.channels.find(c => c.id === room.id).messages.find(m => m.reply === task.origin && m.artifact === updated.versions[1]);
    const msg = page.locator("#msg-" + reply.id);
    await button(msg, name + " · " + segment.stamp + " – " + segment.endStamp).click();
    await dialog.getByText("已定位到 " + segment.stamp, { exact: true }).waitFor();
    assert.ok(Math.abs(await dialog.locator("audio").evaluate(el => el.currentTime) - segment.seconds) < 0.1);
    await shot("asr23-" + key + "-anchor");
    await page.keyboard.press("Escape");
    console.log(JSON.stringify({ key, sha: audio.blob.sha, origin: task.origin, segments: audio.original.entries }));
    await openMessageSource(page, msg);
    await button(page.locator("#main"), "撤回 " + name + " 的会话授权").click();
    await assert.rejects(h.command("doc.transcribe", { id: source.id, task: task.id, expectedRevision: 2 }), /撤权/);
    await page.locator('#rail [data-id="chat"]').click();
  }
  await page.locator('#rail [data-id="loops"]').click();
  await button(page.locator("#main"), "新建问题闭环").click();
  await dialog.getByLabel("问题名称").fill("核实访谈口径");
  await click("新建");
  await button(page.locator("#main"), "添加采集卡").click();
  await dialog.getByLabel("采集类别").selectOption("recording");
  await dialog.getByLabel("采集要求").fill("核实访谈时间");
  await dialog.getByLabel("为什么要采集").fill("确认响应时限口径");
  await click("派发");
  await button(page.locator("#main"), "回填采集卡").click();
  await dialog.getByLabel("I-01.wav · 转录 v2", { exact: true }).check();
  await click("保存");
  const card = page.locator('[id^="fde-card-"]');
  await card.getByText("I-01.wav · 转录 v2 · 本地转写", { exact: true }).click();
  const snapshot = await h.snapshot();
  const bound = snapshot.loops[0].collectionCards[0].recordings[0];
  assert.equal(bound.revision, 2);
  const segment = bound.entries.findLast(e => /首次人工[响響][应應]/.test(e.quote));
  await button(card, segment.stamp + " – " + segment.endStamp).click();
  await dialog.getByText("已定位到 " + segment.stamp).waitFor();
  await shot("asr23-card");
  const viewer = await h.paired(await h.command("member.save", { name: "旁观者", role: "viewer" }));
  await assert.rejects(viewer.command("loop.cardRespond", { id: snapshot.loops[0].id,
    cardId: snapshot.loops[0].collectionCards[0].id, status: "unavailable" }), /仅可查看/);
  await assert.rejects(viewer.command("doc.transcribe", { id: bound.doc, expectedRevision: 2 }), /仅可查看/);
  assert.deepEqual(errors, []);
  console.log("采集卡绑定转录 v2、分段回听、只读成员拒绝通过");
} catch (error) {
  if (page && !page.isClosed()) await shot("asr23-failure");
  throw error;
} finally {
  if (app) await app.close();
  await h.close();
}
