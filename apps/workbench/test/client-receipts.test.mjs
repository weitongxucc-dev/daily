import assert from "node:assert/strict";
import test from "node:test";
import { allowSiteVersion } from "../site-listener.mjs";
import { clientCopy, manageClientLink } from "../client-receipts.mjs";
import { managePublication, publicationSummary } from "../publications.mjs";

test("旧发布可定向交付，匿名站点与有效的指定收件人互斥，恢复上线不复活旧链接", () => {
  const doc = { id: "text", title: "交付", body: "第一稿" };
  const space = { members: [{ id: "reader", name: "甲" }], docs: [doc],
    publications: [{ id: "legacy", doc: doc.id, title: doc.title, body: doc.body, created: "2026-01-01" }] };
  const issue = (expectedRevision) => manageClientLink(space, "publish.issueLink", { id: "legacy",
    version: 1, expectedRevision, recipient: "reader", expiresAt: new Date(Date.now() + 60000).toISOString() });
  const id = issue(1), pub = space.publications[0];
  assert.equal(clientCopy(space, id, "reader").version.body, doc.body);
  assert.throws(() => issue(1), /记录已变化/);
  assert.throws(() => clientCopy(space, id, "other"), /没有此稿/);
  assert.equal(publicationSummary(pub).clientLinks, undefined);
  assert.equal(publicationSummary(pub, true).clientLinks[0].id, id);
  const open = () => allowSiteVersion(space, pub.id, { expectedRevision: pub.revision, enabled: true });
  assert.throws(open, /指定收件人/);
  doc.privateOwner = "reader";
  assert.throws(() => clientCopy(space, id, "reader"), /没有此稿/);
  delete doc.privateOwner;
  managePublication(space, "publish.revoke", { id: pub.id });
  managePublication(space, "publish.rollback", { id: pub.id, version: 1 });
  assert.throws(() => clientCopy(space, id, "reader"), /已撤回/);
  open();
  assert.throws(() => issue(pub.revision), /匿名独立站点/);
});
