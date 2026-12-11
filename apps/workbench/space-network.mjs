import { X509Certificate, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, verify } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import { join } from "node:path";
import defaults from "./local-defaults.cjs";
import { execute } from "./engines.mjs";
import { readWorkbook } from "./fde-inputs.mjs";

const code = /^[A-Z][A-Z0-9]{0,11}-[0-9]{1,12}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function requireThat(ok, reason) { if (!ok) throw new Error(reason); }
function records(db) { return db.networkLinks || []; }
const pending = new Set(["queued", "reading", "review", "approved", "interrupted"]);
function stopPending(link, reason, onlyApproved = false) {
  for (const job of link.jobs)
    if (onlyApproved ? job.state === "approved" : pending.has(job.state))
      Object.assign(job, { state: "blocked", reason });
}
export function recoverNetworkJobs(db) {
  for (const link of records(db)) {
    if (link.left) stopPending(link, "本空间已离网");
    else if (!link.execute) stopPending(link, "本空间执行授权已撤销");
    else if (!link.returns) stopPending(link, "本空间回传授权已撤销", true);
  }
}
function peerBlock(access, action) {
  if (access?.state === "left") return "对端已离网";
  if (access?.state === "invited") return "对端尚未确认组网";
  if (access?.state === "joined") {
    if (!access.execute) return "对端执行未授权";
    if (action === "return" && !access.returns) return "对端回传未授权";
  }
  return "";
}
function initialGrants(params) {
  const { execute = true, returns = true } = params;
  requireThat(typeof execute === "boolean" && typeof returns === "boolean", "请选择有效的执行和回传授权");
  return { execute, returns };
}
function getSpace(db, id) { return db.spaces.find((s) => s.id === id); }
function member(s, id) { return id === "owner" || s?.members?.some((m) => m.id === id && ["admin","member"].includes(m.role)); }
function publicRoom(s, id) {
  return s?.channels.find((c) => c.id === id && !c.privateOwner && !c.private && !c.assistantId && !c.participantIds);
}
function validPeer(p) {
  requireThat(p && typeof p.origin === "string" && typeof p.key === "string" && p.key.length < 256 &&
    typeof p.space === "string" && typeof p.name === "string" && p.name.length <= 100, "空间名片无效");
  const url = new URL(p.origin);
  requireThat(url.protocol === "https:" && url.origin === p.origin && !url.username && !url.password &&
    createPublicKey(p.key).asymmetricKeyType === "ed25519", "需要 HTTPS 宿主和有效公钥");
  requireThat(typeof p.cert === "string" && p.cert.length < 8192, "名片缺少 HTTPS 公共证书");
  const cert = new X509Certificate(p.cert);
  return { name: p.name, space: p.space, origin: url.origin, key: p.key, cert: cert.toString() };
}
function signed(key, value) {
  const body = JSON.stringify(value);
  return { body, signature: sign(null, Buffer.from(body), key).toString("base64") };
}
function verified(key, envelope) {
  requireThat(typeof envelope?.body === "string" && envelope.body.length < 16384 &&
    typeof envelope.signature === "string" && envelope.signature.length <= 100 &&
    verify(null, Buffer.from(envelope.body), key, Buffer.from(envelope.signature, "base64")), "宿主签名不匹配");
  return JSON.parse(envelope.body);
}
function originMessage(db, link, job) {
  const s = getSpace(db, link.space), room = publicRoom(s, link.channel);
  const m = room?.messages.find((m) => m.id === job.message && !m.privateOwner && !m.withdrawn);
  requireThat(member(s, link.actor) && m && !link.left && link.execute, "来源授权已撤回或原话题不可用");
  return room;
}
function materials(db, link, configuring = false) {
  const s = getSpace(db, link.space), room = publicRoom(s, link.channel);
  requireThat((configuring || (!link.left && link.execute && !peerBlock(link.peerAccess, "execute"))) && room && s.assistants.some((a) => a.id === link.assistant && a.engine === "local"),
    "执行授权已撤回或助手不可用");
  return link.grants.map((g) => {
    const doc = s.docs.find((d) => d.id === g.doc && !d.privateOwner && !d.task);
    requireThat(doc && doc.blob?.sha === g.sha && (doc.revision || 1) === g.revision &&
      room.messages.some((m) => !m.withdrawn && !m.privateOwner && m.docs?.includes(doc.id)), "原件已变更或不在授权项目");
    return doc;
  });
}
// The only cross-host executor is a read-only local assistant action. Its wire result
// has a closed schema; document text, transcript, filenames and cell contents stay here.
export function spaceNetwork({ folder, state, change, execution }) {
  const path = join(folder, "network-identity.pem");
  if (!existsSync(path)) writeFileSync(path, generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }),
    { flag: "wx", mode: 0o600 });
  const key = createPrivateKey(readFileSync(path));
  const publicKey = createPublicKey(key).export({ type: "spki", format: "pem" });
  const address = defaults.readEnv("LAN_IP"), port = defaults.readEnv("LAN_PORT") || "43822";
  const busy = new Set(), reading = new Map(), presence = new Map(), nonces = new Map();
  const certificate = address && new X509Certificate(readFileSync(defaults.readEnv("TLS_CERT"))).toString();
  const self = (s) => address ? { name: s.name, space: s.id, origin: "https://" + address + ":" + port, key: publicKey, cert: certificate } : null;
  const linkAt = (db, id) => records(db).find((l) => l.id === id);
  function command(db, actor, op, p) {
    const s = getSpace(db, p.space);
    requireThat(s && (actor.local || actor.space === s.id), "空间不可访问");
    const admin = actor.role === "admin" || actor.role === "owner";
    if (op !== "mesh.dispatch") requireThat(admin, "仅空间管理员可修改组网授权");
    if (op === "mesh.invite" || op === "mesh.accept") {
      const me = self(s);
      requireThat(me && publicRoom(s, p.channel), "需启用宿主 HTTPS 监听并选择项目公共频道");
      let link;
      if (op === "mesh.invite") {
        const peer = validPeer(p.peer);
        requireThat(peer.key !== publicKey && member(s, p.member), "请选择另一宿主和有效的派单成员");
        const id = randomUUID();
        const actorName = p.member === "owner" ? "空间所有者" : s.members.find((m) => m.id === p.member).name;
        const invitation = signed(key, { type: "daily-network-invite-v1", id, source: me, target: peer,
          actor: p.member, actorName, channel: p.channel, expires: Date.now() + 3600000 });
        link = { id, side: "source", peer, actor: p.member, invitation };
      } else {
        const inv = verified(validPeer(JSON.parse(p.invitation.body).source).key, p.invitation);
        const peer = validPeer(inv.source);
        requireThat(inv.type === "daily-network-invite-v1" && inv.target?.key === publicKey && inv.target.space === s.id &&
          peer.key !== publicKey && uuid.test(inv.id) && inv.expires > Date.now() && !linkAt(db, inv.id), "邀请已失效或已使用");
        requireThat(s.assistants.some((a) => a.id === p.assistant && a.engine === "local"), "请选择本地只读助手");
        const grants = [p.interview, p.workbook].map((g, i) => {
          const doc = s.docs.find((d) => d.id === g?.doc);
          requireThat(code.test(g?.ref) && doc?.blob && (i ? /\.xlsx$/i.test(doc.title) : doc.original?.kind === "audio" && doc.original.entries.length), "请选择有转录的录音、工作簿和证据编号");
          return { doc: doc.id, sha: doc.blob.sha, revision: doc.revision || 1, ref: g.ref };
        });
        requireThat(grants[0].ref !== grants[1].ref, "证据编号须不同");
        const actorName = typeof inv.actorName === "string" ? inv.actorName.slice(0, 48) : undefined;
        link = { id: inv.id, side: "target", actor: inv.actor, actorName, sourceChannel: inv.channel, peer, assistant: p.assistant, grants };
      }
      Object.assign(link, { space: s.id, channel: p.channel, ...initialGrants(p), jobs: [] });
      if (link.side === "target") materials(db, link, true);
      (db.networkLinks ??= []).push(link);
      return link.id;
    }
    const link = linkAt(db, p.link);
    requireThat(link?.space === s.id && !link.left, "空间连接已解除");
    if (op === "mesh.dispatch") {
      requireThat(link.side === "source" && actor.id === link.actor && code.test(p.ticket), "没有此项目的派单授权或工单号无效");
      const job = { id: randomUUID(), message: p.message, ticket: p.ticket, state: "queued", created: new Date().toISOString() };
      originMessage(db, link, job);
      const prior = link.jobs.find((j) => j.message === p.message && j.ticket === p.ticket);
      if (prior) return prior.id;
      requireThat(link.accepted, "对端尚未接受邀请");
      const reason = peerBlock(link.peerAccess, "execute");
      requireThat(!reason, reason);
      link.jobs.push(job);
      return job.id;
    }
    if (op === "mesh.release") {
      releaseCandidate(db, link, p.job).state = "approved";
    } else if (op === "mesh.leave") {
      link.left = true;
      link.execute = link.returns = false;
      stopPending(link, "本空间已离网");
    } else if (op === "mesh.revokeExecute") {
      link.execute = false;
      stopPending(link, "本空间执行授权已撤销");
    } else if (op === "mesh.revokeReturn") {
      link.returns = false;
      stopPending(link, "本空间回传授权已撤销", true);
    } else throw Error("未知组网操作");
    return link.id;
  }

  function releaseCandidate(db, link, id) {
    requireThat(link.side === "target" && link.returns, "本空间回传未授权");
    requireThat(link.execute, "本空间执行授权已撤销");
    const reason = peerBlock(link.peerAccess, "return");
    requireThat(!reason, reason);
    const job = link.jobs.find((row) => row.id === id);
    requireThat(job?.state === "review", job?.reason || "结果尚未就绪或已处理");
    materials(db, link);
    return job;
  }

  async function checkRelease(actor, params) {
    const db = state(), link = linkAt(db, params?.link);
    // The normal command path authorizes the write and handles cached retries.
    if (!link || link.left || link.space !== params.space ||
        !(actor.local || actor.space === link.space) || !["owner", "admin"].includes(actor.role) ||
        !link.jobs.some((j) => j.id === params.job && j.state === "review")) return;
    const job = releaseCandidate(db, link, params.job);
    let permit;
    try {
      permit = await exchange(link, "permit", { job: job.id, ticket: job.ticket }, 3000);
    } catch {
      // Approval may be recorded offline. Collection always obtains a current signed permit.
      return;
    }
    if (permit?.state === "authorized" && permit.returns === true) return;
    const reason = permit?.state === "authorized" ? "对端回传未授权" : "对端已离网、撤权或原话题不可用";
    const current = linkAt(state(), link.id).jobs.find((row) => row.id === job.id);
    if (["review", "approved"].includes(current?.state)) change((db) => {
      const row = linkAt(db, link.id).jobs.find((entry) => entry.id === job.id);
      Object.assign(row, { state: "blocked", reason });
    });
    throw Error(reason);
  }

  async function exchange(link, action, params = {}, timeout = 20000) {
    const nonce = randomUUID();
    const data = signed(key, { link: link.id, action, nonce, at: Date.now(), ...params });
    const res = await new Promise((resolve, reject) => {
      const req = https.request(link.peer.origin + "/federation/v1", { method: "POST", ca: link.peer.cert,
        allowPartialTrustChain: true, agent: false, signal: AbortSignal.timeout(timeout),
        headers: { "content-type": "application/json" } }, resolve);
      req.once("error", reject);
      req.end(JSON.stringify(data));
    });
    if (res.statusCode !== 200) { res.resume(); throw Error("对端未接受连接"); }
    // Limit the response before parsing even when the server uses chunked encoding.
    let size = 0, parts = [];
    for await (const chunk of res) {
      size += chunk.length;
      requireThat(size <= 32768, "对端响应过大");
      parts.push(chunk);
    }
    const response = verified(link.peer.key, JSON.parse(Buffer.concat(parts).toString()));
    requireThat(response.nonce === nonce, "响应与请求不匹配");
    return response.result;
  }

  async function receive(envelope) {
    const input = JSON.parse(envelope.body);
    const link = linkAt(state(), input.link);
    if (!link && input.action === "status" && uuid.test(input.nonce))
      return signed(key, { nonce: input.nonce, result: { state: "invited", execute: false, returns: false } });
    requireThat(link, "连接未接受");
    const q = verified(link.peer.key, envelope);
    requireThat(uuid.test(q.nonce) && Number.isFinite(q.at) && Math.abs(Date.now() - q.at) <= 60000 && !nonces.has(q.nonce), "请求过期");
    for (const [id, expiry] of nonces) if (expiry < Date.now()) nonces.delete(id);
    nonces.set(q.nonce, Date.now() + 120000);
    let result;
    try { result = await respond(link, q); }
    catch { result = { state: "blocked", reason: "当前项目、证据或操作未获授权" }; }
    return signed(key, { nonce: q.nonce, result });
  }
  async function respond(link, q) {
    if (q.action === "status") {
      const active = link.side === "target" || member(getSpace(state(), link.space), link.actor);
      return { state: link.left ? "left" : "joined", execute: active && link.execute, returns: active && link.returns,
        assistant: link.assistant, refs: link.grants?.map((g) => g.ref) };
    }
    requireThat(!link.left && uuid.test(q.job), "委派无效");
    let job = link.jobs.find((j) => j.id === q.job);
    if (q.action === "permit") {
      requireThat(link.side === "source" && job && job.ticket === q.ticket && job.state !== "delivered", "委派无效");
      originMessage(state(), link, job);
      return { state: "authorized", returns: link.returns };
    }
    requireThat(link.side === "target" && code.test(q.ticket), "工单无效");
    execution();
    const current = () => linkAt(state(), link.id);
    if (job) requireThat(job.ticket === q.ticket, "委派编号冲突");
    if (q.action === "ack") {
      requireThat(job && job.ticket === q.ticket && uuid.test(q.delivery) && ["approved","delivered"].includes(job.state), "未知交付");
      if (job.state === "approved") change((db) => {
        const row = linkAt(db, link.id).jobs.find((j) => j.id === q.job);
        Object.assign(row, { state: "delivered", delivery: q.delivery });
      });
      return { state: "received" };
    }
    const permit = await exchange(link, "permit", { job: q.job, ticket: q.ticket });
    requireThat(permit.state === "authorized", "发起人已撤权");
    execution();
    const docs = materials(state(), current());
    job = current().jobs.find((j) => j.id === q.job);
    if (q.action === "collect") {
      requireThat(permit.returns && current().returns && job?.state === "approved", "回传尚未批准");
      return { state: "result", ...job.result, run: job.run, assistant: link.assistant };
    }
    requireThat(q.action === "execute", "未知委派操作");
    if (job) return { state: job.state === "reading" && !reading.has(q.job) ? "interrupted" : job.state };
    const control = new AbortController();
    reading.set(q.job, { link: link.id, control });
    try {
      const assistant = getSpace(state(), link.space).assistants.find((a) => a.id === link.assistant);
      change((db) => linkAt(db, link.id).jobs.push({ id: q.job, ticket: q.ticket, run: randomUUID(),
        assistant: assistant.id, state: "reading", started: new Date().toISOString() }));
      const indexed = await readWorkbook(folder, docs[1], control.signal);
      requireThat(!indexed.truncated, "工作簿过大，无法确认工单唯一性");
      const [audio] = materials(state(), current());
      const text = await execute({ engine: assistant.engine, assistant: assistant.id, role: assistant.role,
        responseTimeEvidence: { entries: indexed.entries, ticket: q.ticket, transcript: audio.original.entries } }, "", folder, control.signal);
      change((db) => {
        const fresh = linkAt(db, link.id);
        materials(db, fresh);
        const entry = fresh.jobs.find((j) => j.id === q.job);
        entry.state = "review";
        entry.result = { ...JSON.parse(text), refs: fresh.grants.map((g) => g.ref) };
      });
      return { state: "review" };
    } catch (error) {
      change((db) => {
        const entry = linkAt(db, link.id).jobs.find((j) => j.id === q.job);
        if (entry) entry.state = "blocked";
      });
      throw error;
    } finally { reading.delete(q.job); }
  }

  async function sync(link) {
    const record = (job, patch) => {
      const fresh = linkAt(state(), link.id);
      const row = fresh.jobs.find((j) => j.id === job.id);
      if (!row.reason && !Object.entries(patch).every(([k,v]) => row[k] === v)) change((db) => Object.assign(linkAt(db, link.id).jobs.find((j) => j.id === job.id), patch));
    };
    let connected = false;
    try {
      const status = await exchange(link, "status");
      requireThat(["invited", "joined", "left"].includes(status?.state) &&
        typeof status.execute === "boolean" && typeof status.returns === "boolean", "无效的对端状态");
      connected = true;
      presence.set(link.id, true);
      observePeer(link.id, status);
      link = linkAt(state(), link.id);
      if (link.left || link.side === "target" || status.state !== "joined" || !link.accepted ||
          !link.execute || peerBlock(link.peerAccess, "execute")) return;
      execution();
      for (const job of link.jobs.filter((j) => j.state === "delivered" && !j.acknowledged)) {
        const ack = await exchange(link, "ack", { job: job.id, ticket: job.ticket, delivery: job.delivery });
        if (ack.state === "received") record(job, { acknowledged: true });
      }
      for (const job of link.jobs.filter((j) => j.state !== "delivered" && !j.reason)) {
        const fresh = linkAt(state(), link.id);
        try { originMessage(state(), fresh, job); } catch { record(job, { state: "blocked" }); continue; }
        const res = await exchange(link, "execute", { job: job.id, ticket: job.ticket });
        if (res.state !== "approved" || !fresh.returns || !status.returns) {
          record(job, { state: res.state === "approved" ? "blocked" : res.state });
          continue;
        }
        const reply = await exchange(link, "collect", { job: job.id, ticket: job.ticket });
        if (reply.state !== "result") { record(job, { state: "blocked" }); continue; }
        requireThat(uuid.test(reply.run) && typeof reply.assistant === "string" && reply.assistant.length <= 100 && Number.isSafeInteger(reply.minutes) && reply.minutes >= 0 && reply.minutes < 1440 &&
          Number.isSafeInteger(reply.limit) && reply.limit > 0 && reply.limit <= 1440 &&
          Array.isArray(reply.refs) && reply.refs.length === 2 && reply.refs.every((v) => typeof v === "string" && code.test(v)), "无效的汇总");
        change((db) => {
          const live = linkAt(db, link.id), room = originMessage(db, live, job);
          requireThat(live.returns, "回传授权已撤回");
          const row = live.jobs.find((j) => j.id === job.id);
          if (row.state === "delivered" || row.reason) return;
          const msg = { id: randomUUID(), at: new Date().toISOString(), reply: job.message, author: live.peer.name,
            privateOwner: live.actor, body: job.ticket + " 首次人工响应 " + reply.minutes + " 分钟，时限 " + reply.limit +
            " 分钟。证据 " + reply.refs.join("、"), networkJob: job.id };
          room.messages.push(msg);
          Object.assign(row, { state: "delivered", delivery: msg.id, run: reply.run, assistant: reply.assistant });
        });
      }
    } catch {
      if (!connected) presence.set(link.id, false);
    }
  }
  function pump() {
    for (const link of records(state())) {
      if (link.left || busy.has(link.id)) continue;
      busy.add(link.id);
      void sync(link).finally(() => busy.delete(link.id));
    }
  }
  function observePeer(id, status) {
    const link = linkAt(state(), id);
    if (link.left || link.peerAccess?.state === "left") return;
    const { state: relationship, execute, returns } = status;
    const access = { state: relationship, execute, returns };
    const accepted = link.side === "source" && relationship === "joined" && !link.accepted &&
      typeof status.assistant === "string" && status.assistant.length <= 100 &&
      Array.isArray(status.refs) && status.refs.length === 2 &&
      status.refs.every((ref) => typeof ref === "string" && code.test(ref));
    if (!accepted && link.peerAccess?.state === relationship &&
        link.peerAccess.execute === execute && link.peerAccess.returns === returns) return;
    change((db) => {
      const row = linkAt(db, id);
      row.peerAccess = access;
      if (accepted) row.accepted = { assistant: status.assistant, refs: status.refs };
      const executionReason = peerBlock(access, "execute");
      const returnReason = peerBlock(access, "return");
      if (executionReason) stopPending(row, executionReason);
      else if (returnReason) stopPending(row, returnReason, true);
    });
  }
  function overview(s, actor) {
    const admin = ["owner","admin"].includes(actor.role);
    return { card: admin && self(s), links: records(state()).filter((l) => l.space === s.id && (admin ||
      (l.side === "source" && l.actor === actor.id && member(s, actor.id)))).map((l) => ({
      id: l.id, side: l.side, actor: l.actor, channel: l.channel, peer: l.peer.name, peerSpace: l.peer.space,
      assistant: l.assistant || l.accepted?.assistant, accepted: l.side === "target" || !!l.accepted,
      invite: admin && !l.left ? l.invitation : undefined, grants: l.accepted?.refs || l.grants?.map((g) => g.ref),
      actorName: l.actorName, left: !!l.left, execute: l.execute, returns: l.returns,
      presence: { ...l.peerAccess, online: l.left ? undefined : presence.get(l.id) },
      pendingJobs: l.jobs.filter((job) => pending.has(job.state)).length,
      jobs: l.jobs.map(({ id, ticket, run, assistant, message, state, delivery, result, reason }) => ({ id, ticket, run, assistant, message, state, delivery, reason,
        summary: admin && result ? result.minutes + " / " + result.limit + " 分钟" : undefined }))
    })) };
  }
  function recheck() {
    for (const {link, control} of reading.values()) {
      try { materials(state(), linkAt(state(), link)); }
      catch { control.abort(); }
    }
  }
  return { receive, command, checkRelease, overview, pump, recheck };
}
