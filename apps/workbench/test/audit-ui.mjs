import { _electron } from "playwright-core";
import {host} from "./network-fixture.mjs";
import {workbenchWindow} from "./main-window.mjs";
import {join} from "node:path";
import {mkdirSync} from "node:fs";
import assert from "node:assert/strict";
const stage=process.argv[2]||"S1",dir=join(process.env.QAOUT||".local","results",stage);
mkdirSync(dir,{recursive:true});
const h=await host("workbench-ui-audit");
let app,p;
const errors=[];
async function launch(){
 app=await _electron.launch({args:[".","--disable-gpu","--user-data-dir="+join(h.folder,"profile")],env:{...process.env,DAILY_WORKBENCH_DATA:h.folder,DAILY_WORKBENCH_PORT:new URL(h.base).port}});
 p=await workbenchWindow(app,h.base);p.setDefaultTimeout(5000);p.on("pageerror",e=>errors.push(e.message));
 await p.setViewportSize({width:1360,height:900});
 await p.waitForSelector('#rail [data-id="chat"]');
}
const shot=async name=>p.screenshot({path:join(dir,name+".png")}),act=a=>p.locator('[data-act="'+a+'"]:visible').first(),nav=async id=>{await p.locator('#rail [data-id="'+id+'"]').first().click();await p.waitForTimeout(230)};
try{
 for(const [title,body] of [["甲方","200"],["乙方","700"]]){
  const workspace=await h.command("filedesk.workspace",{title});
  await h.command("filedesk.file",{workspace,path:"材料/签收记录.md",body});
 }
 await launch();await shot("chat");
 await act("attach").click();
 let labels=await p.locator("#dialog .checks label").allTextContents();console.log("T02",labels);
 await shot("references");
 await p.locator('#dialog label').filter({hasText:'乙方'}).locator('input').check();await p.locator('#dialog footer .primary').click();
 await shot("selected");
 if(stage.startsWith("S2")){
  await p.locator("#draft").fill("核对乙方记录");await p.waitForTimeout(300);
  await app.close();await launch();await shot("reopened");
  console.log("draft",await p.locator("#draft").inputValue(),await p.locator("#main").innerText().then(s=>s.includes("乙方")));
  if(stage==="S2") {assert.equal(await p.locator("#draft").inputValue(),"核对乙方记录");assert.match(await p.locator("#main").innerText(),/乙方/)}
  console.log(await p.locator("#rail [data-id]").evaluateAll(ns=>ns.map(n=>n.dataset.id)));
  if(await p.locator("#rail [data-id=plugins]").count()){await nav("plugins");await p.locator("#mkPluginSearch").fill("Slack");await p.waitForTimeout(350);await shot("slack");if(stage==="S2")assert.match(await p.locator("#main").innerText(),/不能发送/)}
 }
 for(const mode of ["light","dark"]){
  await nav("automation");
  await p.evaluate(m=>document.documentElement.dataset.theme=m,mode);
  const colors=async selector=>p.locator(selector).first().evaluate(el=>{let c=getComputedStyle(el);let a=el;while(a&&getComputedStyle(a).backgroundColor==="rgba(0, 0, 0, 0)")a=a.parentElement;return [c.color,a?getComputedStyle(a).backgroundColor:"transparent"]});
  console.log("T04",mode,await colors(".dp-primary"));await shot("plan-"+mode);
  await nav("members");await p.evaluate(m=>document.documentElement.dataset.theme=m,mode);
  await shot("members-"+mode);
 }
 await nav("workspace");
 const add=act("files.work-new");await add.focus();await p.keyboard.press("Enter");
 const title=p.locator('#modalForm [name=title]');await title.fill("乙方");await title.press("Enter");await p.waitForTimeout(450);
 console.log("T05",await p.locator("#modalForm [role=alert]").allTextContents());await shot("form");
 if(stage!=="before")assert.match(await p.locator("#modalForm").innerText(),/重复/);
 await p.keyboard.press("Escape");await p.waitForTimeout(150);console.log("focus",await p.evaluate(()=>document.activeElement.dataset.act));
 if(stage!=="before")assert.ok(labels.some(t=>/乙方.*材料.*v1/.test(t)));
 assert.deepEqual(errors,[]);console.log(stage,"OK");
}finally{await app?.close();await h.close()}
