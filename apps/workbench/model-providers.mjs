import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import vaultBridge from "./provider-vault.cjs";
import { providerNotices as errors } from "./public/agent-turn.js";

const protocol = "openai-chat";
const engine = "openai";
const source = "provider";
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_./:-]{0,119}$/;

export class ProviderError extends Error {
  constructor(code, message = errors[code], status = 400) {
    super(message);
    this.code = code;
    this.httpStatus = status;
  }
}
const reject = (message, status) => { throw new ProviderError("provider_configuration", message, status); };
const owner = actor => actor.local && actor.role === "owner";
const canUse = (provider, actor) => actor && actor.role !== "viewer" &&
  (owner(actor) || provider.access === "members");
const text = (value, max) => typeof value === "string" && value.trim().length <= max && !/[\r\n]/.test(value) ? value.trim() : "";
const safeModel = model => typeof model === "string" && idPattern.test(model);
const usageCount = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

function endpoint(value) {
  let url;
  try { url = new URL(text(value, 500)); } catch { reject("请输入有效的服务地址"); }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
      url.username || url.password || url.search || url.hash)
    reject("服务地址须使用 HTTPS，本机回环可使用 HTTP，地址不能携带凭据、查询参数或片段");
  return url.href.replace(/\/+$/, "");
}

function checkReceipt(code = "ok", fields = {}) {
  return { code, ...(errors[code] && { message: errors[code] }), ...fields, at: new Date().toISOString() };
}

async function send(provider, key, path, { signal, timeout = 12000, body, list = false, connect = false, stream } = {}) {
  const deadline = AbortSignal.timeout(timeout);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    const response = await fetch(provider.endpoint + path, {
      redirect: "manual", signal: combined,
      headers: { ...(key && { authorization: "Bearer " + key }), ...(body && { "content-type": "application/json" }),
        ...(stream && { accept: "text/event-stream, application/json" }) },
      ...(body && { method: "POST", body: JSON.stringify(body) }),
    });
    const status = response.status;
    if (connect) {
      await response.body?.cancel();
      return { status };
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ProviderError([401, 403].includes(status) ? "auth" : [402, 429].includes(status) ? "quota" :
        [408, 504].includes(status) ? "timeout" :
        list && [404, 405, 501].includes(status) ? "listing" : "unavailable");
    }
    if (stream && response.headers.get("content-type")?.toLowerCase().startsWith("text/event-stream"))
      return await stream(response.body);
    const reader = response.body?.getReader();
    if (!reader) throw new ProviderError("invalid");
    const parts = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 4_000_000) { await reader.cancel(); throw new ProviderError("invalid"); }
      parts.push(value);
    }
    try { return JSON.parse(Buffer.concat(parts).toString("utf8")); }
    catch { throw new ProviderError("invalid"); }
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error instanceof ProviderError) throw error;
    throw new ProviderError(deadline.aborted ? "timeout" : "unreachable");
  }
}

const receiptFor = (value, key) => {
  const actual = value?.model;
  const cache = value?.usage?.prompt_tokens_details?.cached_tokens ?? value?.usage?.prompt_cache_hit_tokens;
  const cacheWrite = value?.usage?.prompt_tokens_details?.cache_creation_input_tokens ??
    value?.usage?.cache_creation_input_tokens;
  return { actualModel: safeModel(actual) && !actual.includes(key) ? actual : null,
    input: usageCount(value?.usage?.prompt_tokens), output: usageCount(value?.usage?.completion_tokens),
    ...(usageCount(cache) !== null && { cacheRead: cache }),
    ...(usageCount(cacheWrite) !== null && { cacheWrite }) };
};

