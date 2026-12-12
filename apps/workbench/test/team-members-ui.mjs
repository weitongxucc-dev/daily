import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("team-members", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page;
const shot = async name => {
  if (page && process.env.DAILY_HANDOFF_SHOTS)
    await page.screenshot({path:join(process.env.DAILY_HANDOFF_SHOTS, name + ".png")});
};
try {
  const peer = await h.command("member.save",{name:"活动主理人",role:"member"});
  const other = await h.command("member.save",{name:"其他组管理员",role:"admin"});
  const member = await h.paired(peer), stranger = await h.paired(other);
  const custom = await h.command("assistant.save",{name:"活动策划",role:"根据社区材料安排活动",engine:"local"});
  const s = await h.snapshot(), bot = s.assistants.find(a => a.name === "资料归档员");
  const dm = s.channels.find(c => c.assistantId === bot.id);
  const privateNote = await h.command("doc.save",{title:"个人备忘",body:"不出现在群中",channel:dm.id});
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
  const members = () => page.locator('#rail [data-id="members"]').click();
  await members();
  await sidebar.getByRole("button",{name:/新建协作群/}).click();
  await dialog.getByLabel("群名称").fill("社区开放日");
  await choose("活动策划").check();
  assert.ok(await button(dialog,"创建并进入").isDisabled());
  await choose(bot.name).focus();
  await page.keyboard.press("Space");
  await dialog.getByLabel("总控助手").selectOption(custom);
  await shot("team-picker");
  await button(dialog,"创建并进入").click();
  await main.getByText("社区开放日",{exact:true}).waitFor();
  await shot("team-room");
  const after = await h.snapshot(), group=after.channels.find(r => r.name==="社区开放日");
  assert.equal(group.team.lead,custom);
  const channel = group.id;
  const contents = async client => (await client.snapshot()).spaces[0];
  const hidden = async client => {
    const state = await contents(client);
    assert.ok(!state.channels.some(c => c.id === channel));
    assert.ok(!state.tasks.some(t => t.channel === channel));
    assert.ok(!JSON.stringify(state).includes("独立活动议程"));
    await assert.rejects(client.command("message.post",{channel,text:"旁听"}),/访问范围/);
  };
  await hidden(member);
  await hidden(stranger);
  await assert.rejects(h.command("message.post",{channel,text:"私信",docs:[privateNote]}),/私信/);
  await assert.rejects(h.command("message.post",{channel,text:"@研究助手 整理"}),/群内助手/);
  const note = await h.command("doc.save",{channel,title:"独立活动议程",body:"周六 9 点开放社区花园"});
  const origin = await h.command("message.post",{channel,text:"@资料归档员 归档独立活动议程",docs:[note]});
  const finished = await until(h.snapshot,s => s.tasks.some(t => t.origin===origin && t.versions.length));
  const task = finished.tasks.find(t => t.origin===origin);
  assert.equal(task.status,"review");
  assert.equal(finished.items.length,0);
  await button(main,"群成员").click();
  await choose("活动主理人").check();
  await button(dialog,"保存成员").click();
  await dialog.waitFor({state:"hidden"});
  const visible = await contents(member);
  assert.ok(visible.channels.some(c => c.id === channel));
  assert.ok(visible.docs.some(d => d.id===note));
  assert.ok(visible.docs.some(d => d.id===task.versions[0]));
  assert.ok(!visible.docs.some(d => d.id===privateNote));
  await assert.rejects(member.command("team.update",{id:channel}),/群主/);
  await assert.rejects(member.command("message.post",{channel:s.channels[0].id,text:"转交",docs:[note]}),/群内资料/);
  await assert.rejects(h.command("team.update",{id:channel,expectedRevision:1}),/群成员已变化/);
  await hidden(stranger);
  await button(main,"群成员").click();
  await choose("活动主理人").uncheck();
  await choose("活动策划").uncheck();
  await choose("写作助手").check();
  assert.equal(await dialog.getByLabel("总控助手").inputValue(),bot.id);
  await button(dialog,"保存成员").click();
  await dialog.waitFor({state:"hidden"});
  await hidden(member);
  await assert.rejects(member.command("doc.edit",{id:note,body:"修改"}),/访问范围/);
  await assert.rejects(member.command("task.note",{id:task.id,text:"继续"}),/访问范围/);
  await assert.rejects(h.command("message.post",{channel,text:"@活动策划 继续"}),/群内助手/);
  await h.command("assistant.installMarket",{kind:"team",id:"fde",engine:"local"});
  await members();
  await button(main,"用这个团队建群").first().click();
  assert.equal(await dialog.locator('input[name=assistants]:checked').count(),4);
  await button(dialog,"创建并进入").click();
  await main.getByText("FDE 企业交付小队",{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log("PASS 组群、可见范围、踢出、撤销助手、拒绝转发和跨群读取、FDE 市场组群", {channel,origin});
} catch(e) {
  await shot("team-error");
  throw e;
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
