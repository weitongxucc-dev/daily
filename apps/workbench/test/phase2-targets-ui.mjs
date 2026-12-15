import assert from "node:assert/strict";
import { join,dirname } from "node:path";
import { mkdirSync,writeFileSync } from "node:fs";
import { _electron } from "playwright-core";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const exe=process.env.MIRADESK_TEST_EXE;
const h=await host("targets","127.0.0.1",exe && join(dirname(exe),"resources/app/host.mjs"));

const dir=join(process.env.QAOUT||".local","phase2","lead",process.argv[2]||"targets");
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
  const results=[];
  async function scan(name,theme,width) {
    await p.waitForTimeout(160);
    const result=await p.evaluate(()=>{
      const scope=document.querySelector(".space-menu, dialog[open]")||document;
      const entries=[];
      for(const el of scope.querySelectorAll('button,a[href],input,textarea,select,summary,[role="button"],[role="tab"],[role="menuitem"],[role="option"]')) {
        if(el.matches(':disabled,[aria-disabled=true]')||el.closest('[inert]'))continue;
        const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        if(!r.width||!r.height||!el.contains(document.elementFromPoint(x,y)))continue;
        const label=(el.getAttribute('aria-label')||el.title||el.innerText||el.name||'').trim().slice(0,24);
        entries.push({el,x,y,w:r.width,h:r.height,label,act:el.dataset.act||el.className||el.tagName,small:Math.min(r.width,r.height)<24});
      }
      const small=entries.filter(a=>a.small).map(({el,...a})=>{
        const near=entries.filter(b=>!b.el.contains(el)&&!el.contains(b.el)&&
          (b.small?Math.hypot(a.x-b.x,a.y-b.y)<24:
            Math.hypot(Math.max(0,Math.abs(a.x-b.x)-b.w/2),Math.max(0,Math.abs(a.y-b.y)-b.h/2))<12))
          .map(b=>b.act+' '+b.label);
        return {...a,near};
      });
      return {width:innerWidth,font:getComputedStyle(document.documentElement).fontSize,scheme:document.documentElement.dataset.theme,count:entries.length,small,overflow:document.documentElement.scrollWidth-innerWidth};
    });
    assert.ok(result.count>0,name);
    assert.equal(result.scheme,theme);
    assert.equal(result.font,'20px');
    assert.ok(Math.abs(width-result.width)<=1);
    results.push({name,theme,...result});
    writeFileSync(join(dir,'targets.json'),JSON.stringify(results,null,2));
    if((theme==='light'&&width===1360)||(theme==='dark'&&width!==1360))
      await shot([name,theme,width].join('-'));
  }
  for(const [width,height] of [[1360,900],[760,800],[390,844]]){
    for(const theme of ['light','dark']){
      await p.setViewportSize({width,height});
      await p.evaluate(t=>{document.documentElement.dataset.theme=t;document.documentElement.style.fontSize="125%"},theme);
      for(const id of ['chat','members','docs','tasks','items','plugins','loops','graph','workspace','automation']){
        await p.evaluate(id=>{history.pushState(null,'','#'+id);window.dispatchEvent(new PopStateEvent('popstate'));},id);
        await p.waitForFunction(id=>document.querySelector('#rail .railitem.on')?.dataset.id===id,id,{timeout:4000});
        await scan(id,theme,width);
      }
      for(const act of ['settings','spaces']){
        const trigger=p.locator('#rail [data-act="'+act+'"]:visible').first();
        await trigger.waitFor();
        await trigger.press('Enter');
        const popup=p.locator(act==='spaces'?'.space-menu':'#dialog[open]');
        await popup.waitFor();
        await scan(act,theme,width);
        await key('Tab'); await key('Escape');
        await popup.waitFor({state:'hidden'});
        await p.waitForFunction(a=>document.activeElement.dataset.act===a,act,{timeout:2500});
      }
    }
  }
  const issues=results.flatMap(r=>r.small.filter(s=>s.near.length).map(s=>[r.name,r.width,r.theme,s.act,s.label,s.near]));
  console.log(JSON.stringify({screens:results.length,total:results.reduce((n,r)=>n+r.count,0),small:results.flatMap(r=>r.small).length,issues:issues.length,samples:issues.slice(0,4)}));
  assert.ok(results.every(r=>r.overflow<=1),'horizontal overflow');
  assert.equal(issues.length,0,'targets too close');
  assert.ok(results.every(r=>!r.small.some(entry=>entry.act==='files.help')),'workspace help target');
} catch(error) {
  await p?.screenshot({path:join(dir,"failure.png")}).catch(()=>{});
  throw error;
} finally {await app?.close();await h.close();}
