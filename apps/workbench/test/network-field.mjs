// Two independently operated hosts. Only test milestones and signed invitations
// travel via the rendezvous; execution and receipts use Daily's HTTPS protocol.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import { isIPv4 } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { host, seedEvidence, until } from "./network-fixture.mjs";

const [role, configPath, address, peerAddress] = process.argv.slice(2);
assert.ok(["source", "target"].includes(role) && isIPv4(address));
const location = async (h, id) => (await h.snapshot()).network.links.find((l) => l.id === id);
const waitLink = (h, id, check) => until(() => location(h, id), (l) => l && check(l));
const targetKeys = new Set(["card", "offline", "delivery", "reviewed", "returnRevoked", "beforeOffline", "final"]);
const sourceKeys = new Set(["invites", "ready", "queued", "sourceOffline", "observedRevocation", "restore", "checked"]);
const deadline = Date.now() + 25 * 60_000;
async function waitValue(read, name) {
  while (Date.now() < deadline) {
    const value = await read(name);
    if (value !== null && value !== undefined) return value;
    await delay(400);
  }
  throw Error("等待另一台测试机超时 " + name);
}

async function source(h) {
  assert.ok(isIPv4(peerAddress) && (address !== peerAddress || address === "127.0.0.1"));
  const mailbox = new Map();
  const token = randomBytes(32).toString("hex");
  const server = https.createServer({ cert: readFileSync(h.cert), key: readFileSync(h.key) }, async (req, res) => {
    const name = req.url.slice(1);
    if (req.socket.remoteAddress !== peerAddress || req.headers.authorization !== "Bearer " + token) {
      res.writeHead(403).end(); return;
    }
    if (req.method === "GET" && sourceKeys.has(name)) {
      res.end(JSON.stringify(mailbox.get(name) ?? null)); return;
    }
    if (req.method !== "POST" || !targetKeys.has(name) || mailbox.has(name)) {
      res.writeHead(400).end(); return;
    }
    const chunks = [];
    let size = 0;
    try {
      for await (const b of req) {
        size += b.length;
        if (size > 16384) throw Error("oversize");
        chunks.push(b);
      }
      mailbox.set(name, JSON.parse(Buffer.concat(chunks)));
      res.end("true");
    } catch { res.writeHead(400).end(); }
  });
  server.listen(0, address);
  await once(server, "listening");
  const wait = (name) => waitValue((n) => mailbox.get(n), name);
  try {
    writeFileSync(configPath, JSON.stringify({ origin: "https://" + address + ":" + server.address().port,
      token, cert: readFileSync(h.cert, "utf8"), address: peerAddress }), {flag:"wx",mode:0o600});
    console.log("等待对端启动", peerAddress);
    const card = await wait("card");
    assert.equal(new URL(card.origin).hostname, peerAddress);
    const s = await h.snapshot(), channel = s.channels[0].id;
    const person = await h.command("member.save",{name:"现场顾问",role:"member"});
    const other = await h.command("member.save",{name:"其他项目顾问",role:"member"});
    let user = await h.paired(person);
    const outsider = await h.paired(other);
    const links = [], invites = [];
    for (let i=0; i<3; i++) {
      const id = await h.command("mesh.invite",{peer:card,channel,member:person});
      const row = await waitLink(h,id,(l)=>l.presence?.state === "invited");
      links.push(id); invites.push(row.invite);
    }
    mailbox.set("invites", invites);
    for (const id of links) await waitLink(h,id,(l)=>l.accepted && l.presence?.online);
    const [success, noReturn, noRead] = links;
    mailbox.set("ready",true);
    const dispatch = (actor, link, message) => actor.command("mesh.dispatch",{link,message,ticket:"W-17"});
    const topic = () => user.command("message.send",{channel,text:"核对 W-17 昨日首次人工响应"});
    await wait("offline");
    await waitLink(h,success,(l)=>l.presence?.online === false);
    const origin = await topic(), job = await dispatch(user,success,origin);
    assert.equal(await dispatch(user,success,origin),job);
    await assert.rejects(dispatch(outsider,success,origin),/授权/);
    mailbox.set("queued",true);
    const delivery = await wait("delivery");
    const result = await waitLink(h,success,(l)=>l.jobs[0]?.acknowledged || l.jobs[0]?.state === "delivered");
    assert.equal(result.jobs[0].id,job);
    assert.equal(delivery.run,result.jobs[0].run);
    assert.equal(delivery.id,result.jobs[0].delivery);
    assert.equal(delivery.count,1);
    const view = await user.snapshot();
    const replies = view.spaces[0].channels.find((c)=>c.id===channel).messages.filter((m)=>m.networkJob===job);
    assert.equal(replies.length,1);
    assert.equal(replies[0].reply,origin);
    assert.match(replies[0].body,/12 分钟，时限 30 分钟。证据 I-01、W-17/);
    assert.ok(!JSON.stringify(view).includes("主管回忆"));
    assert.ok(!JSON.stringify(await outsider.snapshot()).includes(job));
    const blocked = await dispatch(user,noReturn,await topic());
    assert.equal(await wait("reviewed"),blocked);
    await h.stop(); mailbox.set("sourceOffline",true);
    await wait("returnRevoked"); await h.start(); user = await h.paired(person);
    await waitLink(h,noReturn,(l)=>l.presence?.returns===false && l.jobs[0]?.state==="blocked");
    assert.ok(!(await user.snapshot()).spaces[0].channels.find((c)=>c.id===channel).messages.some((m)=>m.networkJob===blocked));
    mailbox.set("observedRevocation",true);
    await wait("beforeOffline");
    await waitLink(h,noRead,(l)=>l.presence?.online===false);
    const cancelled = await dispatch(user,noRead,await topic());
    await h.command("mesh.revokeExecute",{link:noRead});
    mailbox.set("restore",true);
    await waitLink(h,noRead,(l)=>l.presence?.online && l.jobs[0]?.state==="blocked");
    mailbox.set("checked",true);
    const final = await wait("final");
    assert.equal(final.runs,0);
    assert.equal(final.revokedJob,blocked);
    if (address !== peerAddress) assert.equal(final.platform,"darwin");
    console.log(JSON.stringify({source:process.platform,target:final.platform,job,origin,delivery,blocked,cancelled,
      blockedReplies:0,revokedRuns:final.runs,body:replies[0].body}));
  } finally { await new Promise((ok)=>server.close(ok)); }
}

