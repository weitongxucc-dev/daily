import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function verifyPairedPrivacy({s,base,https,origin,hostCmd,localPost,cookie:peerCookie}) {
  const admin=await hostCmd("member.save",{space:s.id,name:"私信管理员",role:"admin"});
  const grant=await localPost("/api/pairing",{space:s.id,member:admin.id});
  const login=await https("/pair","POST","code="+grant.code,{origin,"content-type":"application/x-www-form-urlencoded"});
  const adminCookie=login.headers["set-cookie"][0].split(";")[0];
  const state=async(cookie)=>JSON.parse((await https("/api/state","GET","",{cookie})).body).spaces[0];
  const send=async(cookie,op,params)=>https("/api/command","POST",JSON.stringify({
    op,params:{space:s.id,...params},requestId:crypto.randomUUID()
  }),{origin,cookie,"content-type":"application/json"});
  const asAdmin=async(op,p)=>{
    const res=await send(adminCookie,op,p);assert.equal(res.status,200,res.body);return JSON.parse(res.body).id;
  };
  const own=await state(adminCookie),peer=await state(peerCookie);
  const a=own.assistants.find(a=>a.engine==="local"),dm=own.channels.find(r=>r.assistantId===a.id),
    shared=own.channels.find(r=>!r.assistantId),peerDm=peer.channels.find(r=>r.assistantId===a.id);
  assert.notEqual(dm.id,peerDm.id);assert.ok(!own.channels.some(r=>r.id===peerDm.id));
  const marker="私信验收-"+crypto.randomUUID();
  const inquiryRoot=await asAdmin("message.send",{channel:shared.id,text:"请核对试点口径"});
  const inquiry=await asAdmin("message.consult",{channel:shared.id,id:inquiryRoot,recipient:"owner",text:"样本是否包含退款？"});
  const impersonation=await send(adminCookie,"message.consultAnswer",{channel:shared.id,id:inquiry,text:"代确认",actorId:"owner"});
  assert.equal(impersonation.status,403);
  const answer=await hostCmd("message.consultAnswer",{space:s.id,channel:shared.id,id:inquiry,text:"包含退款"});
  const replies=(await state(adminCookie)).channels.find(c=>c.id===shared.id).messages;
  assert.equal(replies.find(m=>m.id===inquiry).consult.answer,answer.id);
  assert.equal(replies.find(m=>m.id===answer.id).reply,inquiry);
  const text=await asAdmin("doc.save",{title:marker,body:marker,channel:dm.id});
  await asAdmin("message.post",{channel:shared.id,text:"@"+a.name+" 找回私信验收"});
  assert.deepEqual((await state(peerCookie)).channels.find(c=>c.id===shared.id).messages.at(-1).lookup,[]);
  await asAdmin("doc.edit",{id:text,title:marker,body:marker+" v2",expectedRevision:1});
  const upload=await https("/api/upload?"+new URLSearchParams({space:s.id,channel:dm.id,name:marker+".png"}),"POST",
    Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO5cAAAAASUVORK5CYII=","base64"),
    {origin,cookie:adminCookie,"content-type":"application/octet-stream"});
  assert.equal(upload.status,201,upload.body);const blob=JSON.parse(upload.body).id;
  await asAdmin("mailbox.sticker",{doc:blob,value:true});
  await asAdmin("message.emote",{channel:dm.id,doc:blob});
  assert.equal((await send(peerCookie,"mailbox.sticker",{doc:blob,value:true})).status,403);
  assert.equal((await send(adminCookie,"message.emote",{channel:shared.id,doc:blob})).status,403);
  const msg=await asAdmin("message.send",{channel:dm.id,text:marker,docs:[blob,text]});
  const tid=await asAdmin("task.create",{channel:dm.id,origin:msg});
  const item=await asAdmin("item.create",{channel:dm.id,message:msg,task:tid,title:marker});
  const schedule=await asAdmin("schedule.create",{channel:dm.id,assistant:a.id,prompt:marker,at:new Date(Date.now()+3600000).toISOString()});
  let task;
  for(let i=0;i<70;i++){task=(await state(adminCookie)).tasks.find(t=>t.id===tid);if(task?.versions.length||task?.status==="failed")break;await delay(160);}
  assert.ok(task.versions.length,JSON.stringify(task.events));const version=task.versions[0];
  const pin = {id:version,revision:1,expectedFinal:null};
  await asAdmin("doc.finalize",pin);
  assert.equal((await state(adminCookie)).docs.find(d=>d.id===version).libraryFinal.actorId,admin.id);
  assert.equal((await send(peerCookie,"doc.finalize",{...pin,actorId:admin.id})).status,403);
  for(const route of ["/files/"+text,"/files/"+version,"/bundles/"+version,"/media/"+blob,
      "/api/library?space="+s.id+"&id="+text,"/api/tree?space="+s.id+"&task="+tid,
      "/api/review?mode=delivery&space="+s.id+"&task="+tid]){
    assert.equal((await https(route,"GET","",{cookie:adminCookie})).status,200,route);
    assert.ok((await https(route,"GET","",{cookie:peerCookie})).status>=400,route);
    assert.ok((await fetch(base+route)).status>=400,route);
  }
  for(const [op,p] of [
    ["message.send",{channel:dm.id,text:"改写",actorId:admin.id}],
    ["doc.edit",{id:text,body:"改写",title:"尝试",expectedRevision:2}],
    ["session.pin",{id:tid,pinned:true}],
    ["item.comment",{id:item,text:"尝试"}],
    ["message.send",{channel:shared.id,text:"引用",docs:[blob]}],
    ["task.create",{channel:shared.id,assistant:a.id,text:"引用",docs:[text]}],
    ["item.create",{channel:shared.id,title:"引用",task:tid}],
    ["message.forward",{channel:dm.id,id:msg,to:shared.id}],
    ["schedule.edit",{id:schedule,channel:shared.id,assistant:a.id,prompt:"引用"}],
    ["publish.create",{id:version}]
  ])assert.equal((await send(peerCookie,op,p)).status,403,op);
  for(const [op,p] of [
    ["message.forward",{channel:dm.id,id:msg,to:shared.id}],
    ["publish.create",{id:version}],
    ["item.link",{id:item,task:peerDm.id}],
    ["schedule.edit",{id:schedule,channel:shared.id}]
  ])assert.equal((await send(adminCookie,op,p)).status,403,op);
  const rejected=await https("/api/upload?"+new URLSearchParams({space:s.id,channel:dm.id,name:"test.bin"}),"POST",Buffer.from([1]),
    {origin,cookie:peerCookie,"content-type":"application/octet-stream"});
  assert.equal(rejected.status,403);
  const peerMsg=await send(peerCookie,"message.send",{channel:peerDm.id,text:"乙的专用内容"});assert.equal(peerMsg.status,200);
  assert.ok(!JSON.stringify(await state(adminCookie)).includes("乙的专用内容"));
  for(const snap of [await state(peerCookie),(await(await fetch(base+"/api/state")).json()).spaces[0]]){
    const encoded=JSON.stringify(snap);for(const value of [marker,tid,dm.id,text,blob,msg,item,schedule,version])assert.ok(!encoded.includes(value),value);
  }
}
