import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { teamSignature } from "../public/team-plans.js";

const binary = process.env.MIRADESK_TEST_EXE;
assert.ok(binary, "请设置 MIRADESK_TEST_EXE 为 Windows 便携版 Daily.exe");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const data = mkdtempSync(join(tmpdir(), "daily-clarity-ui-"));
const shots = process.env.DAILY_CLARITY_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let proc, app, page, base, stage = "启动隔离档案";
const selection = { providerId: "clarity-fixture", engine: "test", modelId: "clarify" };
async function start() {
  proc = spawn(process.execPath, ["test/clarity-host-fixture.mjs", join(dirname(binary), "resources/app/host.mjs")], {
    cwd, windowsHide: true, env: { ...process.env, DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  base = await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => reject(Error("宿主未启动")), 10000);
    proc.stdout.on("data", chunk => {
      const match = String(chunk).match(/Daily (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) { clearTimeout(deadline); resolve(match[1]); }
    });
    proc.once("exit", code => { clearTimeout(deadline); reject(Error("宿主已退出 " + code)); });
  });
  app = await _electron.launch({ cwd, executablePath: binary, args: ["--disable-gpu", "--user-data-dir=" + join(data, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: new URL(base).port },
  });
  page = await workbenchWindow(app, base);
  page.setDefaultTimeout(10000);
}
async function stop() {
  await app?.close();
  app = null;
  if (proc?.exitCode === null && !proc.signalCode) { const exited = once(proc, "exit"); proc.kill(); await exited; }
  proc = null;
}
const space = async () => (await (await fetch(base + "/api/state")).json()).spaces[0];
async function cmd(op, params) {
  const response = await fetch(base + "/api/command", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: crypto.randomUUID(), op, params: { space: (await space()).id, ...params } }) });
  const value = await response.json();
  assert.ok(response.ok, value.error);
  return value.id;
}
const shot = async name => { if (shots) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" }); };
const one = (name, root = page) => root.getByRole("button", { name, exact: true });
const post = (channel, text, reply) => cmd("message.post", { channel, text, ...(reply && { reply }) });

try {
  await start();
  const initial = await space(), writer = initial.assistants.find(row => row.name === "写作助手");
  const channel = initial.channels.find(room => room.assistantId === writer.id).id;
  const messages = async () => (await space()).channels.find(room => room.id === channel).messages;
  const tasks = async () => (await space()).tasks;
  const turn = async (origin, status) => until(tasks, rows => rows.some(t => t.origin === origin && t.status === status))
    .then(rows => rows.find(t => t.origin === origin));
  const message = id => page.locator("#msg-" + id);
  const selectRoom = async () => page.locator('#side [data-id="' + channel + '"]').first().click();
  await cmd("assistant.save", { ...writer, modelSelection: selection });
  await selectRoom();

  if (!process.env.DAILY_CLARITY_EXPECT_BASELINE) {
    stage = "普通问候、残句和普通答复";
    for (const brief of ["你好", "的", "nihao"]) await post(channel, brief);
    assert.equal((await tasks()).length, 0);
    const answer = await post(channel, "豆芽为什么朝窗边生长？");
    const answered = await turn(answer, "ready");
    assert.deepEqual(answered.versions, []);
    await message(answered.replyMessage).getByText("豆芽有向光性。", { exact: true }).waitFor();
    assert.equal(await message(answered.replyMessage).getByRole("button", { name: /验收|查看会话/ }).count(), 0);
  }

  stage = "澄清零稿、唯一答复与重启";
  const request = await post(channel, "请写《科学的春天》，缺材料时先问我。");
  if (process.env.DAILY_CLARITY_EXPECT_BASELINE) {
    const incorrect = await turn(request, "review");
    assert.equal(incorrect.versions.length, 1);
    await page.locator('#rail [data-id="tasks"]').click();
    await page.locator('#side [data-act="task"][data-id="' + incorrect.id + '"]').first().click();
    await page.locator("#sessionHint").waitFor();
    await shot("before-false-delivery");
    console.log("基线复现：澄清被计入第 1 稿、待验收，输入区插入本地建议。");
  } else {
    const waiting = await turn(request, "waiting");
    assert.deepEqual(waiting.versions, []);
    assert.equal((await space()).docs.length, 0);
    await message(waiting.replyMessage).getByLabel("答复助手").waitFor();
    assert.equal(await page.locator("form[data-answer]").count(), 1);
    await shot("after-clarification-zero-drafts");
    await stop();
    await start();
    await selectRoom();
    const form = message(waiting.replyMessage).locator("form[data-answer]");
    await form.getByLabel("答复助手").fill("用一次窗台观察写一篇短文。");
    await one("答复并继续", form).click();
    const draft = await turn(request, "review");
    assert.equal(draft.versions.length, 1);
    await page.locator("form[data-answer]").waitFor({ state: "detached" });
    assert.equal(await page.locator("form[data-answer]").count(), 0);
    assert.equal((await messages()).filter(row => row.turnState === "clarification").length, 1);
    await post(channel, "输出成 .md 文档");
    const stored = await until(space, s => s.docs.some(doc => doc.markdownSource === draft.versions[0]));
    const original = stored.docs.find(doc => doc.id === draft.versions[0]);
    const copy = stored.docs.find(doc => doc.markdownSource === original.id);
    assert.equal(copy.body, original.body);
    const preview = page.locator("#readerDock #documentPreview");
    const closeDoc = () => page.locator('#readerDock [data-act="reader.close"]').first().click();
    await preview.getByText(/清晨，第一片叶子/).waitFor();
    await closeDoc();
    assert.match(copy.title, /\.md$/);
    assert.equal(stored.items.length, 0);
    await page.locator('#rail [data-id="tasks"]').click();
    await page.locator('#side [data-act="task"][data-id="' + draft.id + '"]').first().click();
    await page.locator("#note").focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.locator("#note").inputValue(), "");
    assert.equal(await page.locator("#note").evaluate(node => node === document.activeElement), false);
    assert.equal(await page.locator("#sessionHint").count(), 0);
    assert.equal(await page.getByRole("button", { name: "通过验收", exact: true }).count(), 0);
    await shot("after-session-no-suggestion");
    await page.locator('#rail [data-id="chat"]').click();
    await selectRoom();

    stage = "同一回复真实增量，上滚后保持可见位置";
    for (let i = 0; i < 22; i++) await cmd("message.send", { channel, text: "较早聊天消息 " + i });
    const ongoing = await post(channel, "请验证增量回复");
    const running = await turn(ongoing, "running");
    const reply = message(running.replyMessage);
    await reply.locator(".answer-stream").getByText("第一段已经出现。", { exact: true }).waitFor();
    const timeline = page.locator("#main .timeline");
    await timeline.evaluate(node => { node.scrollTop = 40; });
    await one("回到最新").waitFor();
    const top = await timeline.evaluate(node => node.scrollTop);
    assert.ok(top < await timeline.evaluate(node => node.scrollHeight - node.clientHeight - 40));
    writeFileSync(join(data, "second"), "");
    await reply.locator(".answer-stream").getByText("第二段随真实增量追加。", { exact: true }).waitFor();
    assert.equal(await timeline.evaluate(node => node.scrollTop), top);
    await one("回到最新").click();
    await shot("after-incremental-reply");
    writeFileSync(join(data, "finish"), "");
    const settled = await turn(ongoing, "ready");
    assert.equal(settled.replyMessage, running.replyMessage);
    assert.equal(settled.versions.length, 0);
    assert.equal((await messages()).filter(row => row.reply === ongoing && row.turnState === "answer").length, 1);

    stage = "真实文件仍有交付身份";
    const fileRequest = await post(channel, "请生成文档并把稿落盘");
    const fileTask = await turn(fileRequest, "review");
    const file = (await space()).docs.find(doc => doc.id === fileTask.versions[0]);
    assert.equal(file.files[0].path, "观察/科学的春天.md");
    assert.equal((await messages()).find(row => row.id === fileTask.replyMessage).artifact, file.id);
    await preview.getByText(/新叶向光/).waitFor();
    await closeDoc();
    const multi = await post(channel, "请生成双文件并落盘");
    const multiTask = await turn(multi, "review");
    const ambiguous = await post(channel, "输出成 .md 文档");
    const choices = await until(messages, rows => rows.some(row => row.reply === ambiguous && row.markdownChoices?.length === 2));
    const question = choices.find(row => row.reply === ambiguous && row.markdownChoices?.length === 2);
    const window = message(question.id);
    await window.getByText("你要导出哪一版？", { exact: true }).waitFor();
    await shot("after-choose-markdown-version");
    await window.getByRole("button", { name: /沟通\/科学的春天\.md/ }).click();
    const chosen = await until(space, s => s.docs.some(doc => doc.markdownSource === multiTask.versions[0]));
    assert.equal(chosen.docs.find(doc => doc.markdownSource === multiTask.versions[0]).body, "# 科学的春天\n\n同名第二份正文。");

    stage = "协作中每位作者的回复位置延续至完成";
    const researcher = initial.assistants.find(row => row.name === "研究助手");
    await cmd("assistant.save", { ...researcher, modelSelection: selection });
    const profiles = (await space()).assistants;
    const revision = id => profiles.find(profile => profile.id === id).profileRevision;
    const group = await cmd("team.create", { name: "春天写作小组", assistants: [writer.id, researcher.id], lead: writer.id, members: [] });
    const team = (await space()).channels.find(room => room.id === group);
    const groupOrigin = await cmd("team.confirm", { channel: group, draft: "合成材料分工", docs: [], budget: 4,
      primary: writer.id, expectedRevision: 0, signature: teamSignature(team), leadRevision: revision(writer.id),
      stop: "continue", steps: [writer, researcher].map(bot => ({
        assistant: bot.id, instruction: "写一段观察结论", docs: [], profileRevision: revision(bot.id),
      })) });
    const result = await until(space, s => s.channels.find(room => room.id === group).messages
      .some(row => row.id === groupOrigin && row.teamRun?.status === "completed"));
    const room = result.channels.find(row => row.id === group);
    const runs = result.tasks.filter(row => row.teamOrigin === groupOrigin);
    assert.equal(runs.length, 3);
    for (const row of runs) {
      const reply = room.messages.find(m => m.id === row.replyMessage);
      assert.ok(reply, "协作回复须保留原消息 ID");
      assert.ok(row.versions[0]);
      assert.equal(reply.artifact, row.versions[0], JSON.stringify({step:row.teamStep, state:reply.turnState, status:row.status}));
    }
    assert.ok(room.messages.some(row => row.teamSummary && row.artifact));
    assert.equal(result.items.length, 0);
    console.log("Windows 试点包通过普通答复、澄清零稿、重启续答、精确导出、Tab、同槽增量、上滚及真实文件。");
  }
} catch (error) {
  if (page && !page.isClosed()) await shot("failure").catch(() => {});
  throw Error(stage + "：" + error.message, { cause: error });
} finally {
  await stop();
  rmSync(data, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
}