async function target(h) {
  const binding = JSON.parse(readFileSync(configPath,"utf8"));
  assert.equal(binding.address,address);
  const send = (name, value) => new Promise((resolve,reject) => {
    const req = https.request(binding.origin + "/" + name, { ca:binding.cert, method:value===undefined?"GET":"POST",
      agent:false, headers:{authorization:"Bearer " + binding.token}, signal:AbortSignal.timeout(8000) }, (res)=>{
      const chunks=[]; res.on("data",(b)=>chunks.push(b)); res.on("end",()=>{
        if (res.statusCode!==200) return reject(Error("验收同步失败 " + res.statusCode));
        try { resolve(JSON.parse(Buffer.concat(chunks))); } catch(error) { reject(error); }
      });
    });
    req.once("error",reject); req.end(value===undefined?undefined:JSON.stringify(value));
  });
  const wait = (name)=>waitValue(send,name);
  const grant = await seedEvidence(h);
  await send("card",(await h.snapshot()).network.card);
  const invites = await wait("invites");
  const links = [];
  for (const invitation of invites) links.push(await h.command("mesh.accept",{invitation,...grant}));
  const [success,noReturn,noRead] = links;
  await wait("ready"); await h.stop(); await send("offline",true);
  await wait("queued"); await h.start();
  const review = await waitLink(h,success,(l)=>l.jobs[0]?.state==="review");
  const {id:job,run,summary} = review.jobs[0];
  assert.equal(summary,"12 / 30 分钟");
  await h.stop(); await h.start(); await h.command("mesh.release",{link:success,job});
  const done = await waitLink(h,success,(l)=>l.jobs[0]?.state==="delivered");
  assert.deepEqual(done.jobs.map((j)=>j.run),[run]);
  await send("delivery",{run,id:done.jobs[0].delivery,count:done.jobs.length});
  const second = await waitLink(h,noReturn,(l)=>l.jobs[0]?.state==="review");
  const blocked = second.jobs[0].id;
  await send("reviewed",blocked); await wait("sourceOffline");
  await h.command("mesh.release",{link:noReturn,job:blocked});
  await h.command("mesh.revokeReturn",{link:noReturn});
  await send("returnRevoked",true);
  // Source must observe the revocation while this host is reachable.
  await wait("observedRevocation");
  await h.stop(); await send("beforeOffline",true);
  await wait("restore"); await h.start(); await wait("checked");
  const final = await location(h,noRead);
  assert.deepEqual(final.jobs,[]);
  await send("final",{platform:process.platform,runs:0,revokedJob:blocked});
  console.log(JSON.stringify({target:process.platform,job,run,delivery:done.jobs[0].delivery,revokedJob:blocked,revokedRuns:0}));
}

const h = await host(role,address);
try { await (role==="source" ? source(h) : target(h)); } finally { await h.close(); }
