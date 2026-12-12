import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("forward", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app;
try {
  const s = await h.snapshot(), channel = s.channels[0].id, dm = s.channels[1].id;
  const dest = await h.command("channel.create", { name: "例会动态" });
  const member = await h.command("member.save", { name: "测试群友", role: "viewer" });
  const team = await h.command("team.create", {
    name: "会务组", assistants: s.assistants.map(a => a.id), lead: s.assistants[0].id, members: [member],
  });
  const viewer = await h.paired(member);
  const outsider = await h.paired(await h.command("member.save", { name: "组外访客", role: "viewer" }));
  const file = await h.command("doc.save", { title: "会前备忘", body: "日历参考" });
  const add = (channel, text, docs = []) => h.command("message.send", { channel, text, docs });
  const first = await add(channel, "早上例会", [file]), last = await add(channel, "晚间回顾", [file]);
  const personal = await add(dm, "私人"), restricted = await add(team, "小组");
  for (const [source, id] of [[dm, personal], [team, restricted]])
    await assert.rejects(h.command("message.forward", { channel: source, id, to: channel }), /私信|群|分享|转发/);
  await assert.rejects(h.command("message.forward", {
    channel, id: first, to: team, forwardCheck: { teamRevision: 0, edits: [0] },
  }), /变更/);
  await assert.rejects(h.command("message.forwardBatch", {
    channel, ids: [first, last], to: dest, forwardCheck: { teamRevision: 0, edits: [0, 1] },
  }), /变更/);
  app = await _electron.launch({
    cwd, executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port },
  });
  const page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const main = page.locator("#main"), dialog = page.locator("#dialog");
  const room = id => page.locator('#side [data-id="' + id + '"]').first().click();
  const more = async (id, action) => {
    const row = main.locator("#msg-" + id);
    await row.hover();
    const selector = '[data-act="mail.' + action + '"]';
    if (action === "forward") return row.locator(".msgtools " + selector).click();
    await row.locator('[data-act="mail.message"]').click();
    await page.locator("#messageMenu " + selector).click();
  };
  const choice = dialog.locator("[name=to]"), submit = dialog.locator("footer .primary");
  const preview = dialog.locator("[data-forward-preview]");
  const option = id => choice.locator('option[value="' + id + '"]').textContent();
  await room(channel);
  for (const batch of [false, true]) {
    await more(batch ? last : first, batch ? "forwardBatch" : "forward");
    assert.equal(await choice.inputValue(), "");
    assert.equal(await submit.isDisabled(), true);
    assert.match(await option(team), /^群聊 · 会务组（2 人/);
    assert.match(await option(dm), /^我的私信/);
    assert.match(await option(dest), /^共享频道/);
    await choice.selectOption(team);
    assert.match(await dialog.locator("[data-forward-audience]").textContent(), /测试群友/);
    if (batch) {
      assert.equal(await submit.isDisabled(), true);
      await dialog.locator('[value="' + first + '"]').check();
      assert.match(await preview.textContent(), /2 条消息 · 1 份附件/);
      assert.match(await preview.textContent(), /早上例会.*晚间回顾/s);
    }
    assert.match(await preview.textContent(), /会前备忘/);
    if (process.env.DAILY_FORWARD_SHOTS)
      await page.screenshot({ path: join(process.env.DAILY_FORWARD_SHOTS, batch ? "batch.png" : "single.png") });
    if (!batch) await choice.selectOption(dest);
    await submit.click();
    await dialog.waitFor({ state: "hidden" });
  }
  const after = await h.snapshot();
  const [single] = after.channels.find(x => x.id === dest).messages;
  const delivered = after.channels.find(x => x.id === team).messages.filter(x => x.bundle);
  assert.equal(delivered.length, 1);
  const [bundle] = delivered;
  const inside = (await viewer.snapshot()).spaces[0], outside = (await outsider.snapshot()).spaces[0];
  assert.equal(inside.channels.find(x => x.id === team).messages.at(-1).id, bundle.id);
  assert.equal(outside.channels.some(x => x.id === team), false);
  assert.deepEqual(single.docs, [file]);
  assert.deepEqual(bundle.docs, [file]);
  assert.deepEqual(bundle.bundle.ids, [first, last]);
  const locate = async batch => {
    const row = main.locator("#msg-" + (batch ? bundle.id : single.id));
    if (!batch) return row.locator("[data-act=found]").click();
    await row.locator("summary").click();
    await main.getByRole("button", { name: "定位原消息 2" }).click();
  };
  for (const batch of [false, true]) {
    await room(batch ? team : dest);
    await locate(batch);
    await main.locator("#msg-" + (batch ? last : first)).waitFor();
  }
  await h.command("message.delete", { channel, id: first, expectedRevision: 0 });
  await main.locator("#msg-" + first).waitFor({ state: "detached" });
  await room(dest);
  await locate(false);
  await page.locator("#toast.visible").filter({ hasText: /原消息已撤回/ }).waitFor();
  assert.equal(await main.locator("#msg-" + single.id).isVisible(), true);
  await room(team);
  const privateRow = main.locator("#msg-" + restricted);
  await privateRow.hover();
  assert.equal(await privateRow.locator('[data-act="mail.forward"]').count(), 0);
  await privateRow.locator('[data-act="mail.message"]').click();
  const menu = page.locator("#messageMenu");
  await menu.waitFor();
  assert.match(await menu.textContent(), /群消息仅在本群可见/);
  assert.equal(await menu.locator('[data-act="mail.forward"], [data-act="mail.forwardBatch"]').count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS 单条与合并转发，接收范围、预览、去重、并发保护、定位和原件失效");
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
