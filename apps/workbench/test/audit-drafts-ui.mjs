import assert from "node:assert/strict";
import { join,dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { _electron } from "playwright-core";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const exe=process.env.MIRADESK_TEST_EXE;
const h=await host("audit-drafts","127.0.0.1",exe && join(dirname(exe),"resources/app/host.mjs"));

const dir=join(process.env.QAOUT||".local","results",process.argv[2]||"audit-drafts");
mkdirSync(dir,{recursive:true});
let app,p;
try {
  const spaceA=(await h.snapshot()).id;
  const spaceB=await h.command("space.create",{name:"空间 B"});
  for(const [title,body] of [["甲方","200"],["乙方","700"]]) {
    const workspace=await h.command("filedesk.workspace",{title});
    await h.command("filedesk.file",{workspace,path:"材料/签收记录.md",body});
  }
  const launch=async()=>{
    app=await _electron.launch({executablePath:exe,args:[...(exe?[]:["."]),"--disable-gpu","--user-data-dir="+join(h.folder,"profile")],
      env:{...process.env,DAILY_WORKBENCH_DATA:h.folder,DAILY_WORKBENCH_PORT:new URL(h.base).port}});
    p=await workbenchWindow(app,h.base);
    p.setDefaultTimeout(7000);await p.setViewportSize({width:1360,height:900});
    await p.locator("#draft").waitFor();
  };
  await launch();
  const draft=()=>p.locator("#draft"), chips=()=>p.locator("#composer .contextchip");
  const switchTo=async id=>{
    await p.locator('#rail [data-act="spaces"]').press("Enter");
    const q=p.locator(".space-menu input");
    await q.fill(id===spaceB?"空间 B":(await h.snapshot()).name);
    const target=p.locator('.space-menu [data-space-id="'+id+'"]');
    await target.first().waitFor();
    await q.press("Enter");
    await p.waitForFunction(id=>localStorage.space===id,id);
    await draft().waitFor();
  };
  await draft().fill("只属于甲空间的临时消息");
  await p.locator('[data-act="attach"]:visible').first().click();
  for(const name of ["甲方","乙方"])await p.locator('#dialog label').filter({hasText:name}).locator('input').check();
  await p.locator('#dialog footer .primary').click();
  const verify=async()=>{
    assert.equal(await draft().inputValue(),"只属于甲空间的临时消息");
    const refs=await chips().innerText();
    assert.equal(refs.match(/签收记录\.md/g)?.length,2);
    assert.match(refs,/甲方/);
    assert.match((await chips().allTextContents()).join(""),/乙方/);
  };
  await verify();await switchTo(spaceB);
  assert.equal(await draft().inputValue(),"");assert.equal(await chips().count(),0);
  await draft().fill("第二空间");
  await switchTo(spaceA);await verify();
  await p.reload();await draft().waitFor();await verify();
  console.log("A/B/A + reload, two references and message OK");
  await app.close();app=null;const origin=h.base;await h.stop();await h.start({reusePort:true});assert.equal(h.base,origin);await launch();
  await verify();
  await p.screenshot({path:join(dir,"restart.png")});
  console.log("host + window restart OK");
  await p.route("**/api/state",async route=>{
    const response=await route.fetch(),json=await response.json();
    json.actorId="synthetic-other";
    await route.fulfill({response,json});
  });
  await p.reload();await draft().waitFor();
  assert.equal(await draft().inputValue(),"");assert.equal(await chips().count(),0);
  await p.unroute("**/api/state");
  await p.reload();await draft().waitFor();await verify();
  console.log("synthetic identity switch + original restored OK");
  for(const theme of ["light","dark"]){
    await p.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    for(const place of ["members","automation","workspace"]){
      await p.locator('#rail [data-id="'+place+'"]').first().click();
      if(place==="workspace"){
        await p.locator('[data-act="files.work-new"]:visible').first().press("Enter");
        await p.locator('#modalForm [name=title]').fill("乙方");
        await p.locator('#modalForm [name=title]').press("Enter");
        await p.locator("#modalForm [role=alert]").filter({hasText:/重复/}).waitFor();
      }
      await p.waitForTimeout(190);
      const sample=await p.evaluate(()=>{
        const list=[];
        const selectors=["#rail .active","#main .mk-link","#rail [aria-current=page]","#main .dp-primary","#main a","#main .textbtn","#side .textbtn","#modalForm [role=alert]","#dialog[open] .primary","#main button:disabled","#rail .mark","#main button","#side button"];
        for(const selector of selectors){
          const el=Array.from(document.querySelectorAll(selector)).find(e=>e.offsetWidth && e.innerText.trim());
          if(!el)continue;
          const c=getComputedStyle(el),chain=[];let parent=el;
          while(parent){const bg=getComputedStyle(parent);if(bg.backgroundColor!=="rgba(0, 0, 0, 0)"||bg.opacity!=="1")chain.push([bg.backgroundColor,bg.opacity]);parent=parent.parentElement;}
          list.push([selector,el.innerText.slice(0,12),c.color,chain,el.offsetWidth,el.offsetHeight]);
        }
        return list;
      });
      console.log("SAMPLE",JSON.stringify({theme,place,sample}));
      if(place==="workspace")await p.keyboard.press("Escape");
    }
  }
} finally {await app?.close();await h.close();}
