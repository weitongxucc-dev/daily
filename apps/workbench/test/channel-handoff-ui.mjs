import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("channel", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page;
async function shot(name) {
  if (process.env.DAILY_HANDOFF_SHOTS && page)
    await page.screenshot({
      path: join(process.env.DAILY_HANDOFF_SHOTS, name + ".png"),
      animations: "disabled",
    });
}
try {
  const space = await h.snapshot(),
    channel = space.channels[0].id;
  const primary = space.assistants.find((a) => a.engine === "local");
  const reviewer = await h.command("assistant.save", {
    name: "会务复核员",
    engine: "local",
    role: "核对会议时间、地点与人员。",
  });
  const doc = await h.command("doc.save", { title: "议程", body: "周四上午十点，三楼会议室。" });
  const viewerId = await h.command("member.save", { name: "访客", role: "viewer" });
  const viewer = await h.paired(viewerId);
  app = await _electron.launch({
    cwd,
    executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(h.base).port, DAILY_WORKBENCH_DATA: h.folder },
  });
  page = await workbenchWindow(app, h.base);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);
  const main = page.locator("#main"),
    dialog = page.locator("#dialog");
  const button = (scope, name) => scope.getByRole("button", { name, exact: true });
  await main.locator('[data-act="attach"]').click();
  await dialog.getByLabel("议程", { exact: true }).check();
  await button(dialog, "确定").click();
  await main
    .getByRole("textbox", { name: "消息或任务要求" })
    .fill("请把花园开放日的会前安排整理成一份会议通知。");
  await button(main, "发送").click();
  await button(main, "交给助手").click();
  const original = (await h.snapshot()).channels[0].messages[0];
  await assert.rejects(viewer.command("message.handoff", { channel, id: original.id }), /访客/);
  await button(dialog, "取消").click();
  assert.equal((await h.snapshot()).tasks.length, 0);
  await button(main, "交给助手").click();
  await dialog.getByLabel("主责助手").selectOption(primary.id);
  await dialog.getByLabel(/议程/).check();
  await h.command("message.edit", {
    channel,
    id: original.id,
    expectedRevision: 0,
    text: "请把周四花园开放日的会前安排整理成一份会议通知。",
  });
  await button(dialog, "确认交办").click();
  await dialog.getByText(/已变化/).waitFor();
  assert.equal((await h.snapshot()).tasks.length, 0);
  await button(dialog, "取消").click();
  await main
    .getByText(/请把周四花园开放日/)
    .first()
    .waitFor();
  await button(main, "交给助手").click();
  await dialog.getByLabel("主责助手").selectOption(primary.id);
  await dialog.getByLabel(/议程/).check();
  await shot("channel-handoff");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    window.receivedClips = [];
    new MutationObserver(() => {
      for (const a of document.getAnimations()) {
        if (a.id.startsWith("daily-") && a.effect.target.closest(".taskcard"))
          window.receivedClips.push(a.id);
      }
    }).observe(document.querySelector("#main"), {childList:true});
  });
  const submitted = page.waitForRequest(
    (request) => request.url() === h.base + "/api/command" && request.postDataJSON()?.op === "message.handoff",
  );
  await button(dialog, "确认交办").click();
  const packet = (await submitted).postDataJSON();
  await button(main, "邀请另一位助手复核").click();
  const lead = (await h.snapshot()).tasks[0];
  assert.deepEqual(
    lead.inputs.map((i) => i.id),
    [doc],
  );
  assert.equal(lead.origin, original.id);
  // Simulate a lost response after the command committed.
  const replay = await fetch(h.base + "/api/command", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(packet),
  });
  assert.equal((await replay.json()).id, lead.id);
  assert.equal((await h.snapshot()).tasks.length, 1);
  assert.equal(await dialog.locator('option[value="' + primary.id + '"]').count(), 0);
  await dialog.getByLabel("复核助手").selectOption(reviewer);
  await button(dialog, "确认复核").click();
  const state = await until(h.snapshot, (s) => s.tasks.length === 2 && s.tasks.every((t) => t.versions.length));
  const [review, first] = state.tasks;
  assert.equal(first.id, lead.id);
  assert.equal(review.origin, original.id);
  assert.equal(review.assistant, reviewer);
  assert.ok(review.notes.includes("原要求：" + first.prompt));
  assert.deepEqual(
    review.inputs.map((i) => i.id),
    [first.versions[0]],
  );
  const messages = state.channels[0].messages;
  assert.equal(messages[0].task, first.id);
  const replies = messages.filter((m) => m.artifact && m.reply === original.id);
  assert.equal(replies.length, 2);
  const last = main.locator("#msg-" + replies.at(-1).id);
  await last.waitFor();
  await page.waitForFunction(() => window.receivedClips.includes("daily-review"));
  await page.waitForFunction(() => !document.getAnimations().some(a => a.id.startsWith("daily-")));
  await shot("channel-reviewed");
  await last.locator('[data-act="doc"]').first().click();
  await page.locator("#readerDock").locator("#documentPreview").waitFor();
  assert.equal((await h.snapshot()).items.length, 0);
  assert.deepEqual(errors, []);
  console.log(
    "通过",
    JSON.stringify({
      origin: original.id,
      primary: first.id,
      review: review.id,
      replies: replies.length,
      items: 0,
    }),
  );
} catch (error) {
  await shot("channel-error");
  throw error;
} finally {
  try {
    await app?.close();
  } finally {
    await h.close();
  }
}
