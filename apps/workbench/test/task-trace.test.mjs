import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { initial } from "../model.mjs";
import { publicSpace } from "../access.mjs";
import { finishTrace, traceEvent, traceResponseCount } from "../task-trace.mjs";
import { until } from "./network-fixture.mjs";

const local = new URL("../.local/", import.meta.url);
const app = new URL("../", import.meta.url);
const secretError = "private-provider-error-marker";
const reasoning = "private-reasoning-marker";

test("投影保留可见任务的时间与子调用关系；降权及材料撤回立即移除详情", () => {
  const space = initial().spaces[0];
  const owner = { id: "owner", role: "owner", local: true };
  const task = { id: "task", channel: space.channels[0].id, epoch: 1, usage: [{
    epoch: 1, requestedModel: "requested", reportedModel: "reported", counts: { input: 15, output: 3, cacheRead: 4 },
  }] };
  space.tasks.push(task);
  const model = traceEvent(task, "model", "模型请求", { metered: true });
  const tool = traceEvent(task, "tool", "工具", { parentId: model, tool: "measure_text", summary: "受控摘要", docId: "missing" });
  traceResponseCount(task, model, 2);
  traceResponseCount(task, model, 1);
  traceResponseCount(task, tool, 3);
  finishTrace(task, tool, "completed");
  const exposed = () => publicSpace(space, owner).tasks[0].trace;
  assert.equal(exposed()[1].parentId, model);
  assert.equal(exposed()[1].docId, undefined);
  assert.deepEqual(exposed()[0].counts, task.usage[0].counts);
  assert.equal(exposed()[0].responseCount, 2);
  assert.equal(exposed()[1].responseCount, undefined);
  assert.equal(task.usage[0].responseCount, undefined);
  const guest = { id: "fixture-guest", role: "viewer", local: false };
  assert.equal(publicSpace(space, guest).tasks[0].trace[1].summary, undefined);
  task.revokedInputs = ["missing"];
  assert.equal(exposed()[1].summary, undefined);
  assert.equal(exposed()[0].reportedModel, undefined);
  assert.equal(exposed()[0].responseCount, undefined);
});

