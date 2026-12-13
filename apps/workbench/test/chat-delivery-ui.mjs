import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const shots = process.env.DAILY_AUTO_DELIVERY_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const cwd = fileURLToPath(new URL("..", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "daily-auto-delivery-"));
const entry = join(scratch, "node_modules/@anthropic-ai/claude-code/cli.js");
mkdirSync(dirname(entry), { recursive: true });
writeFileSync(entry, String.raw`
const fs = require("node:fs"), path = require("node:path");
if (process.argv.includes("--version")) return console.log("1.0.0 test");
const read = async () => {
  let text = "";
  for await (const bytes of process.stdin.setEncoding("utf8")) text += bytes;
  const marker = [...text.matchAll(/AUTO-([A-Z]+)/g)].at(-1)?.[1];
  if (!marker) throw Error("Unexpected synthetic prompt");
  if (marker === "BACK") {
    while (!fs.existsSync(path.join(${JSON.stringify(scratch)}, "deliver-back")))
      await new Promise(resolve => setTimeout(resolve, 50));
  }
  const files = marker === "LIST"
    ? [{path:"甲/科学的春天.md",text:"# 甲组\n\n路径不同的合成原文。"},
       {path:"乙/科学的春天.md",text:"# 乙组\n\n路径不同的合成原文。"}]
    : [{path:"科学的春天.md",text:"# 科学的春天\n\n独立合成正文 "+marker+"。"}];
  const result = marker === "TEXT" ? "这是一句普通回复，没有文件。"
    : JSON.stringify({delivery:"写好了。",files});
  console.log(JSON.stringify({type:"result",subtype:"success",result}));
};
read().catch(() => { process.exitCode = 1; });
`);
// The fixture runs before all configured engines and has no external network client.
process.env.PATH = scratch + delimiter + process.env.PATH;
const disk = binary && join(dirname(binary), "resources/app/host.mjs");
const h = await host("auto-delivery", "127.0.0.1", disk);
let app, page, stage = "启动候选包";
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const dock = () => page.locator("#readerDock");
const reader = () => dock().locator("#documentPreview");
const file = (id, index = 0) => page.locator('#main [data-act="doc"][data-id="' + id + '"][data-file-index="' + index + '"]');
const close = () => button(dock(), "关闭预览").click();
const shot = async (name) => {
  if (page && shots) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
};
const focused = (field) => field.evaluate((node) => node === document.activeElement);
const openRoom = (id) => page.locator('#side [data-id="' + id + '"]').first().click();
const result = (taskId, version = 1) => until(h.snapshot, (space) => space.tasks.find((task) => task.id === taskId)
  ?.versions.length >= version).then((space) => space.tasks.find((task) => task.id === taskId).versions[version - 1]);
