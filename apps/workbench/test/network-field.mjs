// Two independently operated hosts. Only test milestones and signed invitations
// travel via the rendezvous; execution and receipts use Daily's HTTPS protocol.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import { isIPv4 } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { host, seedEvidence, until } from "./network-fixture.mjs";

const args = process.argv.slice(2);
const [role, configPath, address, peerAddress] = args.filter((arg) => !arg.startsWith("--"));
const flags = args.filter((arg) => arg.startsWith("--"));
assert.ok(flags.length <= 1 && flags.every((flag) => ["--departure", "--integrated"].includes(flag)));
const mode = flags[0]?.slice(2) || "network";
assert.ok(["source", "target"].includes(role) && configPath && isIPv4(address));
const fingerprint = createHash("sha256");
const files = ["host.mjs", "pairing.mjs", "space-network.mjs", "public/space-network.js", "client-receipts.mjs", "library.mjs"];
if (mode === "integrated") files.push("test/network-field.mjs", "test/network-field-receipt.mjs", "test/network-fixture.mjs");
for (const file of files) {
  fingerprint.update(file + "\0");
  fingerprint.update(readFileSync(new URL("../" + file, import.meta.url), "utf8").replace(/\r\n/g, "\n"));
}
const build = fingerprint.digest("hex");
const realDevices = process.env.DAILY_FIELD_ALLOW_LOOPBACK !== "1";
const proof = { platform: process.platform, node: process.versions.node, build };
const location = async (h, id) => (await h.snapshot()).network.links.find((l) => l.id === id);
const waitLink = (h, id, check) => until(() => location(h, id), (l) => l && check(l));
const targetKeys = new Set(["card", "offline", "delivery", "reviewed", "returnRevoked", "beforeOffline", "final",
  "departurePending", "departureBlocked", "departureReconnected", "clientDone", "clientConfirmed"]);
const sourceKeys = new Set(["invites", "ready", "queued", "sourceOffline", "observedRevocation", "restore", "checked",
  "departed", "clientCopy", "clientVerified"]);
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
  if (mode !== "network" && realDevices)
    assert.ok(address !== peerAddress && process.platform === "win32", "现场来源端须为独立 Windows 宿主");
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
      token, cert: readFileSync(h.cert, "utf8"), address: peerAddress, mode, build }), {flag:"wx",mode:0o600});
    console.log("等待对端启动", peerAddress);
    const { card, proof: target, originals } = await wait("card");
    assert.equal(new URL(card.origin).hostname, peerAddress);
    assert.equal(target.build, build, "两端 Daily 源码指纹不同");
    if (mode !== "network" && realDevices) assert.equal(target.platform, "darwin");
    console.log(JSON.stringify({ mode, source: proof, target, field: realDevices && address !== peerAddress }));
    const pipeline = mode === "integrated" ? await import("./field-signoff-pipeline.mjs") : null;
    const field = pipeline && await pipeline.prepareFieldCase(h);
    if (field) assert.deepEqual(originals, [field.audioSha, field.workbookSha]);
    const s = await h.snapshot(), channel = field?.channel ?? s.channels[0].id;
    const person = field ? "owner" : await h.command("member.save",{name:"现场顾问",role:"member"});
    const other = await h.command("member.save",{name:"其他项目顾问",role:"member"});
    const dispatcher = () => field ? { command: h.command, snapshot: async () => ({ spaces: [await h.snapshot()] }) } : h.paired(person);
    let user = await dispatcher();
    const outsider = await h.paired(other);
    const links = [], invites = [];
    const linkCount = { departure: 1, network: 3, integrated: 4 }[mode];
    for (let i=0; i<linkCount; i++) {
      const id = await h.command("mesh.invite",{peer:card,channel,member:person});
      const row = await waitLink(h,id,(l)=>l.presence?.state === "invited");
      links.push(id); invites.push(row.invite);
    }
    mailbox.set("invites", invites);
    for (const id of links) await waitLink(h,id,(l)=>l.accepted && l.presence?.online);
    const [success, noReturn, noRead, departure = success] = links;
    mailbox.set("ready",true);
    const dispatch = (actor, link, message) => actor.command("mesh.dispatch",{link,message,ticket:"W-17"});
    const topic = () => field?.topic ?? user.command("message.send",{channel,text:"核对 W-17 昨日首次人工响应"});
    if (mode !== "network") {
      const message = await topic(), job = await dispatch(user, departure, message);
      const pending = await wait("departurePending");
      assert.equal(pending.job, job);
      assert.equal(pending.state, "review");
      assert.ok(pending.run);
      assert.equal((await waitLink(h, departure, (l) => l.jobs[0]?.state === "review")).pendingJobs, 1);
      await h.command("mesh.leave", { link: departure });
      mailbox.set("departed", true);
      const blocked = await wait("departureBlocked");
      assert.deepEqual(blocked, { job, state: "blocked", reason: "对端已离网", pendingJobs: 0 });
      assert.deepEqual(await wait("departureReconnected"), blocked);
      const historical = (await location(h, departure)).jobs.find((row) => row.id === job);
      assert.equal(historical.state, "blocked");
      assert.equal(historical.message, message);
      const view = await user.snapshot();
      const receipts = view.spaces[0].channels.find((c) => c.id === channel).messages.filter((m) => m.networkJob === job);
      assert.equal(receipts.length, 0);
      console.log(JSON.stringify({ departure: { link: departure, item: field?.item, job, message, run: pending.run, blocked, replies: receipts.length } }));
      if (mode === "departure") return;
    }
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
    assert.ok(!JSON.stringify(field ? replies : view).includes("主管回忆"));
    assert.ok(!JSON.stringify(await outsider.snapshot()).includes(job));
    const blocked = await dispatch(user,noReturn,await topic());
    assert.equal(await wait("reviewed"),blocked);
    await h.stop(); mailbox.set("sourceOffline",true);
    await wait("returnRevoked"); await h.start(); user = await dispatcher();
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
    if (field) {
      const handoff = await pipeline.prepareFieldDelivery(h, field, replies[0].id);
      const { serveFieldDelivery } = await import("./network-field-receipt.mjs");
      await serveFieldDelivery(h, mailbox, wait, handoff, pipeline.verifyFieldReceipt);
    }
  } finally { await new Promise((ok)=>server.close(ok)); }
}

