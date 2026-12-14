import { get } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { destinationOwner } from "./privacy.mjs";
import { message } from "./model.mjs";
import { saveMedia } from "./media.mjs";

export const discoveryPath = "/.well-known/daily-running-preview";
const part = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const reserved = /^\/\.well-known(?:\/|$)/;
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function requireValue(value, error) { if (!value) throw Error(error); return value; }
function text(value, label, limit) {
  return requireValue(typeof value === "string" && value.trim().length <= limit && value.trim(), label + "为空或过长。");
}
function portOf(port, hostPort) {
  return requireValue(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== hostPort && port,
    "请输入已开放预览的本机端口（1024–65535）。");
}
function entry(value, origin) {
  requireValue(typeof value === "string" && value.length <= 800 && /^\/(?!\/)/.test(value) &&
    !/[\\%?#\x00-\x20]/.test(value), "服务入口必须是同站点内的路径。");
  const url = new URL(value, origin);
  requireValue(url.origin === origin && !reserved.test(url.pathname), "服务入口不可用。");
  return url.href;
}

export function discoverRunningPreview(port, hostPort) {
  const origin = "http://127.0.0.1:" + portOf(port, hostPort);
  return new Promise((resolve, reject) => {
    const offline = Error("服务已关闭或本机端口不可达。");
    const unsupported = Error("该端口没有声明可预览的 Daily 测试服务。");
    const request = get(origin + discoveryPath, {
      agent: false, signal: AbortSignal.timeout(1400), headers: { accept: "application/json" },
    }, response => {
      if (response.statusCode !== 200 || !/^application\/json(?:\s*;|$)/i.test(response.headers["content-type"] || "")) {
        response.destroy();
        return reject(unsupported);
      }
      const chunks = [];
      let size = 0;
      response.on("data", chunk => {
        size += chunk.length;
        if (size > 4096) { reject(unsupported); response.destroy(); }
        else chunks.push(chunk);
      });
      response.on("error", () => reject(offline));
      response.on("end", () => {
        try {
          const value = JSON.parse(Buffer.concat(chunks));
          requireValue(value?.protocol === 1 && typeof value.runId === "string" && part.test(value.runId) &&
            typeof value.version === "string" && part.test(value.version), unsupported.message);
          resolve({ port, origin, url: entry(value.path, origin), serviceRun: value.runId,
            version: value.version, name: text(value.name, "服务名称", 100) });
        } catch { reject(unsupported); }
      });
    });
    request.on("error", () => reject(offline));
  });
}

function context(state, actor, p) {
  if (!actor.local || actor.role !== "owner")
    throw Object.assign(Error("运行服务仅在宿主电脑的 Daily 桌面预览。"), { httpStatus: 403 });
  const space = requireValue(state.spaces.find(row => row.id === p.space), "工作区已不可用。");
  const room = requireValue(space.channels.find(row => row.id === p.channel), "原会话已不可用。");
  const audience = destinationOwner(space, room.id, actor.id);
  const root = requireValue(typeof p.thread === "string" && room.messages.find(row => row.id === p.thread &&
    !row.reply && !row.withdrawn && !row.deleted && (!row.privateOwner || row.privateOwner === audience)),
  "请选择这条运行服务对应的原话题。");
  return { space, room, root, audience };
}

function view(run) {
  const { id, name, space, channel, thread, url, origin, version, port, serviceRun, startedAt, stoppedAt } = run;
  return { id, name, space, channel, thread, url, origin, version, port, serviceRun, startedAt, stoppedAt };
}
function sameScope(run, scope) {
  return run.space === scope.space.id && run.channel === scope.room.id && run.thread === scope.root.id;
}

async function status(run, hostPort) {
  if (run.stoppedAt) return "stopped";
  try {
    const current = await discoverRunningPreview(run.port, hostPort);
    return current.serviceRun === run.serviceRun && current.version === run.version && current.url === run.url ? "available" : "changed";
  } catch (error) { return /关闭|不可达/.test(error.message) ? "offline" : "changed"; }
}

function snapshotImage(value) {
  if (value == null || value === "") return;
  const match = typeof value === "string" && value.length <= 1_400_000 &&
    /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  const bytes = match && Buffer.from(match[1], "base64");
  requireValue(bytes && bytes.length >= 33 && bytes.length <= 1024 * 1024 && bytes.subarray(0, 8).equals(png) &&
    bytes.toString("ascii", 12, 16) === "IHDR", "请重新截取运行预览窗口的 PNG 图片。");
  return bytes;
}

export async function runningPreviewCommand({ getState, change, rememberRequest, actor, op, p, requestId, signature,
  hostPort, folder }) {
  let scope = context(getState(), actor, p);
  const rows = () => getState().runningPreviews || [];
  const findRun = (data, id, currentScope) => requireValue((data.runningPreviews || []).find(run =>
    run.id === id && sameScope(run, currentScope)), "这条运行服务不属于当前话题。");
  function commit(apply) {
    const result = change(next => {
      const existing = Object.hasOwn(next.requests, requestId) && next.requests[requestId];
      if (existing) {
        requireValue(existing.signature === signature, "请求编号已用于其他操作。");
        return existing.result;
      }
      const value = apply(next, context(next, actor, p));
      rememberRequest(next, requestId, signature, value);
      return value;
    });
    return { id: result, revision: getState().revision };
  }
  if (op === "runningPreview.list")
    return { id: rows().filter(run => sameScope(run, scope)).slice(-20).reverse().map(view) };
  if (op === "runningPreview.register") {
    const service = await discoverRunningPreview(p.port, hostPort);
    return commit((next, currentScope) => {
      const runs = next.runningPreviews ??= [];
      const active = runs.find(run => sameScope(run, currentScope) && !run.stoppedAt && run.url === service.url &&
        run.serviceRun === service.serviceRun && run.version === service.version);
      if (active) return active.id;
      for (const run of runs)
        if (sameScope(run, currentScope) && !run.stoppedAt) run.stoppedAt = new Date().toISOString();
      const id = randomUUID();
      runs.push({ ...service, id, space: currentScope.space.id, channel: currentScope.room.id, thread: currentScope.root.id,
        startedAt: new Date().toISOString() });
      return id;
    });
  }
  const prior = findRun(getState(), p.id, scope);
  if (op === "runningPreview.status") {
    const state = await status(prior, hostPort);
    scope = context(getState(), actor, p);
    const current = findRun(getState(), p.id, scope);
    return { id: { ...view(current), state: current.stoppedAt ? "stopped" : state } };
  }
  if (op === "runningPreview.stop") return commit((next, currentScope) => {
    const run = findRun(next, p.id, currentScope);
    run.stoppedAt ||= new Date().toISOString();
    return run.id;
  });
  requireValue(op === "runningPreview.observe", "未知运行预览操作。");
  const expected = text(p.expected, "预期", 2000), actual = text(p.actual, "实测", 4000);
  const bytes = snapshotImage(p.screenshot);
  const sha = bytes && createHash("sha256").update(bytes).digest("hex");
  function previous({ space, room, root }) {
    return room.messages.find(row => {
      const evidence = row.runningObservation;
      if (row.withdrawn || row.deleted || row.authorId !== actor.id || evidence?.runId !== prior.id ||
          evidence.source !== root.id || evidence.expected !== expected || evidence.actual !== actual) return false;
      const media = evidence.screenshot && space.docs.find(doc => doc.id === evidence.screenshot);
      return sha ? media?.blob?.sha === sha : !evidence.screenshot;
    })?.id;
  }
  const duplicate = previous(scope);
  if (duplicate) return commit((_next, currentScope) => previous(currentScope));
  requireValue(await status(prior, hostPort) === "available", "原运行服务已变化，请重新登记并核对。");
  return commit((next, currentScope) => {
    const existing = previous(currentScope);
    if (existing) return existing;
    const { space, room, root, audience } = currentScope;
    const run = findRun(next, p.id, currentScope);
    requireValue(!run.stoppedAt, "宿主已停止此预览。");
    const recordedAt = new Date().toISOString();
    const evidence = { runId: run.id, serviceRun: run.serviceRun, version: run.version, address: run.url,
      expected, actual, recordedAt, source: root.id };
    const docs = [];
    if (bytes) {
      const media = saveMedia(folder, bytes, "运行预览-" + run.version + ".png");
      const id = randomUUID();
      space.docs.push({ ...media, id, revision: 1, at: recordedAt, createdBy: actor.id,
        ...(audience && { privateOwner: audience }) });
      docs.push(id);
      evidence.screenshot = id;
    }
    return message(room, `运行验收观察 · ${run.name} · ${run.version}\n${run.url}\n预期：${expected}\n实测：${actual}`,
      actor.name, { reply: root.id, authorId: actor.id, docs, runningObservation: evidence }).id;
  });
}
