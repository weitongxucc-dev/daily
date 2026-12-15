import assert from "node:assert/strict";
import { join,dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { _electron } from "playwright-core";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const exe=process.env.MIRADESK_TEST_EXE;
const h=await host("audit-nav","127.0.0.1",exe && join(dirname(exe),"resources/app/host.mjs"));

const dir=join(process.env.QAOUT||".local","results",process.argv[2]||"audit-nav");
mkdirSync(dir,{recursive:true});
let app,p;
try {
  app=await _electron.launch({executablePath:exe,args:[...(exe?[]:["."]),"--disable-gpu","--user-data-dir="+join(h.folder,"profile")],
    env:{...process.env,DAILY_WORKBENCH_DATA:h.folder,DAILY_WORKBENCH_PORT:new URL(h.base).port}});
  p=await workbenchWindow(app,h.base);
  p.setDefaultTimeout(9000);
  await p.setViewportSize({width:1360,height:900});
  const shot=name=>p.screenshot({path:join(dir,name+".png")});
  const key=k=>p.keyboard.press(k);
  const active=()=>p.evaluate(()=>{const e=document.activeElement;return [e.id,e.name,e.dataset.act,e.closest("details")?.open]});
  const dialog=p.locator("#dialog");
  const spaces=p.locator('#rail [data-act="spaces"]');
  await spaces.press("Enter");
  await p.locator(".space-menu input").waitFor();
  await key("Shift+Tab");await key("Shift+Tab");await key("Shift+Tab");
  assert.match(await p.evaluate(()=>document.activeElement.innerText),/空间设置/);
  await shot("spaces");await key("Escape");
  assert.equal((await active())[2],"spaces");
  await spaces.press("Enter");
  for(let i=0;i<12;i++){
    if(await p.evaluate(()=>document.activeElement.innerText.includes("新建空间"))) break;
    await key("Tab");
  }
  assert.match(await p.evaluate(()=>document.activeElement.innerText),/新建空间/);
  await key("Escape");
  console.log("space switch Tab, Shift+Tab, Esc OK");
  await p.locator('#rail [data-act="settings"]:visible').first().press("Enter");
  await p.locator("#settingsQuery").fill("写作助手 默认模型");
  await p.locator("[data-setting-result]").first().waitFor();
  await key("Enter");
  await p.waitForTimeout(550);
  console.log("model focus",await active());
  await shot("model-focus");
  assert.ok(await p.evaluate(()=>document.activeElement.matches('[name="model"], #assistantDefaultModel .model-picker-model')));
  await p.locator('[data-act="ops.search-back"]').first().press("Enter");
  assert.equal(await p.locator("#settingsQuery").inputValue(),"写作助手 默认模型");
  await key("Escape");
  for (const place of ["loops","graph","chat"]) {
    await p.goto(h.base+"/#"+place);await p.reload();
    await p.locator('#shell[data-place="'+place+'"]').waitFor();
    console.log("historical link",place);
  }
  for(const width of [759,760,761,390]){
    await p.setViewportSize({width,height:width===390?844:800});
    await p.evaluate(()=>document.documentElement.style.fontSize="125%");
    for (const [label,selector] of [["全景","body.inspectopen #inspect"],["浏览器","body.inspectopen #inspect"],["应用与发布","#dialog[open] [data-id=globe]"],["用量","#dialog[open] [data-usage-summary]"],["外观",'#dialog[open] [data-act="desk.color"]']]){
      const quick=p.locator('#rail [data-act="quick-tools"]');
      if(await quick.isVisible()) {
        await quick.press("Enter");
        await dialog.getByRole("button",{name:label,exact:true}).press("Enter");
      } else await p.locator("#toolrail").getByRole("button",{name:label,exact:true}).press("Enter");
      await p.locator(selector).first().waitFor();
      const data=await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]);
      assert.ok(data[1]<=data[0]+1);
      console.log(width,label,data);
      if(width===390) await shot("nav-"+label);
      if(selector.startsWith("body"))await p.locator('#inspect [data-act="desk.drawer"]').first().press("Enter");
      else await key("Escape");
    }
  }
  await p.setViewportSize({width:1360,height:900});
  const window=await app.browserWindow(p);
  await window.evaluate(win=>win.webContents.setZoomFactor(2));
  await p.waitForTimeout(450);
  assert.equal(await window.evaluate(win=>win.webContents.getZoomFactor()),2);
  const zoom=await p.evaluate(()=>{
    const b=document.querySelector("#composer .send").getBoundingClientRect();
    return [innerWidth,innerHeight,document.documentElement.scrollWidth,b.right,b.bottom];
  });
  await shot("zoom-200");
  console.log("Electron zoom 200%",zoom);
  assert.ok(zoom[2]<=zoom[0]+1 && zoom[3]<=zoom[0]+1 && zoom[4]<=zoom[1]+1);
} catch(err) {
  console.log(await p?.evaluate(()=>[document.activeElement.outerHTML.slice(0,100),document.querySelector("#dialog")?.innerText.slice(0,130)]));
  await p?.screenshot({path:join(dir,"failed-nav.png")});
  throw err;
} finally {await app?.close();await h.close();}
