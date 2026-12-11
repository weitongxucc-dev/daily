import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, seedEvidence } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { captureFailure, checkpoint } from "./journey-receipt.mjs";

const model = process.env.DAILY_TEST_MODEL;
assert.ok(model, "请指定已配置的真实 DAILY_TEST_MODEL");
const engine = process.env.DAILY_TEST_ENGINE || "claude";
const binary = process.env.MIRADESK_TEST_EXE;
const shots = process.env.DAILY_TEST_ORIGINAL_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const h = await host("chat-originals", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
const name = "原件核对员";
const prompt = "请依据所附访谈与工单核对首次人工响应是否超时，引用原话的时间点和用于计算的两个单元格，说明样本边界。直接向委托人交付。";
let app, page, stage = "准备真实模型原件审查";

async function delivered(channel, version) {
  const end = Date.now() + 150000;
  while (Date.now() < end) {
    const s = await h.snapshot();
    const task = s.tasks.find(t => t.channel === channel);
    if (task?.versions.length === version) return { s, task, draft: s.docs.find(d => d.id === task.versions.at(-1)) };
    if (["failed", "waiting"].includes(task?.status)) throw Error("真实模型本轮未交付 · " + task.status + " · " + (task.question?.text || task.events.at(-1)?.body));
    await new Promise(r => setTimeout(r, 200));
  }
  throw Error("等待原话题交付超时");
}
try {
  const fixture = await seedEvidence(h);
  const bot = await h.command("assistant.save", { name, engine, model, role: "只根据获准的原件核对事实，按输入中的出处标记逐项引用。", fieldActions: [] });
  const observer = await h.command("member.save", { name: "查看者", role: "viewer" });
  const viewer = await h.paired(observer);
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  app = await _electron.launch({ cwd, executablePath: binary, args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "ui")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(15000);
  const main = page.locator("#main"), dialog = page.locator("#dialog");
  for (const mode of ["dm", "channel"]) {
    stage = mode + " 真实模型审查并定位访谈、表格";
    await page.locator('#rail [data-id="chat"]').click();
    const s = await h.snapshot();
    const room = s.channels.find(c => mode === "dm" ? c.assistantId === bot : c.id === fixture.channel);
    await page.locator("#side").getByRole("button", { name: mode === "dm" ? /原件核对员/ : /工作频道/ }).first().click();
    await main.locator('[data-act="attach"]').click();
    await dialog.getByLabel("I-01.wav", { exact: true }).check();
    await dialog.getByLabel("W-17.xlsx", { exact: true }).check();
    await dialog.getByRole("button", { name: "确定", exact: true }).click();
    await main.getByRole("textbox", { name: "消息或任务要求" }).fill((mode === "dm" ? "" : "@" + name + " ") + prompt);
    await main.getByRole("button", { name: "发送", exact: true }).click();
    const { s: current, task, draft } = await delivered(room.id, 1);
    const answer = current.channels.find(c => c.id === room.id).messages.find(m => m.reply === task.origin && m.artifact === draft.id);
    assert.ok(answer);
    assert.match(draft.body, /12\s*分钟|十二分钟/);
    assert.match(draft.body, /30\s*分钟|三十分钟/);
    assert.match(draft.body, /不能|单个|仅|不足|无法|样本/);
    assert.equal(current.items.length, 0);
    const msg = main.locator("#msg-" + answer.id);
    for (const [label, value] of [["I-01.wav · 00:03", 3], ["W-17.xlsx · 记录!B2", "09:00"], ["W-17.xlsx · 记录!C2", "09:12"]]) {
      await msg.getByRole("button", { name: label, exact: true }).click();
      if (typeof value === "number") {
        await dialog.getByText("已定位到 00:03").waitFor();
        assert.ok(Math.abs(await dialog.locator("audio").evaluate(el => el.currentTime) - value) < 0.1);
      } else {
        assert.equal(await dialog.locator("[data-selected-cell]:focus").innerText(), value);
      }
      if (shots && value === "09:12") await page.screenshot({ path: join(shots, mode + "-original-cell.png") });
      await page.keyboard.press("Escape");
    }
    if (shots) await page.screenshot({ path: join(shots, mode + "-response.png") });
    checkpoint(stage, { session: task.id, origin: task.origin, reply: answer.id, doc: draft.id });
    const visible = (await viewer.snapshot()).spaces[0];
    assert.equal(visible.tasks.some(t => t.id === task.id), mode !== "dm");
    await assert.rejects(viewer.command("session.revokeAttachment", { id: task.id, doc: fixture.workbook.doc }));
    console.log(JSON.stringify({ mode, run: task.id, draft: draft.id, reply: answer.id, usage: task.usage.at(-1),
      result: draft.body, citations: draft.citations.map(c => [c.title, c.revision, c.cell || c.stamp]) }));
    stage = mode + " 撤回表格授权后复核第二稿";
    await msg.getByRole("button", { name: "查看工作会话" }).click();
    const revoke = main.getByRole("button", { name: "撤回 W-17.xlsx 的会话授权", exact: true });
    await revoke.click();
    await revoke.waitFor({ state: "detached" });
    await main.getByRole("textbox", { name: "补充要求" }).fill("仅依据仍获授权的原件再次复核。缺少工单时明确写出缺口，直接提交文字说明。");
    await main.getByRole("button", { name: "提交补充", exact: true }).click();
    const follow = await delivered(room.id, 2);
    assert.equal(follow.task.inputs.some(i => i.id === fixture.workbook.doc), false);
    assert.ok(follow.task.revokedInputs.includes(fixture.workbook.doc));
    assert.equal(follow.draft.citations?.some(c => c.doc === fixture.workbook.doc) || false, false);
    assert.doesNotMatch(follow.draft.body, /09:00|09:12|12\s*分钟|十二分钟/);
    assert.match(follow.draft.body, /缺|[未不无]能|无法|不足|未[提获]/);
    assert.equal(follow.s.items.length, 0);
    checkpoint(stage, { session: follow.task.id, doc: follow.draft.id, items: 0 });
    console.log(JSON.stringify({ mode, afterRevocation: follow.draft.id, result: follow.draft.body }));
  }
} catch (error) {
  await captureFailure(page, stage);
  throw error;
} finally {
  if (app) await app.close();
  await h.close();
}
