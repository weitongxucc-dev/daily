import assert from "node:assert/strict";
import {join,dirname} from "node:path";
import {mkdirSync} from "node:fs";
import {chromium} from "playwright-core";
import {host} from "./network-fixture.mjs";
const exe=process.env.MIRADESK_TEST_EXE;
const h=await host("network-errors","127.0.0.1",exe && join(dirname(exe),"resources/app/host.mjs"));
const dir=join(process.env.QAOUT||".local","phase1",process.argv[2]||"failures");
mkdirSync(dir,{recursive:true});
let browser,p;
const shot=name=>p.screenshot({path:join(dir,name+".png")});
try {
  browser=await chromium.launch({channel:"chrome"});
  p=await browser.newPage({viewport:{width:1360,height:900}});p.setDefaultTimeout(9000);
  let mode="slow",calls=0,held;
  const gate=new Promise(r=>{held=r});
  await p.route("**/api/state",async r=>{
    calls++;
    if(mode==="slow"){
      await gate;
      return r.fulfill({status:502,body:"<html>synthetic-private-error</html>"}).catch(()=>{});
    }
    if(mode==="offline")return r.abort("internetdisconnected");
    if(mode==="timeout"||mode==="leave"){
      // Hold all reads from the leaving page, including refreshes from live events.
      await new Promise(r=>setTimeout(r,16500));
      return r.fulfill({status:503,body:"late"}).catch(()=>{});
    }
    return r.continue();
  });
  await p.goto(h.base,{waitUntil:"domcontentloaded"});
  const retry=p.locator('[data-act="retry-load"]');
  try{
    await p.locator("#main [role=status]").filter({hasText:"连接较慢"}).waitFor();
    await shot("slow");
  } finally {held()}
  await retry.waitFor();
  assert.doesNotMatch(await p.locator("#main").innerText(),/synthetic-private-error/);
  await shot("non-json");
  mode="offline";await retry.press("Enter");await retry.waitFor();
  await shot("offline");
  mode="timeout";const start=Date.now();await retry.press("Enter");
  await p.locator("[data-opening]").waitFor();
  await retry.waitFor({timeout:22000});assert.ok(Date.now()-start>=14500);
  console.log("real state read timeout (ms)",Date.now()-start);
  mode="online";await retry.press("Enter");
  await p.locator("#draft").waitFor();
  await shot("recovered");
  mode="leave";const prior=calls;
  await p.reload({waitUntil:"domcontentloaded"});
  await p.locator("#main [role=status]").filter({hasText:"连接较慢"}).waitFor();
  mode="online";await p.reload({waitUntil:"domcontentloaded"});
  await p.locator('#rail [data-id="workspace"]').click();
  const work=p.locator('[data-act="files.work-new"]:visible').first();
  await work.press("Enter");
  let posts=0;
  await p.route("**/api/command",async r=>{
    if(r.request().postDataJSON().op!=="filedesk.workspace")return r.continue();
    posts++;
    if(posts===1){
      await new Promise(r=>setTimeout(r,800));
      return r.fulfill({status:502,body:"<html>synthetic-private-error</html>"});
    }
    return r.continue();
  });
  const field=p.locator("#modalForm [name=title]");
  await field.fill("隔离测试");
  await field.press("Enter");await field.press("Enter");
  await p.locator("#modalForm [role=alert]").filter({hasText:"无法确认"}).waitFor();
  assert.equal(posts,1);
  assert.doesNotMatch(await p.locator("#dialog").innerText(),/synthetic-private-error/);
  assert.equal(await field.inputValue(),"隔离测试");
  await shot("retry-required");
  assert.equal((await h.snapshot()).fileWorkspaces?.filter(w=>w.name==="隔离测试").length||0,0);
  await field.press("Enter");await p.locator("#dialog").waitFor({state:"hidden"});
  assert.equal(posts,2);
  await p.waitForTimeout(16900);
  assert.ok(calls>=prior+2);
  assert.equal((await h.snapshot()).fileWorkspaces.filter(w=>w.name==="隔离测试").length,1);
  await work.waitFor();assert.equal(await retry.count(),0);
  await shot("one-write");
  console.log("slow, offline, non-JSON, leave + late response, manual retry, single write OK");
} catch(e){await shot("failure").catch(()=>{});throw e}
finally {await browser?.close();await h.close()}
