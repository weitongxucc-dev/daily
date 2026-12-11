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
