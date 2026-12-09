import test from "node:test";
import assert from "node:assert/strict";
import { initial, runCommand, complete } from "../model.mjs";
import { synchronizePrivacy, scopedSpace, authorizeContent } from "../privacy.mjs";
import { managePublication } from "../publications.mjs";

test("旧助手私信及其跨频道转发、引用、任务输入、稿件和发布快照仅归宿主",()=>{
  const db=initial(),s=db.spaces[0],shared=s.channels[0],old=s.channels[1];
  const call=(op,p)=>runCommand(db,op,{space:s.id,...p});
  const doc=call("doc.save",{title:"旧版附件",body:"legacy-private"});
  const msg=call("message.send",{channel:old.id,text:"legacy-private",docs:[doc]});
  const out=call("message.forward",{channel:old.id,id:msg,to:shared.id});
  call("message.send",{channel:shared.id,reply:out,text:"legacy-quoted"});
  const tid=call("task.create",{channel:shared.id,assistant:s.assistants[0].id,text:"摘录",docs:[doc]});
  const task=s.tasks.find(t=>t.id===tid);complete(s,task,"legacy-result");
  const release=managePublication(s,"publish.create",{id:task.versions[0]});
  call("item.create",{channel:shared.id,title:"legacy-item",task:tid});
  s.members=[{id:"alice",name:"甲",role:"admin"}];
  synchronizePrivacy(s);
  const owner=scopedSpace(s,"owner"),peer=scopedSpace(s,"alice");
  assert.equal(owner.channels.find(c=>c.id===old.id).privateOwner,"owner");
  assert.equal(peer.channels.filter(c=>c.assistantId).length,s.assistants.length);
  assert.ok(peer.channels.filter(c=>c.assistantId).every(c=>c.privateOwner==="alice"&&!c.messages.length));
  const ids=peer.channels.map(c=>c.id);synchronizePrivacy(s);
  assert.deepEqual(scopedSpace(s,"alice").channels.map(c=>c.id),ids);
  assert.equal(peer.channels[0].messages.length,0);assert.deepEqual(peer.tasks,[]);assert.deepEqual(peer.docs,[]);
  assert.deepEqual(peer.publications,[]);assert.deepEqual(peer.items,[]);
  assert.ok(owner.publications.find(p=>p.id===release));
  assert.equal(owner.docs.find(d=>d.id===doc).privateOwner,"owner");
});
test("公共资料可作私信输入，后续版本和分支继承私信归属，不能反向分享",()=>{
  const db=initial(),s=db.spaces[0];s.members=[{id:"bob",role:"admin",name:"乙"}];
  synchronizePrivacy(s);
  const shared=s.channels[0],dm=s.channels.find(r=>r.privateOwner==="bob");
  function cmd(op,p){
    authorizeContent(s,"bob",op,p);
    const id=runCommand(db,op,{space:s.id,...p,actorId:"bob"});
    synchronizePrivacy(s);return id;
  }
  const common=cmd("doc.save",{title:"公共输入",body:"公开内容"});
  const secret=cmd("doc.save",{channel:dm.id,title:"私信输入",body:"不可见"});
  const tid=cmd("task.create",{channel:dm.id,text:"整理",docs:[common,secret]});
  complete(s,s.tasks.find(t=>t.id===tid),"私信交付");synchronizePrivacy(s);
  const fork=cmd("task.fork",{id:tid});assert.equal(s.tasks.find(t=>t.id===fork).privateOwner,"bob");
  assert.deepEqual(scopedSpace(s,"owner").docs.map(d=>d.id),[common]);
  assert.throws(()=>cmd("message.send",{channel:shared.id,docs:[secret]}),/私信/);
  assert.throws(()=>cmd("task.create",{channel:shared.id,docs:[secret]}),/私信/);
  assert.throws(()=>cmd("item.create",{channel:shared.id,task:tid,title:"引用"}),/私信/);
  assert.throws(()=>authorizeContent(s,"bob","publish.stage",{id:"new",doc:secret}),/私信/);
  assert.throws(()=>authorizeContent(s,"owner","task.fork",{id:tid}),e=>e.httpStatus===403);
});