test("源宿主与 Windows 凭据保护经真实本机 HTTP 跑通 MCP、SSE、同请求重试和宿主重启",
  { skip: process.platform !== "win32", timeout: 90000 }, async t => {
    mkdirSync(local, { recursive: true });
    const folder = mkdtempSync(join(fileURLToPath(local), "trace-runtime-"));
    const key = "trace-generated-" + randomUUID();
    const provider = randomUUID(), credential = randomUUID();
    const db = initial(), space = db.spaces[0], assistant = space.assistants.find(bot => bot.engine === "codex");
    const room = space.channels.find(channel => channel.assistantId === assistant.id);
    const selection = { providerId: provider, modelId: "fixture-requested", engine: "openai" };
    const requests = [];
    let mode = "fail", child, base;
    const upstream = http.createServer(async (request, response) => {
      assert.equal(request.url, "/chat/completions");
      assert.equal(request.headers.authorization, "Bearer " + key);
      const body = JSON.parse(await Array.fromAsync(request).then(chunks => Buffer.concat(chunks)));
      requests.push({ tool: body.messages[0].content.includes("Markdown 大纲 · MCP"), model: body.model });
      if (mode === "fail") {
        response.writeHead(503);
        response.end(secretError);
        return;
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      const frame = value => "data: " + JSON.stringify(value) + "\n\n";
      response.write(frame({ model: "fixture-actual", choices: [{ delta: { reasoning_content: reasoning } }] }));
      const answer = JSON.stringify({ delivery: "课堂活动稿", files: [{ path: "课堂活动.md", text: "# 观察记录" }] });
      response.write(frame({ model: "fixture-actual", choices: [{ delta: { content: answer } }] }));
      if (mode === "hold") return;
      response.end(frame({ model: "fixture-actual", choices: [{ finish_reason: "stop" }], usage: {
        prompt_tokens: 20, completion_tokens: 5, prompt_cache_hit_tokens: 3, cache_creation_input_tokens: 2,
      } }) + "data: [DONE]\n\n");
    });
    upstream.listen(0, "127.0.0.1");
    await once(upstream, "listening");
    async function stop() {
      if (!child || child.exitCode !== null || child.signalCode !== null) return;
      const ended = once(child, "exit");
      child.kill();
      await ended;
    }
    t.after(async () => {
      await stop();
      upstream.closeAllConnections();
      await new Promise(resolve => upstream.close(resolve));
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });
    const powershell = join(process.env.SystemRoot || "C:/Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const sealed = execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command",
      "[void](Add-Type -AssemblyName System.Security); " +
      "$bytes = [Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd()); " +
      "[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($bytes,$null,'CurrentUser')))"],
    { input: key, windowsHide: true });
    mkdirSync(join(folder, "model-vault"));
    writeFileSync(join(folder, "model-vault", credential + ".dpapi"), sealed);
    space.modelProviders = [{ id: provider, name: "仅回环供应商", enabled: true, access: "members",
      protocol: "openai-chat", endpoint: "http://127.0.0.1:" + upstream.address().port,
      credential, generation: randomUUID(), models: [{ id: selection.modelId, name: "测试模型", efforts: [] }], checks: {} }];
    writeFileSync(join(folder, "workspace.json"), JSON.stringify(db));

    async function start() {
      const env = Object.fromEntries(["SystemRoot", "WINDIR", "PATH", "PATHEXT", "TEMP", "TMP", "COMSPEC"]
        .map(name => [name, process.env[name]]).filter(([, value]) => value));
      child = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license"], { cwd: app,
        windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: {
          ...env, DAILY_WORKBENCH_DATA: folder, DAILY_WORKBENCH_PORT: "0", DAILY_WORKBENCH_LAN_IP: "",
        } });
      base = await new Promise((resolve, reject) => {
        let output = "", errors = "";
        child.stderr.on("data", chunk => { errors = (errors + chunk).slice(-1000); });
        child.stdout.on("data", chunk => {
          output += chunk;
          const url = output.match(/Daily (http:\/\/127\.0\.0\.1:\d+)/);
          if (url) resolve(url[1]);
        });
        child.once("exit", code => reject(Error("隔离宿主退出 " + code + " · " + errors)));
        child.once("error", reject);
      });
    }
    async function command(op, params, requestId = randomUUID()) {
      const response = await fetch(base + "/api/command", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestId, op, params: { space: space.id, ...params } }),
      });
      const body = await response.json();
      assert.ok(response.ok, body.error);
      return body.id;
    }
    const snapshot = async () => (await (await fetch(base + "/api/state")).json()).spaces[0];
    const taskAt = origin => async () => (await snapshot()).tasks.find(task => task.origin === origin);
    const byKind = (task, kind) => task.trace.filter(row => row.kind === kind);

    await start();
    await command("tool.install", { tool: "markdown-outline" });
    await command("tool.assign", { tool: "markdown-outline", assistant: assistant.id, enabled: true });
    const upload = await fetch(base + "/api/upload?" + new URLSearchParams({
      space: space.id, name: "科学的春天.md", channel: room.id,
    }), { method: "POST", headers: { "content-type": "application/octet-stream" }, body: "# 观察\n\n窗边的嫩芽" });
    assert.equal(upload.status, 201);
    const doc = (await upload.json()).id;
    const prompt = { channel: room.id, text: "请依据附件大纲写课堂活动说明，交付 Markdown 文件。", docs: [doc], modelSelection: selection };
    const firstRequest = randomUUID();
    const origin = await command("message.post", prompt, firstRequest);
    assert.equal(await command("message.post", prompt, firstRequest), origin);
    const failed = await until(taskAt(origin), task => task?.status === "failed");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].tool, true);
    assert.equal(byKind(failed, "model")[0].status, "failed");
    assert.equal(byKind(failed, "model")[0].reportedModel, undefined);
    assert.equal(byKind(failed, "tool")[0].docId, doc);
    assert.equal(byKind(failed, "tool")[0].status, "completed");
    assert.ok(byKind(failed, "tool")[0].finished <= byKind(failed, "model")[0].started);
    assert.ok(!JSON.stringify(failed.trace).includes(secretError));

    mode = "succeed";
    const retryRequest = randomUUID();
    await command("task.resume", { id: failed.id }, retryRequest);
    await command("task.resume", { id: failed.id }, retryRequest);
    const complete = await until(taskAt(origin), task => task?.status === "review");
    const [attempt, retry] = byKind(complete, "model");
    assert.equal(retry.requestedModel, "fixture-requested");
    assert.equal(retry.reportedModel, "fixture-actual");
    assert.equal(attempt.responseCount, undefined);
    assert.equal(retry.responseCount, 1, "one completed direct response across multiple SSE frames");
    assert.match(retry.summary, /本机宿主.*供应商/);
    assert.equal(retry.parentId, attempt.id);
    assert.ok(retry.started <= retry.firstTextAt && retry.firstTextAt <= retry.finished);
    assert.deepEqual(retry.counts, { input: 20, output: 5, cacheRead: 3, cacheWrite: 2 });
    assert.equal(complete.usage.length, 2);
    assert.deepEqual(complete.usage.find(entry => entry.epoch === retry.epoch).counts, retry.counts);
    assert.equal(byKind(complete, "output")[0].docId, complete.versions[0]);
    assert.ok(!JSON.stringify(complete.trace).includes(reasoning));
    assert.equal(requests.length, 2);

    mode = "hold";
    const stalled = await command("task.create", { channel: room.id, assistant: assistant.id,
      docs: [doc], text: "合成等待回执", modelSelection: selection });
    const findTask = async () => (await snapshot()).tasks.find(task => task.id === stalled);
    await until(findTask, task => task?.status === "running" && byKind(task, "model")[0]?.firstTextAt);
    await command("task.note", { id: stalled, text: "后续要求，不引导当前轮。" });
    const queued = await findTask();
    assert.equal(queued.followups.length, 1);
    assert.equal(queued.followups[0].steerEpoch, undefined);
    assert.ok(queued.trace.some(row => row.label === "补充已排入后续轮次"));
    await command("task.pause", { id: stalled });
    const stopped = await until(findTask, task => task?.status === "paused" && task.usage[0]?.status === "interrupted");
    assert.deepEqual(stopped.versions, []);
    assert.equal(byKind(stopped, "model")[0].status, "paused");
    assert.equal(requests.length, 3);

    const crashing = await command("task.create", { channel: room.id, assistant: assistant.id,
      docs: [doc], text: "模型传输中断后核对", modelSelection: selection });
    const findCrash = async () => (await snapshot()).tasks.find(task => task.id === crashing);
    const open = await until(findCrash, task => task?.status === "running" && byKind(task, "model")[0]?.firstTextAt);
    const runningAttempt = byKind(open, "model")[0];
    assert.equal(requests.length, 4);
    const oldIds = complete.trace.map(row => row.id);
    await stop();
    await start();
    const recovered = await findCrash();
    assert.equal(recovered.status, "paused");
    assert.equal(byKind(recovered, "model")[0].status, "paused");
    assert.equal(byKind(recovered, "model")[0].id, runningAttempt.id);
    const restart = recovered.trace.find(row => row.kind === "control" && row.parentId === runningAttempt.id);
    assert.match(restart.result, /未收到模型完成回执/);
    assert.equal(recovered.usage[0].status, "interrupted");
    assert.deepEqual((await taskAt(origin)()).trace.map(row => row.id), oldIds);
    assert.equal((await findTask()).status, "paused");
    assert.equal((await findTask()).followups.length, 1);
    assert.equal(requests.length, 4);
    await command("session.revokeAttachment", { id: complete.id, doc });
    const revoked = await taskAt(origin)();
    assert.ok(revoked.trace.every(row => !row.tool && !row.counts && !row.docId && !row.summary));
    assert.equal(requests.length, 4);
    t.diagnostic(JSON.stringify({ origin, task: complete.id, attempts: [attempt.id, retry.id],
      doc: complete.versions[0], stopped: stalled, crashed: crashing, requests: requests.length }));
  });