async function readChatStream(body, key, onText, onReceipt) {
  if (!body) throw new ProviderError("invalid");
  const reader = body.getReader(), decoder = new TextDecoder();
  let buffer = "", data = [], answer = "", sent = 0, bytes = 0, complete = false;
  let finish = null, receipt = receiptFor({}, key);
  function line(value) {
    if (value) {
      if (value.startsWith("data:")) data.push(value.slice(5).trimStart());
      return;
    }
    if (!data.length) return;
    const payload = data.join("\n");
    data = [];
    if (payload === "[DONE]") { complete = true; return; }
    let event;
    try { event = JSON.parse(payload); }
    catch { throw new ProviderError("invalid"); }
    const reading = receiptFor(event, key);
    if (reading.actualModel) receipt.actualModel = reading.actualModel;
    if (reading.input !== null && reading.output !== null) {
      receipt = { ...reading, actualModel: receipt.actualModel };
      onReceipt?.(receipt);
    }
    if (event?.error || event?.type === "error") throw new ProviderError("unavailable");
    const choice = event?.choices?.find(row => row.index === 0 || row.index === undefined);
    finish = choice?.finish_reason || finish;
    const content = choice?.delta?.content;
    if (typeof content !== "string" || !content) return;
    answer += content;
    if (answer.length > 200000 || answer.includes(key)) throw new ProviderError("invalid");
    // A protected value can straddle chunks. Reveal only the confirmed-safe prefix.
    const waiting = answer.slice(sent);
    let hold = Math.min(waiting.length, key.length - 1);
    while (hold && !key.startsWith(waiting.slice(-hold))) hold--;
    const safe = waiting.slice(0, waiting.length - hold);
    if (safe) { onText?.(safe); sent += safe.length; }
  }
  try {
    while (!complete) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        if (buffer) line(buffer.replace(/\r$/, ""));
        line("");
        break;
      }
      bytes += value.byteLength;
      if (bytes > 4_000_000) throw new ProviderError("invalid");
      buffer += decoder.decode(value, { stream: true });
      let end;
      while (!complete && (end = buffer.indexOf("\n")) >= 0) {
        const row = buffer.slice(0, end).replace(/\r$/, "");
        buffer = buffer.slice(end + 1);
        line(row);
      }
    }
    if (!complete || (finish && !["stop", "length"].includes(finish)) || !answer.trim())
      throw new ProviderError("unavailable");
    if (sent < answer.length) onText?.(answer.slice(sent));
    return { answer, ...receipt };
  } finally { await reader.cancel().catch(() => {}); }
}

async function chat(provider, key, model, prompt, effort, signal, probe = false, callbacks = {}) {
  const deepseek = new URL(provider.endpoint).hostname === "api.deepseek.com";
  let streamed = false;
  const value = await send(provider, key, "/chat/completions", {
    signal, timeout: probe ? 20000 : 120000,
    ...(!probe && { stream: body => {
      streamed = true;
      return readChatStream(body, key, callbacks.onText, callbacks.onReceipt);
    } }),
    body: { model, messages: [{ role: "user", content: prompt }], stream: !probe,
      ...(!probe && { stream_options: { include_usage: true } }),
      ...(probe && { max_tokens: 80 }),
      ...(deepseek && (effort || probe) && { thinking: { type: effort ? "enabled" : "disabled" } }),
      ...(effort && { reasoning_effort: effort }) },
  });
  if (streamed) return value;
  if (value?.error) throw new ProviderError("unavailable");
  const raw = value?.choices?.[0]?.message?.content;
  if (typeof raw !== "string" || !raw.trim() || raw.includes(key) || raw.length > 200000)
    throw new ProviderError("invalid");
  if (!probe) callbacks.onText?.(raw);
  return { answer: raw, ...receiptFor(value, key) };
}

