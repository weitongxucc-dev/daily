import assert from "node:assert/strict";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { openMessageSource, workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const kit = process.env.DAILY_NEWCOMER_KIT;
assert.ok(binary && kit, "请指定 MIRADESK_TEST_EXE 和 DAILY_NEWCOMER_KIT");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const source = join(kit, "仅交给参与者");
const schedule = join(source, "换书安排.xlsx");
const voice = join(source, "志愿者留言.wav");
process.env.DAILY_WORKBENCH_ASR_MODEL = join(cwd, "test", "fixtures", "no-asr-model");
const h = await host("newcomer", "127.0.0.1", join(dirname(binary), "resources/app/host.mjs"));
let app, page;
try {
  const initial = await h.snapshot();
  assert.equal(initial.tasks.length, 0);
  const bot = initial.assistants.find(a => a.engine === "local");
  const dm = initial.channels.find(c => c.assistantId === bot.id);
  const group = initial.channels.find(c => !c.assistantId);
  app = await _electron.launch({ cwd, executablePath: binary, args: ["--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(h.base).port, DAILY_WORKBENCH_DATA: h.folder } });
  assert.equal(await app.evaluate(({ app }) => app.isPackaged), true);
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(12000);
  const main = page.locator("#main"), dialog = page.locator("#dialog");
  const button = (scope, name) => scope.getByRole("button", { name, exact: true });
  const room = name => page.locator("#side").getByRole("button", {name:new RegExp(name)}).first().click();
  const send = async (text, files) => {
    const choose = page.waitForEvent("filechooser");
    await main.locator('[data-act="mailUpload"]').click();
    await (await choose).setFiles(files);
    for (const path of files) await main.locator("#composer .contextchip").getByText(basename(path)).waitFor();
    await page.locator("#draft").fill(text);
    await button(main, "发送").click();
  };
  await room(bot.name);
  await send("请核对周日下午的换书安排，列出时间、地点和换书上限，指出不能读取的材料。", [schedule, voice]);
  const first = await until(h.snapshot, s => s.tasks[0]?.versions.length === 1);
  const task = first.tasks[0];
  assert.equal(task.channel, dm.id);
  const reply = (space, channel, t) => {
    const message = space.channels.find(c => c.id === channel).messages
      .find(m => m.reply === t.origin && m.artifact === t.versions.at(-1));
    return main.locator("#msg-" + message.id);
  };
  const answer = reply(first, dm.id, task);
  await answer.getByText(/志愿者留言.wav · 未读取录音/).waitFor();
  for (const [ref, expected] of [["B3", "14:00"], ["C3", "南门书亭"], ["D3", "5"]]) {
    await button(answer, "换书安排.xlsx · 记录!" + ref).click();
    assert.equal(await dialog.locator("[data-selected-cell]:focus").innerText(), expected);
    await page.keyboard.press("Escape");
  }
  await openMessageSource(page, answer);
  await main.getByRole("textbox", { name: "补充要求" }).fill("补充提前二十分钟到场的提醒。");
  await button(main, "提交补充").click();
  await button(main, "回原消息").click();
  const next = await until(h.snapshot, s => s.tasks[0]?.versions.length === 2);
  assert.equal(next.tasks[0].origin, task.origin);
  const revised = reply(next, dm.id, next.tasks[0]);
  await revised.locator('[data-act="doc"][data-id="' + next.tasks[0].versions.at(-1) + '"]').first().click();
  assert.match(await page.locator("#readerDock").locator("#documentPreview").innerText(), /提前二十分钟/);
  await page.keyboard.press("Escape");
  assert.equal(next.items.length, 0);
  assert.equal(next.loops.length, 0);

  // A second offline role keeps this preflight independent of any external credentials.
  const reviewer = await h.command("assistant.save", { name:"活动复核员", role:"核对公开活动安排", engine:"local" });
  await room(group.name);
  await send("请整理公开换书安排。", [schedule]);
  await button(main, "交给助手").click();
  await dialog.getByLabel("主责助手").selectOption(bot.id);
  await dialog.getByLabel(/换书安排/).check();
  await button(dialog, "确认交办").click();
  await button(main, "邀请另一位助手复核").click();
  await dialog.getByLabel("复核助手").selectOption(reviewer);
  await button(dialog, "确认复核").click();
  const done = await until(h.snapshot, s => s.tasks.length === 3 && s.tasks.every(t => t.versions.length));
  const lead = done.tasks.find(t => t.channel === group.id && t.assistant === bot.id);
  const review = done.tasks.find(t => t.assistant === reviewer);
  assert.equal(lead.origin, review.origin);
  assert.deepEqual(lead.inputs.map(i => i.title), ["换书安排.xlsx"]);
  assert.deepEqual(review.inputs.map(i => i.id), [lead.versions[0]]);
  for (const t of [lead, review]) {
    await reply(done, group.id, t).locator('[data-act="doc"][data-id="' + t.versions.at(-1) + '"]').first().click();
    const text = await page.locator("#readerDock").locator("#documentPreview").innerText();
    assert.match(text, /南门书亭/);
    assert.doesNotMatch(text, /志愿者留言|提前二十分钟/);
    await page.keyboard.press("Escape");
  }
  assert.equal(done.items.length, 0);
  assert.equal(done.loops.length, 0);
  console.log(JSON.stringify({source:"script", engine:"local", dmVersions:2, groupDrafts:2, unreadAudio:true, items:0, loops:0}));
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
