import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { discoverRunningPreview, runningPreviewCommand } from "../running-preview.mjs";
import { previewFixture } from "./running-preview-fixture.mjs";

test("only the declared loopback port can be registered and its run stays bound to the original thread", async t => {
  const fixture = await previewFixture();
  const unregistered = await previewFixture({ optIn: false });
  t.after(async () => { await Promise.all([fixture.close(), unregistered.close()]); });
  assert.throws(() => discoverRunningPreview(fixture.port, fixture.port), /本机端口/);
  assert.throws(() => discoverRunningPreview("https://example.test/", 0), /本机端口/);
  await assert.rejects(discoverRunningPreview(unregistered.port, 0), /没有声明/);
  const scope = { space: "space-a", channel: "room-a", thread: "thread-a" };
  const messages = [{ id: scope.thread }, { id: "other-thread" }];
  const state = { spaces: [{ id: scope.space, docs: [], channels: [{ id: scope.channel, messages }] }], requests: {} };
  const owner = { id: "owner", local: true, role: "owner", name: "我" };
  function command(op, p, actor = owner, requestId = randomUUID()) {
    return runningPreviewCommand({ getState: () => state, change: action => action(state), actor, op: "runningPreview." + op,
      p: { ...scope, ...p }, requestId, signature: op, hostPort: 0,
      rememberRequest(next, id, signature, result) { next.requests[id] = { signature, result }; } });
  }
  const run = (await command("register", { port: fixture.port })).id;
  assert.equal((await command("status", { id: run })).id.state, "available");
  await assert.rejects(command("status", { id: run, thread: "other-thread" }), /不属于当前话题/);
  await assert.rejects(command("list", {}, { ...owner, local: false }), error => error.httpStatus === 403);
  const observed = { id: run, expected: "甲组单独筛选", actual: "成功显示且表单只提交一次" };
  const request = randomUUID();
  const sent = await command("observe", observed, owner, request);
  assert.equal((await command("observe", observed, owner, request)).id, sent.id);
  assert.equal((await command("observe", observed)).id, sent.id);
  assert.equal(messages.filter(row => row.runningObservation).length, 1);
  const entry = messages.at(-1);
  assert.equal(entry.reply, scope.thread);
  assert.deepEqual(entry.runningObservation, { runId: run, serviceRun: fixture.runId, version: fixture.version,
    address: "http://127.0.0.1:" + fixture.port + "/preview", expected: observed.expected, actual: observed.actual,
    recordedAt: entry.runningObservation.recordedAt, source: scope.thread });

  await fixture.close();
  assert.equal((await command("status", { id: run })).id.state, "offline");
  await assert.rejects(command("observe", { ...observed, actual: "迟到的不同观察" }), /原运行服务已变化/);
  const replacement = await previewFixture({ port: fixture.port, version: "v2" });
  t.after(() => replacement.close());
  assert.equal((await command("status", { id: run })).id.state, "changed");
  await command("stop", { id: run });
  assert.equal((await command("status", { id: run })).id.state, "stopped");
  assert.equal((await command("list", { thread: "other-thread" })).id.length, 0);
});