export function modelProviders({ folder, state, change, devices, canExecute, unseal = vaultBridge.vault }) {
  const vaultDir = join(folder, "model-vault");
  const checking = new Set();
  const vaultPath = ref => join(vaultDir, ref + ".dpapi");
  const providerFor = (space, id) => space?.modelProviders?.find(row => row.id === id);
  const findSpace = space => state().spaces.find(row => row.id === space);
  const requireProvider = (space, id) => providerFor(space, id) || reject(errors.removed, 409);
  const available = p => !p.enabled ? errors.disabled :
    !p.credential || !existsSync(vaultPath(p.credential)) ? "请在宿主设置中录入凭据" : "";
  const hasCurrentChecks = p => typeof p.checkGeneration === "string" && p.checkGeneration === p.generation;
  const modelProbe = (p, model) => hasCurrentChecks(p) ? model?.probe : undefined;
  function catalog(space, actor) {
    return (space.modelProviders || []).filter(p => canUse(p, actor)).flatMap(p => {
      const endpoint = URL.parse(p.endpoint), reason = available(p);
      return p.models.map(m => {
        const probe = modelProbe(p, m);
        return {
          providerId: p.id, providerName: p.name, engine, modelId: m.id, displayName: m.name,
          providerHost: endpoint?.host, providerHttps: endpoint?.protocol === "https:", providerAccess: p.access,
          efforts: m.efforts, ...(m.efforts?.length ? { effortCapability: "selectable" } :
            m.effortCapability === "fixed" ? { effortCapability: "fixed" } : {}),
          sourceRevision: p.sourceRevision, verification: !probe ? "untested" : probe.code === "ok" ? "passed" : "failed",
          sources: [source], available: !reason, unavailableReason: reason,
        };
      });
    });
  }
  function projection(space, actor) {
    return owner(actor) ? (space.modelProviders || []).map(provider => {
      const { credential, generation, checkGeneration, ...p } = provider;
      return {
        ...p, hasCredential: Boolean(credential && existsSync(vaultPath(credential))),
        unavailableReason: available(provider),
        checks: hasCurrentChecks(provider) ? p.checks : {},
        models: p.models.map(({ probe, ...model }) => ({ ...model, ...(hasCurrentChecks(provider) && { probe }) })),
      };
    }) : undefined;
  }
  function authorizedProvider(space, actor, id) {
    const p = requireProvider(space, id);
    if (!canUse(p, actor)) reject(errors.revoked, 403);
    return p;
  }
  function match(space, actor, selection) {
    if (!selection || selection.engine !== engine || (selection.source !== undefined && selection.source !== source) ||
        (selection.effort !== undefined && typeof selection.effort !== "string"))
      reject("模型来源或协议已变化，请重新选择", 409);
    const p = authorizedProvider(space, actor, selection.providerId);
    if (p.sourceRevision !== selection.sourceRevision) reject(errors.rotated, 409);
    const reason = available(p);
    if (reason) reject(reason, 409);
    const m = p.models.find(row => row.id === selection.modelId);
    if (!m || (selection.effort && !m.efforts.includes(selection.effort))) reject("模型或推理档位已变化，请重新选择", 409);
    return p;
  }
  function bind(space, actor, selection) {
    const p = match(space, actor, selection);
    return { providerId: p.id, engine, modelId: selection.modelId,
      ...(selection.effort && { effort: selection.effort }), source,
      ...(p.sourceRevision && { sourceRevision: p.sourceRevision }),
      generation: p.generation, actorId: actor.id, deviceId: actor.providerDevice || null };
  }
  function resolve(spaceId, binding) {
    const space = findSpace(spaceId);
    const device = binding.deviceId && devices(spaceId).find(row => row.id === binding.deviceId &&
      row.member === binding.actorId && row.expires > Date.now());
    const role = binding.actorId === "owner" ? "owner" : space?.members?.find(m => m.id === binding.actorId)?.role;
    const room = binding.channel && space?.channels.find(room => room.id === binding.channel);
    if (binding.channel && (!room || (room.team ? !room.team.members.includes(binding.actorId) :
        room.privateOwner && room.privateOwner !== binding.actorId)))
      reject("原对话的模型调用授权已撤销", 403);
    const actor = role && (!binding.deviceId || device) && { role, local: !binding.deviceId && role === "owner" };
    const provider = authorizedProvider(space, actor, binding.providerId);
    if (provider.generation !== binding.generation)
      reject(errors.rotated, 409);
    return match(space, actor, binding);
  }
  async function readKey(provider, signal) {
    try {
      const encrypted = readFileSync(vaultPath(provider.credential), "utf8");
      const key = await unseal("Open", encrypted, signal);
      if (!key || key.length > 1024 || /[\r\n]/.test(key)) throw Error();
      return key;
    } catch {
      if (signal?.aborted) throw signal.reason;
      throw new ProviderError("auth");
    }
  }
  async function run(space, binding, prompt, signal, callbacks) {
    const provider = resolve(space, binding);
    const key = await readKey(provider, signal);
    // Decrypting is asynchronous. Check current authorization again before sending.
    const current = resolve(space, binding);
    signal.throwIfAborted();
    callbacks?.onRequest?.();
    const receipt = await chat(current, key, binding.modelId, prompt, binding.effort, signal, false, callbacks);
    signal.throwIfAborted();
    resolve(space, binding);
    return receipt;
  }
  const discard = ref => { if (ref) rmSync(vaultPath(ref), { force: true }); };

  async function settings(actor, body) {
    if (!owner(actor)) reject("请在宿主电脑的桌面设置管理模型供应商", 403);
    const { space, action, id } = body;
    const current = findSpace(space);
    if (!current) reject("空间不存在", 404);
    if (action === "list") return projection(current, actor);
    if (action === "save") {
      const name = text(body.name, 60), url = endpoint(body.endpoint);
      if (!name || body.protocol !== protocol || !["owner", "members"].includes(body.access)) reject("请完整填写名称、协议和授权范围");
      const old = id ? requireProvider(current, id) : null;
      const duplicate = (current.modelProviders || []).some(p => p.id !== id &&
        (p.name.normalize("NFKC").toLowerCase() === name.normalize("NFKC").toLowerCase() || p.endpoint === url));
      if (duplicate) reject("供应商名称或服务地址已存在，请编辑已有配置");
      const changed = old && old.endpoint !== url;
      const result = change(next => {
        const s = next.spaces.find(row => row.id === space);
        const provider = old ? requireProvider(s, id) : { id: randomUUID(), generation: randomUUID(), enabled: true, models: [], checks: {} };
        Object.assign(provider, { name, endpoint: url, protocol, access: body.access });
        if (changed) Object.assign(provider, { credential: null, generation: randomUUID(), sourceRevision: randomUUID(),
          checks: {}, models: [] });
        if (!old) (s.modelProviders ??= []).push(provider);
        return provider.id;
      });
      if (changed) discard(old.credential);
      return result;
    }
    const provider = requireProvider(current, id);
    const mutate = fn => change(next => fn(requireProvider(next.spaces.find(row => row.id === space), id)));
    if (action === "credential-info") return { generation: provider.generation, endpoint: provider.endpoint, name: provider.name };
    if (action === "credential-store") {
      if (body.generation !== provider.generation) reject("供应商设置已变化，请重新录入", 409);
      if (typeof body.cipher !== "string" || !/^[A-Za-z0-9+/]{32,4096}={0,2}$/.test(body.cipher))
        reject("Windows 凭据保护未返回有效结果");
      const ref = randomUUID();
      const previous = provider.credential;
      mkdirSync(vaultDir, { recursive: true });
      writeFileSync(vaultPath(ref), body.cipher, { flag: "wx", mode: 0o600, flush: true });
      try { mutate(p => Object.assign(p, { credential: ref, generation: randomUUID(), sourceRevision: randomUUID(), checks: {},
        models: p.models.map(({ probe, ...model }) => model) })); }
      catch (e) { discard(ref); throw e; }
      discard(previous);
      return true;
    }
    if (action === "enable") {
      if (typeof body.enabled !== "boolean") reject("请指定供应商启停状态");
      mutate(p => { p.enabled = body.enabled; });
      return true;
    }
    if (action === "remove") {
      change(next => {
        const s = next.spaces.find(row => row.id === space);
        s.modelProviders = s.modelProviders.filter(p => p.id !== id);
      });
      discard(provider.credential);
      return true;
    }
    if (action === "model") {
      if (!safeModel(body.modelId)) reject("模型 ID 无效");
      const name = text(body.displayName, 100) || body.modelId;
      mutate(p => {
        const other = p.models.find(m => m.id === body.modelId);
        if (other) Object.assign(other, { name, manual: true });
        else {
          if (p.models.length >= 100) reject("最多保留 100 个模型");
          p.models.push({ id: body.modelId, name, efforts: [], manual: true });
        }
      });
      return true;
    }
    if (!["connect", "enumerate", "probe"].includes(action)) reject("未知供应商操作");
    const generation = provider.generation;
    const checkId = `${space}:${id}:${generation}:${action}`;
    if (checking.has(checkId)) reject("这项验证仍在进行，请等待结果", 409);
    if (action === "probe") {
      if (!provider.models.some(m => m.id === body.modelId)) reject("请先选择已配置的模型");
      canExecute();
    }
    checking.add(checkId);
    const finish = (receipt, models) => {
      mutate(p => {
        if (p.generation !== generation) reject("供应商设置已变化，请重新验证", 409);
        if (!hasCurrentChecks(p)) {
          p.checks = {};
          p.checkGeneration = generation;
        }
        if (action === "probe") {
          const model = p.models.find(row => row.id === body.modelId);
          if (!model) reject("型号目录已变化，请重新选择型号实测", 409);
          model.probe = receipt;
        }
        p.checks[action] = receipt;
        if (models) {
          const existing = new Map(p.models.map(row => [row.id, row]));
          const byId = new Map(models.map(row => [row.id, row]));
          const manual = p.models.filter(row => row.manual).map(row => ({ ...row,
            efforts: byId.get(row.id)?.efforts ?? row.efforts }));
          const discovered = models.filter(row => !existing.get(row.id)?.manual).map(row => {
            const probe = modelProbe(p, existing.get(row.id));
            return { ...row, ...(probe && { probe }) };
          });
          p.models = [...manual, ...discovered].slice(0, 100);
        }
      });
      return receipt;
    };
    const signal = AbortSignal.timeout(25000);
    try {
      if (action === "connect") {
        const { status } = await send(provider, "", "/models", { signal, connect: true });
        return finish(checkReceipt("reachable", { status }));
      }
      if (available(provider)) reject(available(provider), 409);
      const key = await readKey(provider, signal);
      const latest = requireProvider(findSpace(space), id);
      if (!latest.enabled || latest.generation !== generation) reject("供应商设置已变化，请重新验证", 409);
      if (action === "enumerate") {
        const value = await send(latest, key, "/models", { signal, list: true });
        if (!Array.isArray(value?.data)) throw new ProviderError("listing");
        const official = new URL(latest.endpoint).hostname === "api.deepseek.com";
        const models = [...new Map(value.data.filter(m => safeModel(m?.id) && !m.id.includes(key)).slice(0, 100)
          .map(m => [m.id, { id: m.id, name: text(m.name, 100) && !m.name.includes(key) ? text(m.name, 100) : m.id,
            efforts: official && Array.isArray(m.effort?.supported_levels) ?
              [...new Set(m.effort.supported_levels.filter(level => ["low", "high", "max"].includes(level)))] : [] }])).values()];
        return finish(checkReceipt("ok", { count: models.length }), models);
      }
      const { answer, ...reading } = await chat(latest, key, body.modelId, "Reply with READY.", "", signal, true);
      return finish(checkReceipt("ok", { configuredModel: body.modelId, ...reading }));
    } catch (error) {
      if (error.code === "provider_configuration") throw error;
      return finish(checkReceipt(error instanceof ProviderError ? error.code : "timeout",
        action === "probe" && safeModel(body.modelId) ? { configuredModel: body.modelId } : {}));
    } finally { checking.delete(checkId); }
  }
  return { catalog, projection, bind, resolve, run, settings };
}
