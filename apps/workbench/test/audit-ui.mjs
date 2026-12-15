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
 if(stage.startsWith("S4")){
  await p.emulateMedia({reducedMotion:"reduce"});
  assert.equal(await p.locator('#rail [data-id="loops"],#rail [data-id="graph"]').count(),0);
  await act("desk.more").click();
  await p.getByRole("button",{name:"显示现场工具",exact:true}).click();
  for(const id of ["automation","workspace","loops","graph","chat"]) {await nav(id);await shot("empty-"+id)}
  let fail=true;
  await p.route("**/api/state",async route=>{
    if(!fail)return route.continue();
    await new Promise(r=>setTimeout(r,1350));
    await route.fulfill({status:503,body:"service unavailable"});
  });
  await p.reload({waitUntil:"domcontentloaded"});await p.waitForTimeout(800);
  if(stage==="S4")assert.match(await p.locator("#main").innerText(),/连接较慢/);console.log("T16 slow",await p.locator("#main").innerText());await shot("slow");
  await act("retry-load").waitFor();await shot("failed");
  fail=false;
  await act("retry-load").click();await p.locator("#draft").waitFor();await shot("recovered");
  console.log("T16 recovered");
 }
 if(stage.startsWith("S3") || stage==="S4"){
  const channel=(await h.snapshot()).channels[0].id;
  const post=text=>h.command("message.send",{channel,text,docs:[]});
  await post("春天里的一次观察");await p.getByText("春天里的一次观察",{exact:true}).last().waitFor();
  const draft=p.locator("#draft");await draft.fill("草稿不会消失");
  await draft.evaluate(el=>{window.beforeNode=el;el.setSelectionRange(1,3);el.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:"中"}))});
  await post("推送一");await p.waitForTimeout(650);
  const sameNode=await draft.evaluate(el=>{const same=el===window.beforeNode;el.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true}));return same});
  await p.waitForTimeout(400);
  const msg=p.locator("#main article.message").filter({hasText:"春天里的一次观察"}).last();
  await msg.evaluate(el=>{const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let t;while(t=walker.nextNode())if(t.textContent.includes("春天里")){let s=getSelection(),r=document.createRange();r.selectNodeContents(t);s.removeAllRanges();s.addRange(r);break}});
  await post("推送二");await post("推送三");await p.getByText("推送三",{exact:true}).last().waitFor();
  const selected=await p.evaluate(()=>getSelection().toString());console.log("T15",sameNode,selected,await draft.inputValue());
  if(stage==="S3-push"||stage==="S3"||stage==="S4"){assert.ok(sameNode);assert.match(selected,/春天里/);assert.equal(await draft.inputValue(),"草稿不会消失")}
  for(const width of [1442,1360,761,760,759,390]){
   await p.setViewportSize({width,height:width===1442?824:width===1360?900:width===390?844:800});
   for (const size of ["87.5%","100%","125%"]) {
    await p.evaluate(s=>document.documentElement.style.fontSize=s,size);await p.waitForTimeout(80);
    const metrics=await p.evaluate(()=>{const $=s=>document.querySelector(s),fields=["#main","#composer","#draft","#composer .send"];return [innerWidth,document.documentElement.scrollWidth,...fields.map(s=>{const b=$(s)?.getBoundingClientRect();return b?[Math.round(b.left),Math.round(b.right),Math.round(b.bottom),getComputedStyle($(s)).fontSize]:null}),!!document.querySelector("#toolrail [data-id=browser]")?.offsetWidth,!!$("#rail [data-act='quick-tools']")?.offsetWidth]});
    if(stage==="S3"||stage==="S4"){
      assert.ok(metrics[1]<=metrics[0]+1 && metrics[5][1]<=metrics[0]+1 && metrics[5][2]<=p.viewportSize().height+1);
      assert.ok(metrics[6]||metrics[7]);
    }
    console.log("T14",width,size,JSON.stringify(metrics));
    if(size==="125%"||size==="100%")await shot("chat-"+width+"-"+parseFloat(size));
   }
  }
  if(stage==="S3"||stage==="S4"){
    const trigger=act("quick-tools");await trigger.focus();await p.keyboard.press("Enter");
    const dlg=p.locator("#dialog");
    for(const label of ["浏览器","全景","应用与发布","用量","外观"])
      await dlg.getByRole("button",{name:label,exact:true}).waitFor();
    await shot("quick-tools");
    await dlg.getByRole("button",{name:"全景",exact:true}).click();
    await p.locator("body.inspectopen #inspect").waitFor();
    await shot("narrow-overview");
    await p.locator('#inspect [data-act="desk.drawer"]').first().click();
    await p.setViewportSize({width:1360,height:900});
    await p.keyboard.press("Control+k");
    await p.locator("#query").fill("资料库");await p.locator("#results [data-first-result]").waitFor();
    await p.keyboard.press("Enter");await p.locator('#shell[data-place=docs]').waitFor();
    await shot("library");
    await nav("chat");
    for (const w of [714,715,716]) {
      const foot=p.locator("#composer .composefoot");await foot.evaluate((el,w)=>el.style.width=w+"px",w);
      await p.waitForTimeout(80);
      const hint=foot.locator("small").last();
      console.log("T14 compose",w,await hint.isVisible(),await hint.innerText());
      assert.ok(await hint.isVisible());
    }
    await p.locator("#composer .composefoot").evaluate(el=>el.style.removeProperty("width"));
    await nav("chat");await act("settings").click();await shot("settings");await p.keyboard.press("Escape");
  }
  assert.deepEqual(errors,[]);console.log(stage,"push and resize OK");
 }
 await p.evaluate(()=>document.documentElement.style.fontSize="100%");await p.setViewportSize({width:1360,height:900});
 await act("attach").click();
 let labels=await p.locator("#dialog .checks label").allTextContents();console.log("T02",labels);
 await shot("references");
 await p.locator('#dialog label').filter({hasText:'乙方'}).locator('input').check();await p.locator('#dialog footer .primary').click();
 await shot("selected");
 if(stage==="S4-check"){
  const input=p.locator("#draft");
  await input.fill("请核对签收记录");
  const current=await h.snapshot(),doc=current.docs.find(d=>d.body==="700");
  assert.ok(doc);
  await h.command("doc.edit",{id:doc.id,expectedRevision:1,title:doc.title,body:"701"});
  await p.locator("#composer .contextchip").filter({hasText:"已失效"}).waitFor();
  await p.reload();await p.locator("#composer .contextchip").filter({hasText:"已失效"}).waitFor();
  await input.press("Enter");
  await p.locator("#toast").filter({hasText:/引用已更新|失去访问权/}).waitFor();
  assert.equal((await h.snapshot()).channels[0].messages.length,current.channels[0].messages.length);
  await shot("stale");await act("attach").click();
  const choice=p.locator("#dialog label").filter({hasText:"乙方"}).locator("input");
  assert.equal(await choice.isChecked(),false);await choice.check();await p.locator('#dialog footer .primary').click();
  await p.locator("#composer .contextchip").filter({hasText:/乙方.*v2/}).waitFor();
  // Model a scoped snapshot in which access has been withdrawn. The host remains unmodified.
  await p.route("**/api/state",async route=>{
    const response=await route.fetch(),json=await response.json();
    json.spaces[0].docs=json.spaces[0].docs.filter(d=>d.id!==doc.id);
    await route.fulfill({response,json});
  });
  await p.reload();await p.locator("#composer .contextchip").filter({hasText:"已失效"}).waitFor();
  assert.doesNotMatch(await p.locator("#composer").innerText(),/乙方|签收记录.md/);
  await act("attach").click();assert.equal(await choice.count(),0);await p.keyboard.press("Escape");
  await p.unroute("**/api/state");await p.reload();await p.locator("#composer .contextchip").filter({hasText:/乙方.*v2/}).waitFor();
  await input.press("Enter");
  await p.waitForTimeout(700);
  const latest=(await h.snapshot()).channels[0].messages.at(-1);
  assert.deepEqual(latest.docs,[doc.id]);await shot("sent-v2");
  console.log("T02/T06 real edit, simulated scope loss, v2 explicit grant and one selected id OK");
  let uploads=0;
  await p.route("**/api/upload?*",async route=>{uploads++;await route.fulfill({status:400,json:{error:"测试接收处拒绝"+uploads}})});
  for(const delta of [-1,0,1]){
   await p.evaluate(delta=>{let dt=new DataTransfer();dt.items.add(new File([new Uint8Array(24*1024*1024+delta)],"合成测试.dat"));document.querySelector("#composer").dispatchEvent(new DragEvent("drop",{bubbles:true,dataTransfer:dt}))},delta);
   await p.locator("#toast").filter({hasText:delta>0?/24 MiB/:"测试接收处拒绝"+(delta+2)}).waitFor();
   await p.waitForTimeout(220);
  }
  assert.equal(uploads,2);console.log("T12 boundary client upload requests",uploads);await p.unroute("**/api/upload?*");
  await nav("workspace");
  await act("repository").click();let attempts=0;
  await p.route("**/api/command",async route=>{
   if (route.request().postDataJSON().op!=="workspace.attach")return route.continue();
   attempts++;await new Promise(r=>setTimeout(r,580));
   return route.fulfill({status:502,body:"<html>SECRET_SYNTHETIC</html>"});
  });
  await p.locator("#modalForm [name=path]").fill("Q:/audit-only");
  await p.evaluate(()=>{const f=document.querySelector("#modalForm");f.requestSubmit();f.requestSubmit()});
  await p.locator("#modalForm [role=alert]").filter({hasText:/无法确认/}).waitFor();
  assert.equal(attempts,1);assert.doesNotMatch(await p.locator("#modalForm").innerText(),/SECRET_SYNTHETIC/);
  await shot("binding");await p.keyboard.press("Escape");
  await act("files.work-new").click();const field=p.locator("#modalForm [name=title]");
  await field.fill("乙方");await field.press("Enter");await p.locator("#modalForm [role=alert]").filter({hasText:/重复/}).waitFor();
  await field.fill("验证组");await field.press("Enter");await p.locator("#dialog").waitFor({state:"hidden"});
  assert.equal((await h.snapshot()).fileWorkspaces.filter(w=>w.name==="验证组").length,1);
  console.log("T05 double submit isolated, non-JSON error, once after correction OK");
 }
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
