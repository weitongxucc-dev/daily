import assert from "node:assert/strict";
import {join,dirname} from "node:path";
import {mkdirSync,writeFileSync,readFileSync} from "node:fs";
import {chromium,_electron} from "playwright-core";
import {makeTask,runCommand} from "../model.mjs";
import {proposeGraph} from "../enterprise-graph.mjs";
import {host} from "./network-fixture.mjs";
import {workbenchWindow} from "./main-window.mjs";

const exe=process.env.MIRADESK_TEST_EXE;
const dir=join(process.env.QAOUT||".local","phase1",process.argv[2]||"access");
mkdirSync(dir,{recursive:true});
const h=await host("keyboard","127.0.0.1",exe && join(dirname(exe),"resources/app/host.mjs"));
const samples=[];
let app,p,browser;
async function sample(el,theme,name,focus=false) {
  await el.waitFor();
  if (focus) {
    await el.focus();
    await p.keyboard.press("Shift+Tab"); await p.keyboard.press("Tab");
    assert.ok(await el.evaluate(e=>e.matches(":focus-visible")),name+" focus");
  }
  const m=await el.evaluate((e,focus)=>{
    const rgb=s=>s.match(/[\d.]+/g).map(Number);
    const over=(fg,bg)=>bg.map((v,i)=>v+((fg[i]-v)*(fg[3]??1)));
    function luminance(values) {
      return values.reduce((sum,v,i)=>{
        v/=255;
        return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
      },0);
    }
    const contrast=fg=>{
      const a=luminance(over(rgb(fg),bg))+.05,b=luminance(bg)+.05;
      return Number(Math.max(a/b,b/a).toFixed(3));
    };
    const chain=[];
    for(let t=e;t;t=t.parentElement)chain.unshift(getComputedStyle(t));
    const bg=chain.reduce((bg,s)=>over(rgb(s.backgroundColor),bg),[255,255,255]);
    const c=getComputedStyle(e),r=e.getBoundingClientRect();
    return {text:e.textContent.trim().slice(0,12),width:r.width,height:r.height,
      fg:c.color,bg,ratio:contrast(c.color),ringWidth:c.outlineWidth,ring:focus?c.outlineColor:undefined,
      focus:focus?(parseFloat(c.outlineWidth)>0?contrast(c.outlineColor):0):undefined,
      opacity:chain.reduce((n,s)=>n*Number(s.opacity),1)};
  },focus);
  console.log(theme,name,m.ratio,m.focus,m.ringWidth,m.ring);
  samples.push({theme,name,...m});
}
try {
  await h.stop();
  const file=join(h.folder,"workspace.json"),state=JSON.parse(readFileSync(file,"utf8"));
  const space=state.spaces[0];
  const task=makeTask(space,space.channels[0],space.assistants.find(a=>a.engine==="local"),"课堂记录核对");
  task.status="review";
  const sourceDocId=runCommand(state,"doc.save",{space:space.id,title:"课堂观察",body:"甲组、乙组分别记录。"});
  proposeGraph(space,[{kind:"term",title:"枫叶归档口径",detail:{definition:"按甲组或乙组逐日记录"},
    evidenceRefs:[{sourceDocId,location:"首行"}]}],{sourceRunId:task.id});
  writeFileSync(file,JSON.stringify(state));
  await h.start();
  await h.command("filedesk.workspace",{title:"乙方"});
  app=await _electron.launch({executablePath:exe,args:[...(exe?[]:["."]),"--disable-gpu","--user-data-dir="+join(h.folder,"profile")],
    env:{...process.env,DAILY_WORKBENCH_DATA:h.folder,DAILY_WORKBENCH_PORT:new URL(h.base).port}});
  p=await workbenchWindow(app,h.base);
  p.setDefaultTimeout(8000);
  await p.setViewportSize({width:1360,height:900});
  await p.locator("#draft").waitFor();
  const nav=async id=>p.locator('#rail [data-id="'+id+'"]').first().press("Enter");
  const shot=name=>p.screenshot({path:join(dir,name+".png")});
  const ax=await p.context().newCDPSession(p);
  for (const theme of ["light","dark"]) {
    await p.evaluate(()=>history.replaceState(null,"","#chat"));await p.reload(); await p.locator("#draft").waitFor();
    await p.evaluate(t=>{document.documentElement.dataset.theme=t;document.documentElement.style.fontSize="125%"},theme);
    await nav("automation");
    await p.waitForTimeout(280);
    await sample(p.locator("#rail .railitem.on").first(),theme,"selected",true);
    await sample(p.locator("#main .dp-primary").first(),theme,"primary",true);
    await shot(theme+"-primary");
    await nav("members");
    await sample(p.locator("#main .mk-link:visible").first(),theme,"market",true);
    await nav("docs");
    await sample(p.locator('#rail [data-id="docs"] svg').first(),theme,"document-icon");
    await nav("chat");
    if(!await p.locator("#draft").count())await p.locator("#side button").filter({hasText:"工作频道"}).first().click();
    await p.locator("#draft").fill("合成输入");
    await sample(p.locator("#composer .send"),theme,"send",true);
    await p.locator("#draft").fill("");
    await p.locator("#main").getByRole("button",{name:"收件箱",exact:true}).press("Enter");
    await p.locator('#main [data-act="mail.inboxFilter"][data-id="pending"]').press("Enter");
    await sample(p.locator("#main .pending-action small").filter({hasText:/审批/}).first(),theme,"approval");
    await shot(theme+"-approval");
    await nav("workspace");
    const trigger=p.locator('[data-act="files.work-new"]:visible').first();
    await trigger.press("Enter");
    const title=p.locator("#modalForm [name=title]");
    await title.fill("乙方");await title.press("Enter");
    const error=p.locator('#modalForm [role=alert]').filter({hasText:/重复/});
    await sample(error,theme,"error");
    assert.ok(await error.evaluate(e=>e===document.activeElement));
    const tree=await ax.send("Accessibility.getFullAXTree");
    assert.ok(tree.nodes.some(n=>n.role.value==="alert" && !n.ignored));
    await sample(p.locator("#modalForm footer .primary"),theme,"confirm",true);
    await shot(theme+"-error");
    await p.keyboard.press("Escape");
    await p.waitForFunction(()=>document.activeElement.dataset.act==="files.work-new");
  }
  // Hold the response until the polite status is visible to assistive technology.
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  await p.route("**/api/command",async r=>{
    if(r.request().postDataJSON().op!=="filedesk.workspace")return r.continue();
    await gate;
    return r.fulfill({status:503,body:"<html>synthetic failure</html>"});
  });
  await p.locator('[data-act="files.work-new"]:visible').first().press("Enter");
  await p.locator("#modalForm [name=title]").fill("隔离等待");
  await p.locator("#modalForm [name=title]").press("Enter");
  try {
    await p.locator('#modalForm [role=status]').filter({hasText:"正在处理"}).waitFor();
    const tree=await ax.send("Accessibility.getFullAXTree");
    assert.ok(tree.nodes.some(n=>n.role.value==="status" && !n.ignored && n.properties.some(prop=>prop.name==="live" && prop.value.value==="polite")));
    await shot("slow");
  } finally {release()}
  await p.locator('#modalForm [role=alert]').filter({hasText:/无法确认/}).waitFor();
  await p.keyboard.press("Escape");
  writeFileSync(join(dir,"samples.json"),JSON.stringify(samples,null,2));
  await app.close();app=null;p=null;
  for (const scale of [1,2]) {
    const profile=join(h.folder,"test-chrome-"+scale);
    mkdirSync(join(profile,"Default"),{recursive:true});
    const zoom=Math.log(scale)/Math.log(1.2);
    writeFileSync(join(profile,"Default","Preferences"),JSON.stringify({partition:{
      default_zoom_level:{x:zoom},per_host_zoom_levels:{x:{"127.0.0.1":zoom}}}}));
    browser=await chromium.launchPersistentContext(profile,{channel:"chrome",viewport:null,args:["--window-size=1540,1000"]});
    p=browser.pages()[0];p.setDefaultTimeout(8000);
    await p.goto(h.base);
    await p.locator("#draft").waitFor();
    console.log("Chrome",browser.browser()?.version(),await p.evaluate(()=>[outerWidth,innerWidth,devicePixelRatio]));
    assert.equal(await p.evaluate(()=>devicePixelRatio),scale);
    if(scale===1)await p.setViewportSize({width:761,height:800});
    await p.waitForTimeout(300);
    const metrics=await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,
      document.querySelector("#draft").getBoundingClientRect().width,document.querySelector("#composer .send").getBoundingClientRect().right]);
    console.log("viewport",metrics);
    assert.ok(metrics[1]<=metrics[0] && metrics[2]>80 && metrics[3]<=metrics[0]);
    if(scale===1)assert.equal(metrics[0],761);
    await shot("chrome-"+scale);
    await browser.close();browser=null;p=null;
  }
  for(const s of samples){
    assert.equal(s.opacity,1,s.name);
    assert.ok(s.ratio>=(["document-icon","send"].includes(s.name)?3:4.5),s.name);
    if(s.focus!==undefined)assert.ok(s.focus>=3 && s.width>=24 && s.height>=24,s.name+" focus/size");
  }
} catch(error) {
  await p?.screenshot({path:join(dir,"failure.png")}).catch(()=>{});
  throw error;
} finally {await browser?.close();await app?.close();await h.close();}
