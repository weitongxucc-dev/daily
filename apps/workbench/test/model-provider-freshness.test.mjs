import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { modelProviders } from "../model-providers.mjs";
import { freezeModel, projectModelCatalog, selectionReference } from "../model-selection.mjs";
import { modelDisplay, modelReferenceFor } from "../public/chat-model-picker.js";

test("provider checks, model proofs and accepted requests stay on their credential and address revision", async t => {
  const folder = await mkdtemp(join(tmpdir(), "daily-provider-freshness-"));
  const calls = [];
  const keys = ["fixture-key-A", "fixture-key-B"];
  let anonymousStatus = 401;
  let held;
  const upstream = createServer(async (request, response) => {
    const token = keys.indexOf(request.headers.authorization?.slice(7));
    const readOnly = request.method === "GET";
    const call = { path: request.url, token, method: request.method };
    calls.push(call);
    const json = (status, body) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (!readOnly) {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      call.model = JSON.parse(Buffer.concat(chunks)).model;
    }
    if (token < 0) return json(anonymousStatus, {});
    if (readOnly) {
      if (held) { const hold = held; held = undefined; hold.request(); await hold.release; }
      return json(200, { data: [{ id: "manual" }, { id: "second" }] });
    }
    if (call.model === "second") return json(503, {});
    return json(200, { model: call.model, choices: [{ message: { content: "受控回复" } }] });
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  t.after(async () => {
    upstream.closeAllConnections();
    await new Promise(resolve => upstream.close(resolve));
    await rm(folder, { force: true, recursive: true, maxRetries: 8 });
  });
  const endpoint = "http://127.0.0.1:" + upstream.address().port;
  let data = { spaces: [{ id: "space", channels: [], members: [] }] };
  const space = () => data.spaces[0];
  const actor = { id: "owner", role: "owner", local: true };
  const providers = modelProviders({ folder, state: () => data, change: edit => {
    const next = structuredClone(data), result = edit(next);
    data = next;
    return result;
  }, devices: () => [],
    canExecute() {}, unseal: (_, ciphertext) => keys[ciphertext[0] === "A" ? 0 : 1] });
  const config = { name: "回环供应商", protocol: "openai-chat", access: "owner" };
  const run = (action, fields) => providers.settings(actor, { space: "space", action, ...fields });
  const id = await run("save", { ...config, endpoint });
  const settings = (action, values) => run(action, { id, ...values });
  const details = async () => (await run("list"))[0];
  const catalog = () => projectModelCatalog(providers.catalog(space(), actor));
  const storeKey = async marker => settings("credential-store", {
    generation: (await settings("credential-info")).generation, cipher: marker.repeat(48),
  });

  assert.equal((await settings("connect")).code, "reachable");
  assert.equal((await details()).checks.connect.status, 401);
  assert.equal(calls.at(-1).token, -1);
  anonymousStatus = 503;
  assert.equal((await settings("connect")).code, "reachable");
  assert.equal((await details()).checks.connect.status, 503);
  anonymousStatus = 401;
  await storeKey("A");
  assert.deepEqual((await details()).checks, {});
  await settings("model", { modelId: "manual", displayName: "手填别名" });
  await settings("connect");
  await settings("enumerate");
  assert.equal(catalog()[0].available, true);
  assert.deepEqual(catalog().map(row => row.verification), ["untested", "untested"]);
  assert.equal(catalog()[0].displayName, "手填别名");
  await settings("probe", { modelId: "manual" });
  await settings("probe", { modelId: "second" });
  assert.deepEqual(catalog().map(row => row.verification), ["passed", "failed"]);
  await settings("enumerate");
  assert.deepEqual(catalog().map(row => row.verification), ["passed", "failed"]);

  const oldSelection = modelReferenceFor(catalog()[0]);
  const bind = selection => freezeModel(space(), { id: "assistant", engine: "codex" }, { modelSelection: selection },
    { validate() {}, bind: (s, _, ref) => providers.bind(s, actor, ref) });
  const oldBinding = bind(oldSelection).binding;
  assert.deepEqual(selectionReference(oldBinding), { ...oldSelection, source: "provider" });
  const arrival = Promise.withResolvers(), release = Promise.withResolvers();
  held = { request: arrival.resolve, release: release.promise };
  const sent = settings("enumerate");
  await arrival.promise;
  await storeKey("B");
  release.resolve();
  await assert.rejects(sent, /供应商设置已变化/);
  assert.deepEqual((await details()).checks, {});
  assert.deepEqual(catalog().map(row => row.verification), ["untested", "untested"]);
  assert.match(modelDisplay(catalog(), oldSelection).invalid, /重新选择/);
  const count = calls.length;
  await assert.rejects(providers.run("space", oldBinding, "重试旧消息", new AbortController().signal), /在新消息中重新选择/);
  assert.throws(() => bind(oldSelection), /在新消息中重新选择/);
  assert.equal(calls.length, count);
  await providers.run("space", bind(modelReferenceFor(catalog()[0])).binding, "新消息", new AbortController().signal);
  assert.equal(calls.at(-1).token, 1);

  const beforeMove = modelReferenceFor(catalog()[0]);
  await settings("save", { ...config, endpoint: endpoint + "/new" });
  assert.deepEqual(catalog(), []);
  assert.deepEqual((await details()).checks, {});
  assert.equal((await details()).hasCredential, false);
  await settings("connect");
  assert.deepEqual(calls.at(-1), { path: "/new/models", token: -1, method: "GET" });
  await storeKey("A");
  await settings("enumerate");
  assert.throws(() => bind(beforeMove), /在新消息中重新选择/);
  assert.equal(catalog()[0].displayName, "manual");
  assert.ok(!JSON.stringify(await details()).includes(keys[0]));
  assert.ok(!JSON.stringify(catalog()).includes(keys[1]));
});
