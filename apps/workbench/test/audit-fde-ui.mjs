import assert from "node:assert/strict";
import { join,dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { _electron } from "playwright-core";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const exe=process.env.MIRADESK_TEST_EXE;
const h=await host("audit-fde","127.0.0.1",exe && join(dirname(exe),"resources/app/host.mjs"));

const dir=join(process.env.QAOUT||".local","results",process.argv[2]||"audit-fde");
mkdirSync(dir,{recursive:true});
let app,p;
try {
  app=await _electron.launch({executablePath:exe,args:[...(exe?[]:["."]),"--disable-gpu","--user-data-dir="+join(h.folder,"profile")],
    env:{...process.env,DAILY_WORKBENCH_DATA:h.folder,DAILY_WORKBENCH_PORT:new URL(h.base).port}});
  p=await workbenchWindow(app,h.base);
  p.setDefaultTimeout(9000);
  await p.setViewportSize({width:1360,height:900});
  const shot=name=>p.screenshot({path:join(dir,name+".png")});
  const nav=id=>p.locator('#rail [data-id="'+id+'"]').first().click();
  const act=action=>p.locator('[data-act="'+action+'"]:visible').first();
  const form=p.locator("#modalForm");
  const submit=()=>form.locator('footer .primary').click();
  const s=await h.snapshot();
  const bot=s.assistants.find(a=>a.engine==="local")?.id || await h.command("assistant.save",{name:"档案员",role:"仅整理材料",engine:"local"});
  const id=await h.command("loop.create",{title:"交接记录遗漏"});
  const loop=async()=> (await h.snapshot()).loops.find(x=>x.id===id);
  await nav("loops");
  await act("fde.session").click();
  await form.locator('[name="assistant"]').selectOption(bot);
  assert.match(await form.innerText(),/本地归档只整理资料/);
  await shot("scope");await submit();
  await p.locator('#shell[data-place="tasks"]').waitFor();
  await p.waitForTimeout(850);
  assert.equal((await loop()).collectionCards.length,0);
  console.log("T08 local archive no collection cards");
  await nav("loops");await act("fde.cardAdd").click();
  for(const [key,value] of [["title","工单原文"],["prompt","请提供当天首次响应时间"],["why","确认响应是否达标"]])await form.locator('[name="'+key+'"]').fill(value);
  await submit();await act("fde.cardRespond").click();
  await form.locator('[name="responseText"]').fill("经办人回忆为 12 分钟，尚未核对");
  await submit();
  await p.getByText(/人工回填 · 需核对原始证据/).first().waitFor();
  assert.equal((await loop()).collectionCards.length,1);
  await shot("manual");console.log("T08 manual source clear");
  await nav("plugins");
  await p.locator("#mkPluginSearch").fill("Slack");await p.waitForTimeout(400);
  const main=p.locator("#main");
  assert.match(await main.innerText(),/不能发送/);
  const access=mode=>p.locator('#main [data-act="market.access"][data-id="'+mode+'"]');
  await access("saved").click();
  assert.doesNotMatch(await main.innerText(),/不能发送/);
  await access("all").click();await p.getByText(/不能发送/).first().waitFor();
  await p.locator("#mkPluginSearch").fill("Computer Use");await access("builtin").click();
  await p.getByText("查看 Windows 审稿方式 ›",{exact:true}).first().waitFor();
  await shot("builtin");console.log("T09 filters + Computer Use OK");
} catch(err) {
  console.log(await p?.evaluate(()=>[document.querySelector("#main")?.innerText.slice(0,150),document.querySelector("#dialog")?.innerText.slice(0,120)]));
  await p?.screenshot({path:join(dir,"failed-fde.png")});
  throw err;
} finally {await app?.close();await h.close();}
