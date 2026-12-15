import assert from "node:assert/strict";
import { join,dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { _electron } from "playwright-core";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { startResponseTimeTool } from "./response-time-mcp.mjs";

const exe=process.env.MIRADESK_TEST_EXE;
const h=await host("audit-tools","127.0.0.1",exe && join(dirname(exe),"resources/app/host.mjs"));
const tool=await startResponseTimeTool();
const dir=join(process.env.QAOUT||".local","results",process.argv[2]||"audit-tools");
mkdirSync(dir,{recursive:true});
let app,p;
try {
  const s=await h.snapshot(),channel=s.channels[0].id;
  const assistant=await h.command("assistant.save",{name:"回执核对员",role:"核对工单原文",engine:"local"});
  const item=await h.command("item.create",{channel,title:"核对工单 W-17",owner:"owner"});
  const id=await h.command("connector.add",{name:"响应核算",url:tool.url});
  const args={ticket:"W-99",start:"09:00",end:"09:55"};
  const binding=await h.command("connector.bind",{id,assistant,tool:"response_time",args});
  app=await _electron.launch({executablePath:exe,args:[...(exe?[]:["."]),"--disable-gpu","--user-data-dir="+join(h.folder,"profile")],
    env:{...process.env,DAILY_WORKBENCH_DATA:h.folder,DAILY_WORKBENCH_PORT:new URL(h.base).port}});
  p=await workbenchWindow(app,h.base);
  p.setDefaultTimeout(9000);
  await p.setViewportSize({width:1360,height:900});
  const shot=name=>p.screenshot({path:join(dir,name+".png")});
  const f=p.locator("#modalForm");
  const btn=name=>f.getByRole("button",{name,exact:true});
  async function invite(){
    await p.locator('#rail [data-id="items"]').first().click();
    await p.locator('#main [data-act="plan.detail"][data-id="'+item+'"]').first().click();
    await btn("评论").click();
    await f.getByLabel("评论",{exact:true}).fill("@回执核对员 核对 W-17，其他工单只用于对比");
    await btn("发表").click();
    await f.locator('[name="mcpBinding"]').selectOption(binding);
    const hint=await f.locator("#tool-target").innerText();
    for(const term of ["W-17","W-99","09:55","仅用于对比"]) assert.ok(hint.includes(term),term);
  }
  await invite();
  await btn("确认邀请").click();
  await f.getByText("请先核对工具的查询目标和字段。",{exact:true}).first().waitFor();
  await shot("target");
  await p.keyboard.press("Escape");
  await f.waitFor({state:"hidden"});
  assert.equal(tool.calls.length,0);
  console.log("unchecked + Esc -> 0 requests");
  await invite();
  await f.getByLabel(/已核对目标/).check();
  await btn("确认邀请").click();
  await btn("查看审查意见").first().waitFor();
  await f.getByText("工具回执 · 响应核算 · response_time",{exact:true}).first().click();
  await f.getByText(/查询工单 W-99/).first().waitFor();
  await f.getByText(/W-99 首次响应 55 分钟/).first().waitFor();
  await shot("receipt");
  assert.deepEqual(tool.calls,[{name:"response_time",arguments:args}]);
  await h.command("connector.toggle",{id,binding,enabled:false});
  await assert.rejects(h.command("item.inviteReviewer",{id:item,assistant,text:"验证停用",docs:[],mcpBinding:binding}),/未获此 MCP 工具授权/);
  assert.equal(tool.calls.length,1);
  console.log("T09 confirmed W-99 55 min once, disabled binding blocked");
  const t=(await h.snapshot()).tasks.find(t=>t.delegatedItem===item);
  await p.keyboard.press("Escape");
  await p.locator('#rail [data-id="tasks"]').first().click();
  await p.locator('#side [data-act="task"][data-id="'+t.id+'"]').first().click();
  const open=p.locator('#main .desk-turn [data-act="trace.open"]').first();
  await open.focus();await open.press("Enter");
  await p.locator("#dailyTraceTitle").waitFor();
  const search=p.locator('input[data-filter="query"]');
  await search.fill("MCP");
  await h.command("session.pin",{id:t.id,pinned:true});
  await p.waitForTimeout(650);
  assert.equal(await search.inputValue(),"MCP");
  assert.ok(await search.evaluate(el=>document.activeElement===el));
  await shot("trace");
  await p.keyboard.press("Escape");
  await p.locator("#dailyTraceTitle").waitFor({state:"hidden"});
  assert.ok(await open.evaluate(el=>document.activeElement===el));
  console.log("T11/T15 trace filter + focus after pin and Escape OK");
} catch(err) {
  if(p) await p.screenshot({path:join(dir,"failed-tools.png")}).catch(()=>{});
  throw err;
} finally {
  await app?.close();await tool.close();await h.close();
}
