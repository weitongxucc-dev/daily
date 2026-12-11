import assert from "node:assert/strict";
import test from "node:test";
import { host, seedEvidence, until } from "./network-fixture.mjs";

test("两个独立 HTTPS 宿主：持久委派去重、原件留域、撤权和具名回传", {timeout:120000}, async (t) => {
  const source = await host("source"); t.after(source.close);
  const target = await host("target"); t.after(target.close);
  const s = await source.snapshot(), d = await target.snapshot();
  const channel = s.channels[0].id;
  const person = await source.command("member.save",{ name:"现场顾问",role:"member" });
  const stranger = await source.command("member.save",{ name:"其他项目顾问",role:"member" });
  let user = await source.paired(person);
  const other = await source.paired(stranger);
  const grant = await seedEvidence(target);
  const linkOf = async (h,id) => (await h.snapshot()).network.links.find((l)=>l.id===id);
  async function connect() {
    const id=await source.command("mesh.invite",{peer:d.network.card,channel,member:person});
    const l=await until(()=>linkOf(source,id),(l)=>l.presence?.state==="invited" && l.presence.online);
    await target.command("mesh.accept",{invitation:l.invite,...grant});
    await until(()=>linkOf(source,id),(l)=>l.presence?.state==="joined");
    return id;
  }
  async function topic() {return user.command("message.send",{channel,text:"核对昨日首次响应 W-17"});}
  async function dispatch(link,message) {return user.command("mesh.dispatch",{link,message,ticket:"W-17"});}
  const link=await connect();
  await target.stop();
  const message=await topic(), job=await dispatch(link,message);
  await assert.rejects(other.command("mesh.dispatch",{link,message,ticket:"W-17"}),/授权/);
  assert.equal(await dispatch(link,message),job);
  await until(()=>linkOf(source,link),(l)=>l.presence?.online===false);
  await target.start();
  const review=await until(()=>linkOf(target,link),(l)=>l.jobs[0]?.state==="review");
  const run=review.jobs[0].run;
  assert.equal(review.jobs[0].summary,"12 / 30 分钟");
  await target.stop(); await target.start();
  await target.command("mesh.release",{link,job});
  await until(()=>linkOf(source,link),(l)=>l.jobs[0]?.state==="delivered");
  assert.deepEqual((await linkOf(target,link)).jobs.map((j)=>j.run),[run]);
  await until(()=>linkOf(target,link),(l)=>l.jobs[0].state==="delivered" && l.jobs[0].delivery);
  const memberState=await user.snapshot(), privateSpace=memberState.spaces[0];
  const receipt = privateSpace.network.links.find((l) => l.id === link);
  assert.equal(receipt.assistant, grant.assistant);
  assert.deepEqual(receipt.grants, ["I-01","W-17"]);
  assert.equal(receipt.jobs[0].run, run);
  const delivered=privateSpace.channels[0].messages.filter((m)=>m.networkJob===job);
  assert.equal(delivered.length,1); assert.equal(delivered[0].reply,message);
  assert.match(delivered[0].body,/12 分钟，时限 30 分钟。证据 I-01、W-17/);
  assert.ok(!JSON.stringify(memberState).includes("主管回忆"));
  const otherState=await other.snapshot();
  assert.deepEqual(otherState.spaces[0].network.links,[]);
  assert.ok(!JSON.stringify(otherState).includes(job));
  console.log("回传",JSON.stringify({job,run,origin:message,reply:delivered[0].id,body:delivered[0].body}));

  const revoked=await connect(), blockedMessage=await topic(), blocked=await dispatch(revoked,blockedMessage);
  await until(()=>linkOf(target,revoked),(l)=>l.jobs.some((j)=>j.id===blocked && j.state==="review"));
  await source.stop();
  await target.command("mesh.release",{link:revoked,job:blocked});
  await target.command("mesh.revokeReturn",{link:revoked});
  await source.start();
  user = await source.paired(person);
  await until(()=>linkOf(source,revoked),(l)=>l.presence?.returns===false && l.jobs[0].state==="blocked");
  assert.ok(!(await user.snapshot()).spaces[0].channels[0].messages.some((m)=>m.networkJob===blocked));

  const before=await connect(); await target.stop();
  await until(()=>linkOf(source,before),(l)=>l.presence?.online===false);
  const queued=await dispatch(before,await topic());
  await source.command("mesh.revokeExecute",{link:before});
  await target.start();
  await until(()=>linkOf(source,before),(l)=>l.presence?.online);
  assert.equal((await linkOf(target,before)).jobs.length,0);
  await assert.rejects(dispatch(before,await topic()),/撤回/);
  await target.command("mesh.leave",{link:before});
  await until(()=>linkOf(source,before),(l)=>l.presence?.state==="left");
  await source.command("mesh.leave",{link});
  await until(()=>linkOf(target,link),(l)=>l.presence?.state==="left");
  await source.command("member.save",{id:person,name:"现场顾问",role:"viewer"});
  const demoted = await source.paired(person);
  assert.ok(!JSON.stringify(await demoted.snapshot()).includes(job));
  console.log("执行前撤权",queued,"受托端 0 条 Run；回传前撤权",blocked,"原话题 0 条回传");
});
