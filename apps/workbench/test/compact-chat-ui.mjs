import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("compact-chat", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page;
const shot = async name => {
  if (page && process.env.DAILY_HANDOFF_SHOTS)
    await page.screenshot({path:join(process.env.DAILY_HANDOFF_SHOTS, name + ".png")});
};
try {
  const custom = await h.command("assistant.save",{name:"活动策划",role:"根据社区材料安排活动",engine:"local"});
  const s = await h.snapshot(), bot = s.assistants.find(a => a.name === "资料归档员");
  app = await _electron.launch({
    cwd, executablePath:binary,
    args:[...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir="+join(h.folder,"desktop")],
    env:{...process.env, DAILY_WORKBENCH_PORT:new URL(h.base).port, DAILY_WORKBENCH_DATA:h.folder},
  });
  page = await workbenchWindow(app,h.base);
  const errors = [];
  page.on("pageerror",e => errors.push(e.message));
  page.setDefaultTimeout(8500);
  const main = page.locator("#main"), dialog = page.locator("#dialog");
  const button = (scope,name) => scope.getByRole("button",{name,exact:true});
  const choose = name => dialog.getByRole("checkbox",{name,exact:true});
  const sidebar = page.locator("#side");
  await sidebar.locator(".desk-room").first().waitFor();
  const draft = page.locator("#draft");
  const measure = () => page.evaluate(() => {
    const size = sel => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize);
    return { name:size(".desk-room b"), hint:size(".desk-room small"), input:size("#draft"),
      title:size(".desk-sidehead h2"), dpr:devicePixelRatio };
  });
  const initial = await measure();
  assert.deepEqual(initial, {name:13, hint:12, input:13, title:16, dpr:initial.dpr});
  assert.equal(await page.locator(".inspecthead").isVisible(), false);
  await shot("compact-home");
  const appearance = () => page.locator('[data-act="desk.theme"]').click();
  await appearance();
  for (const [value, size] of [["125%",16.25],["112.5%",14.625],["93.75%",12.1875],["87.5%",11.375]]) {
    await dialog.locator('[data-id="' + value + '"]').click();
    assert.equal((await measure()).input,size);
  }
  await page.reload();
  await draft.waitFor();
  assert.equal((await measure()).input,11.375);
  await appearance();
  await dialog.locator('[data-id="100%"]').click();
  await page.keyboard.press("Escape");
  await button(sidebar,"私信").click();
  await sidebar.locator(".desk-room").first().click();
  await button(sidebar,"找助手").click();
  await dialog.getByRole("button",{name:/资料归档员.*发私信/}).click();
  await main.getByRole("heading",{name:bot.name,exact:true}).waitFor();
  await draft.fill("私人草稿");
  await button(sidebar,"群聊").click();
  assert.equal(await draft.count(),0);
  await button(sidebar,"新建协作群").click();
  await dialog.getByLabel("群名称").fill("周末读书会");
  await choose("活动策划").check();
  await choose(bot.name).check();
  await dialog.getByLabel("总控助手").selectOption(custom);
  await button(dialog,"创建并进入").click();
  await main.getByText("周末读书会",{exact:true}).waitFor();
  assert.equal(await draft.inputValue(),"");
  const channel = (await h.snapshot()).channels.find(c=>c.name==="周末读书会").id;
  const request = "帮我策划周六下午的读书会，整理活动安排和通知";
  await draft.fill(request);
  const preview = button(main,"安排分工");
  await preview.click();
  assert.ok(await button(dialog,"发送并开始协作").isDisabled());
  await dialog.getByText(/只能归档材料/).waitFor();
  await button(dialog,"取消").click();
  assert.equal(await draft.inputValue(), request);
  const canceled = await h.snapshot();
  assert.equal(canceled.channels.find(c=>c.id===channel).messages.length,0);
  assert.equal(canceled.tasks.length,0);
  await button(sidebar,"私信").click();
  await sidebar.locator(".desk-room").filter({hasText:bot.name}).first().click();
  assert.equal(await draft.inputValue(),"私人草稿");
  await button(sidebar,"群聊").click();
  await sidebar.locator(".desk-room").first().click();
  assert.equal(await draft.inputValue(),request);
  const title = "读书会安排";
  await h.command("doc.save",{channel, title, body:"周六下午两点在二楼阅览室集合，带一本想分享的书。"});
  await page.reload();
  await main.getByText("周末读书会",{exact:true}).waitFor();
  await main.locator('[data-act="attach"]').click();
  await dialog.getByLabel(title,{exact:true}).check();
  await button(dialog,"确定").click();
  await draft.fill(request);
  await shot("compact-group");
  await preview.click();
  const rows = dialog.locator("[data-participant]");
  await rows.nth(0).locator("[name=grant]").check();
  assert.ok(await button(dialog,"发送并开始协作").isDisabled());
  await rows.nth(1).locator("[name=grant]").check();
  await dialog.locator(".team-advanced summary").click();
  await dialog.locator("[name=summaryAssistant]").selectOption({ index: 1 });
  await shot("compact-preview");
  await button(dialog,"发送并开始协作").click();
  await main.getByText("已汇总",{exact:true}).first().waitFor();
  const state = await h.snapshot();
  const room = state.channels.find(c=>c.id===channel);
  const origin = room.messages.find(m=>m.body===request);
  assert.equal(room.messages.filter(m=>m.body===request).length,1);
  assert.equal(origin.teamRun.status,"completed");
  assert.equal(state.tasks.length,3);
  assert.equal(state.items.length,0);
  assert.equal(room.messages.filter(m=>m.teamSummary && m.reply===origin.id).length,1);
  assert.equal(await draft.inputValue(),"");
  const reading = await main.locator(".bubble .markdownPreview").first().evaluate(el=>getComputedStyle(el).fontSize);
  assert.equal(reading,"13px");
  await sidebar.getByText("已汇总 · " + request, {exact:true}).waitFor();
  await main.locator(".team-report").getByText(/二楼阅览室/).first().waitFor();
  const report = await main.locator(".team-report").innerText();
  assert.equal(report.split("二楼阅览室").length - 1, 1);
  assert.equal(await main.locator(".team-sources [data-act=doc]").count(), 2);
  const progress = main.getByRole("region", {name:"协作进度"});
  assert.equal(await progress.locator(".team-row:visible").count(), 0);
  await progress.locator("summary").click();
  await progress.getByRole("button",{name:"查看交稿"}).nth(2).waitFor();
  await progress.locator("summary").click();
  await shot("compact-summary");
  await page.locator('#toolrail [data-id="activity"]').click();
  assert.equal(await page.locator("#inspect .desk-side-row").count(),1);
  await page.locator("#inspect .desk-side-row").click();
  await page.locator('#toolrail [data-id="activity"]').click();
  await button(sidebar,"私信").click();
  await sidebar.locator(".desk-room").filter({hasText:bot.name}).first().click();
  // Sending in the group clears that room only. Revisit the DM after a reload,
  // then clear it explicitly and verify the empty draft also survives switching.
  assert.equal(await draft.inputValue(),"私人草稿");
  await shot("private-draft-restored");
  await draft.fill("");
  await button(sidebar,"群聊").click();
  await sidebar.locator(".desk-room").filter({hasText:"周末读书会"}).first().click();
  assert.equal(await draft.inputValue(),"");
  await button(sidebar,"私信").click();
  await sidebar.locator(".desk-room").filter({hasText:bot.name}).first().click();
  assert.equal(await draft.inputValue(),"");
  assert.deepEqual(errors,[]);
  console.log("PASS",initial, reading, origin.teamRun.status, state.tasks.length);
} catch(e) {
  await shot("compact-error");
  throw e;
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
