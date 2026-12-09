import test from "node:test";
import assert from "node:assert/strict";
import {
  managePublication,
  publicationSummary,
  readPublication,
  servePublication,
} from "../publications.mjs";

const doc = (id, body, files = []) => ({
  id,
  title: "知识库",
  body,
  files,
  created: new Date().toISOString(),
});
function get(path, spaces) {
  const result = {
    headers: {},
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    writeHead(code, h = {}) {
      this.status = code;
      Object.assign(this.headers, h);
    },
    end(body = "") {
      this.body = body;
    },
  };
  servePublication(path, spaces, result);
  return result;
}
test("稳定发布地址的冻结、预览、上线、回滚、撤销及跨空间隔离", () => {
  const a = doc("a", "一稿"),
    b = doc("b", "第二稿", [
      { path: "index.html", text: "<h1>二稿</h1>" },
      { path: "styles/主题.css", text: "h1{color:red}" },
    ]),
    space = { docs: [a, b], publications: [] };
  const key = managePublication(space, "publish.create", { id: a.id });
  const url = "/p/" + key + "/",
    v1 = "/pv/" + key + "/1/",
    v2 = "/pv/" + key + "/2/";
  const edit = (op, params = {}) =>
    managePublication(space, op, { id: key, ...params });
  edit("publish.stage", { doc: "b", expectedRevision: 1 });
  assert.throws(
    () => edit("publish.update", { doc: "a", expectedRevision: 1 }),
    /已经|已变化/,
  );
  assert.match(get(url, [space]).body, /一稿/);
  assert.match(get(v2, [space]).body, /<h1>二稿/);
  assert.match(get(v2, [space]).headers["content-security-policy"], /sandbox/);
  assert.equal(
    get(v2 + "styles/" + encodeURIComponent("主题") + ".css", [space]).headers[
      "content-type"
    ],
    "text/css; charset=utf-8",
  );
  assert.equal(get(v2.slice(0, -1), [space]).headers.location, v2);
  b.files[0].text = "之后编辑了资料";
  assert.match(get(v2, [space]).body, /二稿/);
  assert.throws(() => edit("publish.rollback", { version: 2 }), /待发布版本/);
  edit("publish.promote", { version: 2 });
  assert.match(get(url, [space]).body, /二稿/);
  edit("publish.rollback", { version: 1 });
  assert.match(get(url, [space]).body, /一稿/);
  assert.equal(get(url, []).status, 404);
  assert.equal(get(v1, []).status, 404);
  edit("publish.revoke");
  assert.equal(get(url, [space]).status, 404);
  assert.equal(get(v2, [space]).status, 404);
  edit("publish.rollback", { version: 2 });
  assert.match(get(url, [space]).body, /二稿/);
  const copy = JSON.parse(JSON.stringify(space));
  assert.equal(publicationSummary(copy.publications[0]).current, 2);
  assert.equal(
    "body" in publicationSummary(copy.publications[0]).versions[0],
    false,
  );
  assert.equal(get(v2 + "不存在.js", [space]).status, 404);
});
test("旧快照可原地址读取并原地升级到多版本发布", () => {
  const legacy = {
    id: "installed",
    doc: "old",
    body: "旧版",
    created: "2026-12-01",
    title: "原有页面",
    files: [],
  };
  const space = { docs: [doc("new", "新内容")], publications: [legacy] };
  assert.match(get("/p/installed", [space]).body, /旧版/);
  assert.equal(readPublication(legacy).versions.length, 1);
  managePublication(space, "publish.update", { id: "installed", doc: "new" });
  assert.equal(space.publications[0].id, "installed");
  assert.match(get("/p/installed", [space]).body, /新内容/);
  assert.match(get("/pv/installed/1/", [space]).body, /旧版/);
});
