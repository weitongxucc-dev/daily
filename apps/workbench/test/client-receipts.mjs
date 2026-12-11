import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { interviewBody, sampleBody, corrected } from "./response-time-case.mjs";

export async function verifyClientReceipts({ base, https, origin, hostCmd, localPost, data }) {
  const space = (await hostCmd("space.create", { name: "首次响应诊断 · 客户验收" })).id;
  const cmd = async (op, params) => (await hostCmd(op, { ...params, space })).id;
  const customer = (name) => cmd("member.save", { name, role: "viewer" });
  const alice = await customer("客户甲"), bob = await customer("客户乙");
  const title = "首次响应诊断 I-01 / W-17";
  const doc = await cmd("doc.save", { title, body: interviewBody });
  const id = await cmd("publish.create", { id: doc });
  const v2 = [interviewBody, sampleBody, corrected].join("\n");
  await cmd("doc.edit", { id: doc, title, body: v2, expectedRevision: 1 });
  await cmd("publish.update", { id, doc });
  async function publication() {
    const state = await (await fetch(base + "/api/state")).json();
    return state.spaces.find((s) => s.id === space).publications.find((p) => p.id === id);
  }
  const edit = async (op, p) => cmd(op, { id, expectedRevision: (await publication()).revision, ...p });
  const issue = (recipient, expiresAt = new Date(Date.now() + 3600000).toISOString()) =>
    edit("publish.issueLink", { recipient, version: 2, expiresAt });
  const linkA = await issue(alice), linkB = await issue(bob);
  const url = (link) => "/client-copy/" + link;
  const invite = (member, clientLink) => localPost("/api/pairing", { space, member, clientLink });
  async function pair(info, clientLink) {
    const login = await https("/pair", "POST", "code=" + info.code, { origin });
    assert.equal(login.status, 303);
    assert.equal(login.headers.location, url(clientLink));
    return { cookie: login.headers["set-cookie"][0].split(";")[0], origin };
  }
  const inviteA = await invite(alice, linkA), inviteB = await invite(bob, linkB);
  const a = await pair(inviteA, linkA), b = await pair(inviteB, linkB);
  const get = (link, headers) => https(url(link), "GET", "", headers);
  const post = (link, headers, fields) => https(url(link), "POST", new URLSearchParams(fields).toString(),
    { ...headers, "content-type": "application/x-www-form-urlencoded" });
  const acceptance = { decision: "accept", version: "2", part: "0", line: "3", reason: "已核对 09:00 至 09:12。" };
  assert.equal((await get(linkA, {})).status, 401);
  assert.equal((await get(linkA, b)).status, 403);
  assert.equal((await post(linkA, a, acceptance)).status, 409);
  for (const path of ["/api/state", "/pv/" + id + "/2/", "/files/" + doc, "/api/command"])
    assert.equal((await https(path, "GET", "", a)).status, 403);
  await cmd("doc.edit", { id: doc, title, body: "内部 v3：核对全量工单", expectedRevision: 2 });
  await cmd("publish.update", { id, doc });
  const opened = await get(linkA, a);
  assert.equal(opened.status, 200);
  assert.ok(opened.body.includes(corrected));
  assert.ok(!opened.body.includes("内部 v3"));
  assert.equal((await post(linkA, a, { ...acceptance, version: 3 })).status, 400);
  assert.equal((await post(linkA, a, { ...acceptance, line: 99 })).status, 400);
  assert.equal((await post(linkA, a, { ...acceptance, reason: "" })).status, 400);
  assert.equal((await post(linkA, a, acceptance)).status, 303);
  assert.equal((await post(linkA, a, acceptance)).status, 303);
  assert.equal((await post(linkA, a, { ...acceptance, decision: "return" })).status, 409);
  assert.equal((await get(linkB, b)).status, 200);
  const returned = { ...acceptance, decision: "return", reason: "请补全当日样本，再判断整体超时率。", line: 4 };
  assert.equal((await post(linkB, b, returned)).status, 303);
  const receipts = (await publication()).clientLinks.map((r) => r.receipt);
  assert.deepEqual(receipts.map((r) => [r.actorId, r.name, r.decision, r.version, r.sourceRevision, r.line, r.quote, r.reason]),
    [[alice, "客户甲", "accept", 2, 2, 3, sampleBody.split("\n")[1], acceptance.reason],
     [bob, "客户乙", "return", 2, 2, 4, corrected, returned.reason]]);
  assert.ok(receipts.every((r) => Number.isFinite(Date.parse(r.at)) && r.doc === doc));
  if (process.env.DAILY_RECEIPT_BROWSER) {
    const { verifyReceiptBrowser } = await import("./client-receipts-ui.mjs");
    await verifyReceiptBrowser({ base, space, publication, cmd, data });
  }
  const until = Date.now() + 8000;
  const expiring = await issue(alice, new Date(until).toISOString());
  const e = await pair(await invite(alice, expiring), expiring);
  assert.equal((await get(expiring, e)).status, 200);
  assert.equal((await get(linkA, a)).status, 410);
  await edit("publish.withdrawLink", { link: linkB });
  assert.equal((await post(linkB, b, returned)).status, 410);
  assert.equal((await get(linkB, b)).status, 410);
  await delay(Math.max(0, until - Date.now()));
  assert.equal((await get(expiring, e)).status, 410);
  assert.equal((await post(expiring, e, acceptance)).status, 410);
  await edit("publish.revoke", {});
  const old = await fetch(base + "/api/publication-copy?" + new URLSearchParams({ space, pub: id, version: 2 }));
  assert.equal(old.status, 200);
  assert.ok((await old.text()).includes(corrected));
  const historical = (await publication()).clientLinks.slice(0, 2);
  assert.ok(historical.every((r) => r.readAt && r.revokedAt));
  assert.deepEqual(historical.map((r) => r.receipt), receipts);
  return { space, id, receipts };
}
