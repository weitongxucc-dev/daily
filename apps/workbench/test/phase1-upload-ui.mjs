import assert from "node:assert/strict";
import {join,dirname} from "node:path";
import {mkdirSync} from "node:fs";
import {chromium} from "playwright-core";
import {host} from "./network-fixture.mjs";
const exe=process.env.MIRADESK_TEST_EXE;
const h=await host("file-limits","127.0.0.1",exe && join(dirname(exe),"resources/app/host.mjs"));
const dir=join(process.env.QAOUT||".local","phase1",process.argv[2]||"file-limits");
mkdirSync(dir,{recursive:true});
let browser,p;
const shot=name=>p.screenshot({path:join(dir,name+".png")});
try {
  browser=await chromium.launch({channel:"chrome"});
  p=await browser.newPage({viewport:{width:1360,height:900}});p.setDefaultTimeout(9000);
  let calls=0;
  p.on("request",r=>{if(new URL(r.url()).pathname==="/api/upload")calls++});
  await p.goto(h.base);
  await p.locator("#draft").waitFor();
  const docs=(await h.snapshot()).docs.length;
  for(const delta of [-1,0,1]){
    const start=Date.now();
    const response=delta<=0?p.waitForResponse(r=>new URL(r.url()).pathname==="/api/upload",{timeout:45000}):null;
    await p.evaluate(delta=>{
      const dt=new DataTransfer();
      dt.items.add(new File([new Uint8Array(24*1024*1024+delta)],"隔离边界"+delta+".dat"));
      document.querySelector("#composer").dispatchEvent(new DragEvent("drop",{bubbles:true,dataTransfer:dt}));
    },delta);
    if(response) {
      const res=await response;
      assert.equal(res.status(),201);
      await p.locator("#composer .contextchip").filter({hasText:"隔离边界"+delta+".dat"}).waitFor();
    } else {
      await p.locator("#toast").filter({hasText:/24 MiB/}).waitFor();
    }
    console.log(delta,"elapsed",Date.now()-start,"requests",calls);
    assert.equal(calls,delta<0?1:2);
  }
  assert.equal((await h.snapshot()).docs.length,docs+2);
  await shot("limits");
} catch(e){await shot("failure").catch(()=>{});throw e}
finally {await browser?.close();await h.close()}