const generate = (channel, marker, serverParams = {}) => h.command("task.create", {
  channel, assistant: writer.id, text: "请写 Markdown 成稿 AUTO-" + marker, ...serverParams,
});
let writer;
try {
  const initial = await h.snapshot();
  writer = initial.assistants.find((bot) => bot.engine === "claude");
  const mainRoom = initial.channels.find((channel) => !channel.assistantId && !channel.team).id;
  const dm = initial.channels.find((channel) => channel.assistantId === writer.id && channel.privateOwner === "owner").id;
  const background = await h.command("channel.create", { name: "后台素材" });
  app = await _electron.launch({ cwd, executablePath: binary, env: { ...process.env,
    DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port },
  args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(scratch, "desktop")] });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(13000);
  await page.setViewportSize({ width: 1480, height: 940 });
  await page.locator('#rail [data-id="chat"]').click();
  await openRoom(dm);
  const draft = page.locator("#draft");
  stage = "前台私信自动打开，但保持输入焦点";
  await draft.fill("保留在输入框的草稿");
  await draft.click();
  assert.equal(await focused(draft), true);
  const task = await generate(dm, "FIRST");
  const first = await result(task);
  await reader().getByText("独立合成正文 FIRST。", { exact: true }).waitFor();
  assert.equal(await draft.inputValue(), "保留在输入框的草稿");
  assert.equal(await focused(draft), true, await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 250)));
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.equal((await file(first).innerText()).trim(), "科学的春天.md");
  assert.equal(await page.getByRole("button", { name: "查看工作会话", exact: true }).count(), 0);
  await shot("01-front-dm-with-draft");
  await button(file(first).locator("xpath=ancestor::article[1]"), "更多").click();
  await button(page.locator("#messageMenu"), "打开来源会话").waitFor();
  await page.keyboard.press("Escape");
  await close();
  await page.reload();
  await draft.waitFor();
  assert.ok(await dock().isHidden(), "初始快照不能重放已关闭的稿件");

  stage = "已有草稿编辑保持，旧交付可按稿次重开";
  await file(first).click();
  await dock().locator('[data-act="reader.edit"]').click();
  await button(dock(), "Markdown 源文").click();
  const editor = dock().locator("#copySource");
  await editor.fill("未保存的本机编辑原句。");
  await h.command("task.revise", { id: task, text: "请继续形成新稿 AUTO-SECOND" });
  const second = await result(task, 2);
  await file(second).waitFor();
  assert.equal(await editor.inputValue(), "未保存的本机编辑原句。");
  assert.equal(await focused(editor), true);
  assert.match(await file(first).innerText(), /第 1 稿/);
  assert.match(await file(second).innerText(), /第 2 稿/);
  await shot("02-existing-editor-protected");
  await button(dock(), "返回阅读").click();
  await close();
  await file(first).click();
  await reader().getByText("独立合成正文 FIRST。", { exact: true }).waitFor();
  await shot("03-reopen-original-draft");
  await close();

  stage = "后台会话完成时不抢开";
  await openRoom(background);
  const backgroundTask = await generate(background, "BACK");
  await openRoom(dm);
  writeFileSync(join(scratch, "deliver-back"), "");
  const back = await result(backgroundTask);
  await openRoom(background);
  await file(back).waitFor();
  assert.ok(await dock().isHidden());
  await shot("04-background-file-row");

  stage = "没有明确主稿时两条同名文件留给用户选择";
  await openRoom(dm);
  const multi = await result(await generate(dm, "LIST"));
  assert.match(await file(multi, 0).innerText(), /甲\/科学的春天\.md/);
  assert.match(await file(multi, 1).innerText(), /乙\/科学的春天\.md/);
  assert.ok(await dock().isHidden());
  await file(multi, 1).click();
  await reader().getByText("乙组", { exact: true }).waitFor();
  await close();
  const text = await result(await generate(dm, "TEXT"));
  await page.locator("#main").getByText("这是一句普通回复，没有文件。", { exact: true }).waitFor();
  assert.equal(await file(text).count(), 0);
  assert.ok(await dock().isHidden());
  await page.setViewportSize({ width: 735, height: 850 });
  const narrow = await result(await generate(dm, "NARROW"));
  await file(narrow).waitFor();
  assert.ok(await dock().isHidden());
  await file(narrow).click();
  await reader().getByText("独立合成正文 NARROW。", { exact: true }).waitFor();
  await close();
  await page.setViewportSize({ width: 1480, height: 940 });

  stage = "前台话题保持自己的回复框";
  await openRoom(mainRoom);
  const origin = await h.command("message.post", { channel: mainRoom, text: "合成春天作文话题：请写 Markdown 成稿 AUTO-TOPIC" });
  await page.locator("#msg-" + origin + ' [data-act="thread"]').first().click();
  const thread = page.locator("#threadReply");
  await thread.fill("仍在编辑的话题回复");
  await thread.focus();
  const topicTask = await generate(mainRoom, "TOPIC", { origin });
  await result(topicTask);
  assert.equal((await h.snapshot()).tasks.find((task) => task.id === topicTask).origin, origin);
  await reader().getByText("独立合成正文 TOPIC。", { exact: true }).waitFor();
  await thread.waitFor();
  assert.equal(await thread.inputValue(), "仍在编辑的话题回复");
  assert.equal(await focused(thread), true);
  assert.equal(((await h.snapshot()).items || []).length, 0);
  await shot("05-topic-and-reader");
  console.log("通过私信及话题自动开稿、草稿焦点、后台与多文件门禁、旧版重开");
} catch (error) {
  await shot("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try {
    if (app) await app.close();
  } finally {
    try {
      await h.close();
    } finally {
      rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
    }
  }
}
