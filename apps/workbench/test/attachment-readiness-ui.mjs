import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { excelWorkbook } from "../public/office-export.js";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const shots = process.env.DAILY_TEST_ORIGINAL_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
// Reproduce first use even on a machine where optional ASR has been set up.
process.env.DAILY_WORKBENCH_ASR_MODEL = fileURLToPath(new URL("./fixtures/no-asr-model", import.meta.url));
const h = await host("attachment-readiness", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page;
const button = (within, name) => within.getByRole("button", { name, exact: true });
const shot = async name => {
  if (shots) await page.screenshot({ path: join(shots, name + ".png") });
};
try {
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  app = await _electron.launch({ cwd, executablePath: binary, args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "ui")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(12000);
  const dialog = page.locator("#dialog");
  const audio = readFileSync(new URL("./fixtures/i01-local-asr.wav", import.meta.url));
  const sheet = Buffer.from(await excelWorkbook({ cols: ["工单", "提交", "首次人工响应", "时限（分钟）"],
    rows: [["W-17", "09:00", "09:12", "30"]] }).arrayBuffer());
  for (const mode of ["dm", "channel"]) {
    const initial = await h.snapshot();
    const bot = initial.assistants.find(a => a.engine === "local");
    const room = initial.channels.find(c => mode === "dm" ? c.assistantId === bot.id : !c.assistantId);
    await page.locator("#side").getByRole("button", { name: new RegExp(room.name) }).first().click();
    const chooser = page.waitForEvent("filechooser");
    await page.locator('#composer [data-act="mailUpload"]').click();
    await (await chooser).setFiles([
      { name: "I-01.wav", mimeType: "audio/wav", buffer: audio },
      { name: "W-17.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: sheet },
    ]);
    for (const name of ["I-01.wav", "W-17.xlsx"]) await page.locator("#composer .contextchip").getByText(name).waitFor();
    const prompt = (mode === "channel" ? "@" + bot.name + " " : "") + "整理录音与表格，注明资料来源。";
    await page.locator("#draft").fill(prompt);
    await button(page.locator("#composer"), "发送").click();
    const completed = async version => {
      const s = await until(h.snapshot, s => s.tasks.some(t => t.channel === room.id && t.versions.length === version));
      const tasks = s.tasks.filter(t => t.channel === room.id);
      assert.equal(tasks.length, 1);
      const task = tasks[0];
      const draft = s.docs.find(d => d.id === task.versions.at(-1));
      const reply = s.channels.find(c => c.id === room.id).messages.find(m => m.reply === task.origin && m.artifact === draft.id);
      assert.ok(reply);
      assert.equal(s.items.length, 0);
      return { task, draft, msg: page.locator("#msg-" + reply.id) };
    };
    const first = await completed(1);
    assert.equal(first.task.inputs.length, 2);
    assert.equal(first.task.inputs.find(i => i.title === "I-01.wav").original, undefined);
    assert.equal(first.draft.citations.length, 8);
    assert.ok(first.draft.citations.every(c => c.kind === "sheet"));
    await first.msg.getByText(/本稿未核对录音/).first().waitFor();
    await first.msg.getByText("I-01.wav · 未读取录音，缺少时间戳转录").waitFor();
    await first.msg.getByText("W-17.xlsx · 读取 8 个单元格").waitFor();
    await shot(mode + "-pending");
    await button(first.msg, "补充转录").click();
    await button(dialog, "本地转写").click();
    await button(dialog, "开始转写").click();
    await dialog.getByRole("alert").filter({ hasText: /未生成转录/ }).waitFor();
    await shot(mode + "-no-model");
    await page.keyboard.press("Escape");
    await button(first.msg, "补充转录").click();
    await button(dialog, "添加时间戳转录").click();
    await dialog.getByRole("textbox").fill("00:09 主管回忆，昨天每条工单的首次人工响应都超过了三十分钟。");
    await button(dialog, "保存转录").click();
    await button(dialog, "修改时间戳转录").waitFor();
    await page.keyboard.press("Escape");
    await button(first.msg, "用转录继续核对").click();
    await button(dialog, "取消").click();
    const pending = (await h.snapshot()).tasks.find(t => t.id === first.task.id);
    assert.equal(pending.versions.length, 1);
    assert.equal(pending.inputs.find(i => i.title === "I-01.wav").original, undefined);
    await button(first.msg, "用转录继续核对").click();
    await button(dialog, "授权并继续").click();
    const second = await completed(2);
    assert.equal(second.task.id, first.task.id);
    assert.equal(second.task.origin, first.task.origin);
    assert.equal(second.task.versions[0], first.draft.id);
    assert.match(second.draft.body, /主管回忆/);
    assert.doesNotMatch(second.draft.body, /本稿未核对录音/);
    await second.msg.getByText("I-01.wav · 手动转录 · 1 段").waitFor();
    await shot(mode + "-ready");
    for (const [label, value] of [["I-01.wav · 00:09", 9], ["W-17.xlsx · 记录!B2", "09:00"], ["W-17.xlsx · 记录!C2", "09:12"]]) {
      await button(second.msg, label).click();
      if (typeof value === "number") {
        await dialog.getByText("已定位到 00:09").waitFor();
        assert.ok(Math.abs(await dialog.locator("audio").evaluate(el => el.currentTime) - value) < 0.1);
      } else assert.equal(await dialog.locator("[data-selected-cell]:focus").innerText(), value);
      await page.keyboard.press("Escape");
    }
    console.log(JSON.stringify({ mode, task: first.task.id, origin: first.task.origin, engine: bot.engine,
      drafts: second.task.versions, citations: [first.draft.citations.length, second.draft.citations.length] }));
  }
} catch (error) {
  if (page && !page.isClosed()) await shot("failure");
  throw error;
} finally {
  if (app) await app.close();
  await h.close();
}
