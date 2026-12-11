import assert from "node:assert/strict";
import { request } from "node:https";

const reason = "已核对 W-17 的 09:00 提交和 09:12 首次人工响应。";
const evidence = (line) => line.includes("09:00") && line.includes("09:12");
const copyPath = (link) => "/client-copy/" + encodeURIComponent(link);

export async function serveFieldDelivery(host, mailbox, wait, { prepareFieldDelivery, verifyFieldReceipt }) {
  const field = await prepareFieldDelivery(host);
  assert.equal(Number(field.revision), 2);
  assert.ok(Number.isSafeInteger(Number(field.line)) && Number(field.line) > 0 && evidence(field.quote));
  const publication = async () => {
    const state = await (await fetch(host.base + "/api/state")).json();
    return state.spaces.find((row) => row.id === field.space)
      ?.publications.find((row) => row.id === field.publication);
  };
  const published = await publication();
  const link = published.clientLinks.find((row) => row.id === field.link);
  const frozen = published.versions.find((row) => row.number === link.version);
  assert.equal(link.recipient, field.recipient);
  assert.equal(frozen.doc, field.doc);
  assert.equal(frozen.sourceRevision, 2);
  assert.equal(link.receipt, undefined);
  const { code } = await host.pairClient(field);
  mailbox.set("clientCopy", {
    origin: host.origin, code, path: copyPath(field.link), line: Number(field.line),
    version: link.version, recipient: link.name,
  });
  assert.deepEqual(await wait("clientDone"), { version: link.version, line: Number(field.line) });
  mailbox.delete("clientCopy");

  const after = await publication();
  const { readAt, receipt } = after.clientLinks.find((row) => row.id === field.link);
  assert.deepEqual(await verifyFieldReceipt(host, field), receipt);
  assert.ok(receipt && Date.parse(receipt.at) >= Date.parse(readAt));
  assert.equal(receipt.name, link.name);
  assert.deepEqual({
    actor: receipt.actorId, doc: receipt.doc, revision: receipt.sourceRevision,
    version: receipt.version, line: receipt.line, quote: receipt.quote,
    part: receipt.part, decision: receipt.decision, reason: receipt.reason,
  }, {
    actor: field.recipient, doc: field.doc, revision: 2, version: link.version,
    line: Number(field.line), quote: field.quote, part: 0, decision: "accept", reason,
  });
  const snapshot = await (await fetch(host.base + "/api/state")).json();
  const doc = snapshot.spaces.find((row) => row.id === field.space).docs.find((row) => row.id === field.doc);
  assert.equal(doc.revision, 3);
  assert.equal(doc.libraryFinal?.revision, 2);
  console.log(JSON.stringify({ signoff: {
    space: field.space, item: field.item, topic: field.topic, audio: field.audio, workbook: field.workbook,
    doc: field.doc, revision: 2, publication: field.publication,
    recipient: receipt.actorId, line: receipt.line, quote: receipt.quote, readAt, signedAt: receipt.at,
  } }));
  mailbox.set("clientVerified", true);
  assert.equal(await wait("clientConfirmed"), true);
}

export async function signFieldDelivery(binding, send, wait) {
  const invite = await wait("clientCopy");
  assert.equal(new URL(invite.origin).hostname, new URL(binding.origin).hostname);
  const url = new URL(invite.path, invite.origin);
  assert.ok(url.origin === invite.origin && url.pathname.startsWith("/client-copy/"));
  let cookie;
  const hit = (path, fields) => new Promise((resolve, reject) => {
    const headers = cookie ? { cookie } : {};
    if (fields) Object.assign(headers, {
      origin: invite.origin, "content-type": "application/x-www-form-urlencoded",
    });
    const req = request(new URL(path, invite.origin), {
      method: fields ? "POST" : "GET", ca: binding.cert, agent: false, headers,
      signal: AbortSignal.timeout(10000),
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8"),
      }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(fields ? new URLSearchParams(fields).toString() : undefined);
  });
  assert.equal((await hit(invite.path)).status, 401);
  const paired = await hit("/pair", { code: invite.code });
  assert.equal(paired.status, 303);
  assert.equal(paired.headers.location, invite.path);
  cookie = paired.headers["set-cookie"][0].split(";")[0];
  assert.equal((await hit("/api/state")).status, 403);
  const copy = await hit(invite.path);
  assert.equal(copy.status, 200);
  assert.ok(copy.body.includes("来源资料 v2"));
  assert.ok(copy.body.includes("收件人 " + escapeHtml(invite.recipient)));
  const firstPart = /<section><h2>正文<[/]h2><ol>([\s\S]*?)<[/]ol><[/]section>/.exec(copy.body)?.[1] || "";
  const lines = [...firstPart.matchAll(/<li><pre>([\s\S]*?)<[/]pre><[/]li>/g)];
  assert.ok(lines[invite.line - 1] && evidence(lines[invite.line - 1][1]), "Mac 打开的指定原文行须包括 09:00 和 09:12");
  const submission = await hit(invite.path, {
    decision: "accept", version: invite.version, part: 0, line: invite.line, reason,
  });
  assert.equal(submission.status, 303);
  assert.equal(submission.headers.location, invite.path);
  const acknowledged = await hit(invite.path);
  assert.equal(acknowledged.status, 200);
  assert.ok(acknowledged.body.includes("<h2>已签收</h2>"));
  await send("clientDone", { version: invite.version, line: invite.line });
  assert.equal(await wait("clientVerified"), true);
  await send("clientConfirmed", true);
  console.log(JSON.stringify({ platform: process.platform, signedSourceRevision: 2, line: invite.line }));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
