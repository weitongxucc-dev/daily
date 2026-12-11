import assert from "node:assert/strict";
import test from "node:test";
import { allowSiteVersion } from "../site-listener.mjs";
import { clientCopy, deliverFinal, manageClientLink } from "../client-receipts.mjs";
import { editLibrary, finalizeLibrary } from "../library.mjs";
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

test("资料库交付从历史定稿冻结正文，拒绝草稿、失效选择和私有来源", () => {
  const doc = { id: "diagnosis", title: "v2 标题", body: "W-17：09:00 至 09:12", revision: 2 };
  const space = { docs: [doc], members: [{ id: "reader", name: "客户" }] };
  const submit = (version, recipient = "reader") => deliverFinal(space, {
    id: doc.id, version, recipient, expiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  const pin = (revision, expectedFinal) => finalizeLibrary(space, { id: "owner", role: "owner", name: "我" },
    { id: doc.id, revision, expectedFinal });
  pin(2, null);
  editLibrary(space, "doc.edit", { id: doc.id, expectedRevision: 2, title: "v3 标题", body: "内部补记" });
  assert.throws(() => submit(3), /定稿已变化/);
  assert.throws(() => submit(2, "missing"), /具名收件人/);
  assert.equal(space.publications, undefined);
  doc.privateOwner = "owner";
  assert.throws(() => submit(2), /公共资料/);
  delete doc.privateOwner;
  const id = submit(2);
  const pub = space.publications[0];
  const first = pub.clientLinks[0];
  assert.deepEqual(pub.versions.map(({ doc, number, sourceRevision, title, body }) =>
    ({ doc, number, sourceRevision, title, body })), [
    { doc: "diagnosis", number: 2, sourceRevision: 2, title: "v2 标题", body: "W-17：09:00 至 09:12" },
  ]);
  assert.equal(submit(2), id);
  assert.equal(space.publications.length, 1);
  assert.ok(first.revokedAt);
  assert.throws(() => allowSiteVersion(space, id, { enabled: true, expectedRevision: pub.revision }), /公共资料/);
  pin(3, 2);
  assert.throws(() => submit(2), /定稿已变化/);
  assert.match(clientCopy(space, pub.clientLinks.at(-1).id, "reader").version.body, /09:00 至 09:12/);
});

test("任务交付使用选中的定稿文档 ID 和原有稿次", () => {
  const second = { id: "delivery-two", title: "诊断", version: 2, task: "task", body: "第二稿",
    files: [{ path: "index.html", text: "<h1>第二稿</h1>" }] };
  const third = { ...second, id: "delivery-three", version: 3, body: "第三稿" };
  const space = { docs: [second, third], tasks: [{ id: "task", channel: "shared" }],
    channels: [{ id: "shared" }], members: [{ id: "reader", name: "客户" }] };
  finalizeLibrary(space, { id: "owner", role: "owner" }, { id: second.id, revision: 2, expectedFinal: null });
  deliverFinal(space, { id: second.id, version: 2, recipient: "reader",
    expiresAt: new Date(Date.now() + 60000).toISOString() });
  const pub = space.publications[0];
  assert.equal(pub.versions[0].doc, second.id);
  assert.equal(pub.versions[0].sourceRevision, 2);
  assert.deepEqual(pub.versions[0].files, second.files);
});
