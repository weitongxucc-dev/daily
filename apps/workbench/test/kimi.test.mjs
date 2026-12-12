import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {kimiCommand,kimiTurn} from "../kimi.mjs";
import {execute,availability} from "../engines.mjs";
import {initial,runCommand,sessionModel} from "../model.mjs";

// The child expects a real JSONL pipe and makes reverse RPCs before delivering.
const server = `
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
let turn, manual=false, model=false;
const send = frame => console.log(JSON.stringify({jsonrpc:"2.0",...frame}));
const emit = (sessionId,sessionUpdate,text) => send({method:"session/update",params:{sessionId,update:{sessionUpdate,content:{type:"text",text}}}});
createInterface({input:process.stdin}).on("line",line=>{
  const {method,id,params,result,error}=JSON.parse(line);
  switch(method){
    case "initialize":
      assert.equal(params.clientCapabilities.terminal,true);assert.equal(params.clientCapabilities.fs.writeTextFile,true);
      send({id,result:{protocolVersion:1}});break;
    case "session/new":
      assert.deepEqual(params.mcpServers,[]);
      if(process.argv.includes("--fixture-login-expired"))return send({id,error:{code:-32000,message:"authentication"}});
      send({id,result:{sessionId:"s",modes:{currentModeId:"auto",availableModes:[{id:"auto"},{id:"default"}]}}});break;
    case "session/set_mode":
      assert.equal(params.modeId,"default");manual=true;send({id,result:{}});break;
    case "session/set_model":
      assert.equal(params.modelId,"fixture");model=true;send({id,result:{}});break;
    case "session/prompt":
      assert(manual && model);assert(params.prompt[0].text.includes("检查文本"));turn=id;
      send({id:99,method:"session/request_permission",params:{sessionId:"s",options:[{optionId:"always",kind:"allow_always"}]}});break;
    case undefined:
      if(id===99){
        assert.equal(result.outcome.outcome,"cancelled");
        send({id:100,method:"terminal/create",params:{sessionId:"s"}});
      }else{
        assert.equal(error.code,-32601);
        emit("wrong","agent_message_chunk","其他会话");
        emit("s","agent_thought_chunk","推理");
        emit("s","agent_message_chunk","已");emit("s","agent_message_chunk","检查");
        send({id:turn,result:{stopReason:"end_turn"}});
      }
  }
});`;
test("Kimi 真实子进程管道，配置助手、选模型、拒绝工具请求并收齐本会话的交付",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"miradesk-kimi-")), entry=join(dir,"acp.mjs");
  const previous=process.env.MIRADESK_KIMI_BIN;
  try{
    writeFileSync(entry,server);process.env.MIRADESK_KIMI_BIN=entry;
    assert(availability().kimi);
    const db=initial(),space=db.spaces[0],params={space:space.id};
    const assistant=runCommand(db,"assistant.save",{...params,name:"校对",role:"核对文字",engine:"kimi",model:"fixture"});
    const id=runCommand(db,"task.create",{...params,channel:space.channels[0].id,text:"检查文本",assistant});
    const task=space.tasks.find(t=>t.id===id),log=[];
    assert.equal(task.engine,"kimi");
    const chunks=[];
    assert.equal(await execute(task,null,dir,AbortSignal.timeout(12000),line=>log.push(line),
      undefined,undefined,null,text=>chunks.push(text)),"已检查");
    assert.deepEqual(chunks,["已","检查"]);
    assert(log.includes("Kimi 工具权限请求已拒绝"));
    assert.throws(()=>sessionModel("kimi","","high"),/推理/);
    const expired = kimiCommand();
    expired.args.push("--fixture-login-expired");
    const denied=await kimiTurn(expired,{cwd:dir,prompt:"检查文本",signal:AbortSignal.timeout(10000)}).catch(err=>err);
    assert.match(denied.message,/需要登录/);
    const controller=new AbortController();
    await assert.rejects(kimiTurn(kimiCommand(),{cwd:dir,prompt:"检查文本",signal:controller.signal,report:()=>controller.abort()}),/已中止/);
  }finally{
    if(previous===undefined)delete process.env.MIRADESK_KIMI_BIN;else process.env.MIRADESK_KIMI_BIN=previous;
    rmSync(dir,{recursive:true,force:true});
  }
});
