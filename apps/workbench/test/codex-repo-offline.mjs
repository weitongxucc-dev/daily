// Opt-in integration: a real local Codex executable, a synthetic loopback
// provider, and an isolated profile without account credentials.
import assert from "node:assert/strict";
import {spawn,execFileSync} from "node:child_process";
import {once} from "node:events";
import {createServer} from "node:http";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";

if(process.argv[2]==="client"){
  const data=mkdtempSync(join(tmpdir(),"miradesk-offline-host-"));
  const host=spawn(process.execPath,["test/host-fixture.mjs", "--regression-license"],{cwd:new URL("../",import.meta.url),env:{...process.env,MIRADESK_DATA:data,MIRADESK_PORT:"0"},
    windowsHide:true,stdio:["ignore","pipe","pipe"]});
  try{
    const base=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("宿主启动超时")),10000);
      host.stdout.on("data",bytes=>{const url=String(bytes).match(/http:\/\/127\.0\.0\.1:\d+/);if(url){clearTimeout(timer);resolve(url[0]);}});
      host.once("close",()=>{clearTimeout(timer);reject(Error("宿主已退出"));});
    });
    const get=async()=>(await(await fetch(base+"/api/state")).json()).spaces[0],space=await get();
    const cmd=async(op,p)=>{
      const r=await fetch(base+"/api/command",{method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({requestId:randomUUID(),op,params:{space:space.id,...p}})});
      const out=await r.json();assert.equal(r.status,200,out.error);return out.id;
    };
    await cmd("workspace.attach",{path:process.argv[3]});
    await cmd("usage.rate",{engine:"codex",model:"fixture",currency:"USD",input:1,output:2});
    const id=await cmd("task.create",{channel:space.channels[0].id,assistant:space.assistants.find(a=>a.engine==="codex").id,text:"Read the bound sample using its repository tools."});
    let task;
    for(let i=0;i<350;i++){
      task=(await get()).tasks.find(t=>t.id===id);if(["review","failed"].includes(task.status))break;
      await delay(100);
    }
    assert.equal(task.status,"review",task.events.at(-1).body);assert.equal(task.versions.length,1);
    const db=JSON.parse(readFileSync(join(data,"workspace.json"),"utf8"));
    assert.equal(db.spaces[0].docs.find(d=>d.id===task.versions[0]).body,"MIRA_REPO_CONFIRMED");
    assert.equal(task.usage.length,1);assert.equal(task.usage[0].status,"completed");assert.equal(task.usage[0].rate.currency,"USD");
    assert.deepEqual(task.usage[0].counts,{input:15,output:6});
  }finally{
    if(host.exitCode===null&&!host.signalCode){const close=once(host,"close");host.kill();await close;}
    rmSync(data,{recursive:true,force:true,maxRetries:4,retryDelay:150});
  }
}else{
  const dir=mkdtempSync(join(tmpdir(),"miradesk-native-repo-")),repo=join(dir,"repo"),profile=join(dir,"profile");
  mkdirSync(repo);mkdirSync(profile);
  const git=(...args)=>execFileSync("git",["-C",repo,"-c","user.name=fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false",...args],{encoding:"utf8",windowsHide:true});
  git("init","--quiet");writeFileSync(join(repo,"fixture.txt"),"content-only-marker-3187");git("add",".");git("commit","--quiet","-m","fixture");
  const blob=git("rev-parse","HEAD:fixture.txt").trim();
  let count=0,checks=[];
  const server=createServer(async(req,res)=>{
    if(req.method!=="POST"||!req.url.endsWith("/responses")){res.writeHead(404);res.end();return;}
    let raw="";for await(const chunk of req)raw+=chunk;
    let body;try{body=JSON.parse(raw);}catch{res.writeHead(400);res.end();return;}
    const seq=++count,id="resp_"+seq;
    const inputs=JSON.stringify(body.input);
    if(seq===1)checks.push(JSON.stringify(body.tools).includes("miradesk_repo_list"));
    if(seq===2)checks.push(inputs.includes("fixture.txt")&&inputs.includes(blob));
    if(seq===3)checks.push(inputs.includes("content-only-marker-3187"));
    res.writeHead(200,{"content-type":"text/event-stream","cache-control":"no-cache"});
    const emit=(type,data)=>res.write("event: "+type+"\ndata: "+JSON.stringify({type,...data})+"\n\n");
    emit("response.created",{response:{id,status:"in_progress",output:[]}});
    const item=seq<3?{type:"function_call",id:"fc_"+seq,call_id:"call_"+seq,name:seq===1?"miradesk_repo_list":"miradesk_repo_read",arguments:JSON.stringify(seq===1?{query:"fixture"}:{oid:blob})}:
      {type:"message",id:"msg_final",role:"assistant",phase:"final_answer",content:[{type:"output_text",text:"MIRA_REPO_CONFIRMED"}]};
    emit("response.output_item.added",{output_index:0,item});
    emit("response.output_item.done",{output_index:0,item});
    emit("response.completed",{response:{id,status:"completed",output:[item],usage:{input_tokens:5,output_tokens:2,total_tokens:7}}});
    res.end();
  });
  try{
    server.listen(0,"127.0.0.1");await once(server,"listening");
    writeFileSync(join(profile,"config.toml"),'model = "fixture"\nmodel_provider = "fixture"\n[model_providers.fixture]\nname = "Offline fixture"\nbase_url = "http://127.0.0.1:'+server.address().port+'/v1"\nwire_api = "responses"\nrequires_openai_auth = false\nsupports_websockets = false\n');
    const env={...process.env,CODEX_HOME:profile};
    delete env.OPENAI_API_KEY;delete env.CODEX_API_KEY;delete env.OPENAI_BASE_URL;
    const child=spawn(process.execPath,[fileURLToPath(import.meta.url),"client",repo],{env,windowsHide:true,stdio:["ignore","pipe","pipe"]});
    let stderr="";child.stderr.on("data",b=>stderr+=b);child.stdout.resume();
    const [code]=await once(child,"exit");assert.equal(code,0,stderr.slice(-1600)+" requests="+count);
    assert.equal(count,3);assert.deepEqual(checks,[true,true,true]);
    console.log("Codex 原生 app-server 已向本机合成服务注册并实际调用 Git 清单和读取工具，文件内容来自绑定提交。");
  }finally{server.closeAllConnections();server.close();rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:125});}
}
