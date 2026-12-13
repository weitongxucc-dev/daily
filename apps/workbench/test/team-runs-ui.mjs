import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { excelWorkbook } from "../public/office-export.js";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("team-run", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page;
async function shot(name) {
  if (process.env.DAILY_TEAM_SHOTS && page)
    await page.screenshot({ path: join(process.env.DAILY_TEAM_SHOTS, name + ".png"), animations: "disabled" });
}
try {
  const original = await h.snapshot();
  const lead = original.assistants.find((a) => a.engine === "local").id;
  const other = await h.command("assistant.save", { name: "活动协调员", role: "整理活动安排", engine: "local" });
  const rounds = [];
  const errors = [];
  for (const mode of ["活动安排", "现场交付"]) {
    let assistants = [lead, other];
    if (mode === "现场交付") {
      await h.command("assistant.installMarket", { kind: "team", id: "fde", engine: "local" });
      assistants = (await h.snapshot()).assistants
        .filter((a) => a.marketRole?.startsWith("fde-"))
        .slice(0, 2)
        .map((a) => a.id);
      assert.equal(assistants.length, 2);
    }
    const channel = await h.command("team.create", { name: mode, assistants, lead: assistants[0], members: [] });
    const title = mode + "备忘" + (mode === "现场交付" ? ".xlsx" : "");
    const doc =
      mode === "活动安排"
        ? await h.command("doc.save", { channel, title, body: "周六 10 点读书会。待确认：借阅室是否有空。" })
        : await h.upload(
            title,
            await excelWorkbook({
              cols: ["分店", "访谈分歧"],
              rows: [["黄浦", "周二是否延长营业？"]],
            }).arrayBuffer(),
          );
    rounds.push({ channel, title, mode, doc, assistants });
  }
  app = await _electron.launch({
    cwd,
    executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(h.base).port, DAILY_WORKBENCH_DATA: h.folder },
  });
  page = await workbenchWindow(app, h.base);
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);
  const main = page.locator("#main"),
    dialog = page.locator("#dialog");
  const button = (scope, name) => scope.getByRole("button", { name, exact: true });
  for (const { channel, title, mode, doc, assistants } of rounds) {
    const start = (await h.snapshot()).tasks.length;
    await page
      .locator('#side [data-id="' + channel + '"]')
      .first()
      .click();
    await main.locator('[data-act="attach"]').click();
    await dialog.getByLabel(title, { exact: true }).check();
    await button(dialog, "确定").click();
    await main
      .getByRole("textbox", { name: "消息或任务要求" })
      .fill(mode === "活动安排" ? "帮我把周六读书会安排整理成通知" : "请整理两位店长的意见并列出争议点");
    await button(main, "发送").click();
    await button(main, "分工协作").click();
    await button(dialog, "取消").click();
    assert.equal((await h.snapshot()).tasks.length, start);
    await button(main, "分工协作").click();
    const rows = dialog.locator("[data-participant]");
    await rows.nth(0).locator("[name=grant]").check();
    await rows.nth(1).locator("summary").click();
    await rows.nth(1).locator("[name=after]").selectOption(assistants[0]);
    await rows.nth(1).locator("textarea").fill("复核前序交稿并列出待决项。");
    await dialog.locator(".team-advanced summary").click();
    await dialog.locator("[name=summaryAssistant]").selectOption(assistants[0]);
    await dialog.locator("[name=budget]").fill("3");
    await shot("team-plan-" + start);
    await button(dialog, "确认分工").click();
    await main.getByRole("region", { name: "协作进度" }).getByText("已汇总", { exact: true }).waitFor();
    const state = await h.snapshot();
    const room = state.channels.find((c) => c.id === channel);
    const entry = room.messages[0];
    const run = entry.teamRun;
    assert.equal(run.used, 3);
    assert.equal(run.status, "completed");
    const tasks = run.steps.map((step) => state.tasks.find((t) => t.id === step.task));
    assert.equal(state.tasks.length, start + 3);
    assert.deepEqual(
      tasks.map((t) => t.inputs.map((d) => d.id)),
      [[doc], [run.steps[0].result], run.steps.slice(0, -1).map((step) => step.result)],
    );
    assert.ok(tasks.every((t) => t.origin === entry.id && t.channel === channel));
    const summary = room.messages.find((m) => m.teamSummary);
    assert.equal(summary.reply, entry.id);
    const report = state.docs.find((d) => d.id === summary.artifact);
    assert.match(report.body, /各方贡献/);
    assert.match(report.body, /分歧/);
    assert.match(report.body, /待决项/);
    const links = main.locator("#msg-" + summary.id + ' .team-sources [data-act="doc"]');
    assert.equal(await links.count(), 2);
    await links.first().hover();
    await shot("team-result-" + start);
    await links.first().click();
    await page.locator("#readerDock").locator("#documentPreview").waitFor();
    await page.locator("#readerDock").locator('[data-act="reader.close"]').first().click();
    if (mode === "现场交付") {
      const cited = main
        .locator("#msg-" + summary.id + ' .team-sources [data-act="chat.citation"]')
        .filter({ hasText: "B2" });
      await cited.click();
      assert.equal(await dialog.locator("[data-selected-cell]").innerText(), "周二是否延长营业？");
      await dialog.locator('[data-act="dismiss"]').first().click();
    }
    assert.equal((await h.snapshot()).items.length, 0);
    console.log(
      "通过",
      JSON.stringify({ mode, origin: entry.id, summary: summary.artifact, used: run.used, items: 0 }),
    );
  }
  assert.deepEqual(errors, []);
} catch (error) {
  await shot("team-error");
  throw error;
} finally {
  try {
    await app?.close();
  } finally {
    await h.close();
  }
}