async function target(h) {
  const binding = JSON.parse(readFileSync(configPath,"utf8"));
  assert.equal(binding.address,address);
  assert.equal(binding.mode, mode);
  assert.equal(binding.build, build, "Mac 运行的源码指纹与 Windows 验收包不同");
  if (mode !== "network" && realDevices) assert.equal(process.platform, "darwin", "现场受托端须为 macOS");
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
  const grant = await seedEvidence(h, mode === "integrated");
  const snapshot = await h.snapshot();
  const originals = [grant.interview, grant.workbook].map((g) => snapshot.docs.find((d) => d.id === g.doc).blob.sha);
  await send("card", { card: snapshot.network.card, proof, originals });
  const invites = await wait("invites");
  const links = [];
  for (const invitation of invites) links.push(await h.command("mesh.accept",{invitation,...grant}));
  const [success,noReturn,noRead,departure = success] = links;
  await wait("ready");
  if (mode !== "network") {
    const pending = await waitLink(h, departure, (l) => l.jobs[0]?.state === "review");
    const { id: job, state, run } = pending.jobs[0];
    assert.equal(pending.pendingJobs, 1);
    assert.equal(pending.jobs[0].summary, "12 / 30 分钟");
    await send("departurePending", { job, state, run });
    await wait("departed");
    const verifyBlocked = async () => {
      const row = await waitLink(h, departure, (l) => l.presence?.online && l.presence.state === "left");
      assert.equal(row.presence.returns, false);
      await assert.rejects(h.command("mesh.release", { link: departure, job }), /对端已离网/);
      assert.equal(row.jobs.length, 1);
      assert.equal(row.jobs[0].run, run);
      assert.equal(row.jobs[0].delivery, undefined);
      return { job, state: row.jobs[0].state, reason: row.jobs[0].reason, pendingJobs: row.pendingJobs };
    };
    await send("departureBlocked", await verifyBlocked());
    await h.stop();
    await h.start();
    const reconnected = await verifyBlocked();
    await send("departureReconnected", reconnected);
    console.log(JSON.stringify({ ...proof, departure: { ...reconnected, run } }));
    if (mode === "departure") return;
  }
  await h.stop(); await send("offline",true);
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
  if (mode === "integrated") {
    const { signFieldDelivery } = await import("./network-field-receipt.mjs");
    await signFieldDelivery(binding, send, wait);
  }
}

const h = await host(role,address);
try { await (role==="source" ? source(h) : target(h)); } finally { await h.close(); }
