// Opt-in integration check. Uses a signed-in local Codex and one synthetic turn.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync,readFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const profile=mkdtempSync(join(tmpdir(),"miradesk-live-steer-"));
const child=spawn(process.execPath,["test/host-fixture.mjs", "--regression-license"],{cwd:new URL("../",import.meta.url),env:{...process.env,MIRADESK_DATA:profile,MIRADESK_PORT:"0"},
  windowsHide:true,stdio:["ignore","pipe","pipe"]});
const marker="MIRA_"+randomUUID().slice(0,8);
const stream=new AbortController();
let sse;
try{
  const base=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("宿主启动超时")),10000);
    child.stdout.on("data",b=>{const url=String(b).match(/http:\/\/127\.0\.0\.1:\d+/);if(url){clearTimeout(timer);resolve(url[0]);}});
    child.once("close",()=>{clearTimeout(timer);reject(new Error("宿主已退出"));});
  });
  const snapshot=async()=>(await (await fetch(base+"/api/state")).json()).spaces[0];
  const state=await snapshot(),room=state.channels[0],a=state.assistants.find(a=>a.engine==="codex");
  let frames=0;
  const events=await fetch(base+"/api/events",{signal:stream.signal});
  sse=(async()=>{try{for await(const data of events.body)frames+=(new TextDecoder().decode(data).match(/data:/g)||[]).length;}catch(e){if(!stream.signal.aborted)throw e;}})();
  const cmd=async(op,p)=>{
    const r=await fetch(base+"/api/command",{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({op,params:{space:state.id,...p},requestId:randomUUID()})});
    const answer=await r.json();assert.equal(r.status,200,answer.error);return answer.id;
  };
  const id=await cmd("task.create",{channel:room.id,assistant:a.id,text:"合成测试：请准备一行中文结果。如有后续补充请按最新要求输出；无需使用工具。"});
  let steered=false,task;
  const deadline=Date.now()+90000;
  while(Date.now()<deadline){
    task=(await snapshot()).tasks.find(t=>t.id===id);
    if(!steered&&task.status==="running"){
      await cmd("task.note",{id,text:"最新要求：仅输出 "+marker+"。"});steered=true;
    }
    if(["review","failed","waiting","paused"].includes(task.status))break;
    await delay(120);
  }
  assert.equal(steered,true);assert.equal(task.status,"review",task.events.at(-1).body);
  assert.equal(task.epoch,1);assert.equal(task.versions.length,1);assert.equal(task.followups.length,0);
  assert.equal(task.events.filter(e=>e.body==="Codex 开始本轮").length,1);
  assert.ok(task.events.some(e=>e.body.includes("同一轮接收")));assert.ok(frames>=3);
  const db=JSON.parse(readFileSync(join(profile,"workspace.json"),"utf8"));
  const document=db.spaces[0].docs.find(d=>d.id===task.versions[0]);
  assert.ok(document.body.includes(marker));assert.deepEqual(document.notes,task.notes);
  console.log("真实 Codex：HTTP 派单、SSE 更新、同轮插话、单稿交付、内容与补充要求快照均通过。");
}finally{
  stream.abort();await sse;
  if(child.exitCode===null&&!child.signalCode){const closed=once(child,"close");child.kill();await closed;}
  rmSync(profile,{recursive:true,force:true,maxRetries:4,retryDelay:150});
}
