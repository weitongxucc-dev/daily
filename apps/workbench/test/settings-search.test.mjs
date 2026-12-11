import assert from "node:assert/strict";
import test from "node:test";
import { matchSettings, settingFields } from "../public/settings-search.js";

const space = { assistants: [{ id: "archive", name: "归档", engine: "local" },
  { id: "research", name: "研究", engine: "codex" }] };
const matches = (role, local, enabled, query) => matchSettings(settingFields({
  actorRole: role, localClient: local, pairingEnabled: enabled,
}, space, false), query);

test("以现有助手与权限构造模型索引，访客可筛选，成员个人字段可按作用范围查找", () => {
  assert.deepEqual(matches("admin", false, true, "默认模型").map(row => row.id), ["research"]);
  assert.deepEqual(matches("viewer", false, true, "模型").map(row => row.action), ["usage.filters"]);
  assert.deepEqual(matches("member", false, true, "个人 关键字").map(row => row.action), ["mail.keywords"]);
  assert.deepEqual(matches("viewer", false, true, "终端字体"), []);
  assert.deepEqual(matches("admin", false, true, "ＦＯＮＴ SIZE").map(row => row.label), ["界面字号"]);
});

test("配对码仅在启用 HTTPS 的宿主定位到签发字段，关闭时定位接入条件", () => {
  assert.deepEqual(matches("owner", true, true, "配对码").map(row => row.target), ['[name="label"]', '[name="member"]']);
  assert.deepEqual(matches("owner", true, false, "配对码").map(row => row.target), ["[data-pairing-requirements]"]);
  assert.deepEqual(matches("admin", false, true, "配对码"), []);
});

test("组网索引显示当前身份可用的邀请字段和连接操作", () => {
  const link = { id: "link-1", peer: "现场空间", execute: true, returns: false, jobs: [] };
  const currentSpace = { ...space, channels: [{ id: "general" }], network: { card: {}, links: [link] } };
  const search = (actorRole, query) => matchSettings(settingFields({ actorRole }, currentSpace, false), query);
  assert.deepEqual(search("admin", "组网邀请").map(row => row.target), ['[name="peer"]']);
  assert.deepEqual(search("admin", "接受邀请").map(row => row.target), ['[name="invitation"]']);
  assert.deepEqual(search("admin", "撤销执行").map(row => row.target), ['[data-act="mesh.revokeExecute"][data-id="link-1"]']);
  assert.deepEqual(search("admin", "撤销回传"), []);
  assert.deepEqual(search("viewer", "组网").map(row => row.target), ['[data-act="mesh.refresh"]']);
  assert.deepEqual(search("member", "撤销执行"), []);
  currentSpace.network.card = null;
  assert.deepEqual(search("admin", "组网邀请"), []);
  link.left = true;
  assert.deepEqual(search("admin", "撤销执行"), []);
});

test("回传审批搜索与受托端的当前授权一致", () => {
  const link = { id: "peer-a", side: "target", peer: "项目现场", accepted: true, execute: true,
    returns: true, jobs: [{ id: "review-1", ticket: "W-17", state: "review" }] };
  const project = { ...space, channels: [], network: { links: [link] } };
  const approvals = () => matchSettings(settingFields({ actorRole: "admin" }, project, false), "批准回传");
  assert.equal(approvals().length, 1);
  link.presence = { online: true, state: "joined", execute: true, returns: false };
  assert.deepEqual(approvals(), []);
  link.presence = { online: true, state: "left" };
  assert.deepEqual(approvals(), []);
});
