import { readChanges } from "./writing.mjs";
import { runningPreviewCommand } from "./running-preview.mjs";
import { annotationCommand, annotationInput, finishAnnotation } from "./annotations.mjs";
import { fileDeskCommand, workspaceSnapshot } from "./file-desk.mjs";
import http from "node:http";
import net from "node:net";
import defaults from "./local-defaults.cjs";
import { recoverNetworkJobs, spaceNetwork } from "./space-network.mjs";
import { bridgeCommand } from "./bridges.mjs";
import { finishTrace, recoverTrace, traceEvent, traceFirstText, tracePoint, traceResponseCount, traceReviewWrite, traceTaskChange } from "./task-trace.mjs";
import { augmentTask, invokeTool, manageTool, taskTools, toolResultSummary } from "./toolbox.mjs";
import { callReviewTool, connectorCommand, useConnector } from "./mcp-http.mjs";
import { clientCopy, copyPage, deliverFinal, manageClientLink, recordDecision } from "./client-receipts.mjs";
import { allowSiteVersion, siteListener } from "./site-listener.mjs";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  existsSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  constants,
  openSync,
  closeSync,
  lstatSync,
  fstatSync,
  readSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, tmpdir } from "node:os";
import {
  initial,
  runCommand,
  complete,
  conversationReply, suspendSteering,
  advanceFollowup,
  log,
  find,
  makeTask,
  message,
  requestHandoff,
  check,
  id,
  now,
} from "./model.mjs";
import { execute, availability, promptFor } from "./engines.mjs";
import { modelProviders, ProviderError } from "./model-providers.mjs";
import providerVault from "./provider-vault.cjs";
import { projectModelCatalog, runSelectedModel, selectionReference } from "./model-selection.mjs";
import { pumpReviewWrites, reviewWriteCommand, reviewWriteItem, reviewWriteOperations } from "./review-write.mjs";
import { budgetUsed, DiagnosticBudgetStop, reserveDiagnostic, runDiagnostic } from "./diagnostic-provider.mjs";
import { failureNotice, originalReplyFailed } from "./public/agent-turn.js";
import { effectiveFieldActions } from "./public/assistant-profile.js";
import { documentTarget } from "./public/document-target.js";
import {
  importExternalSessions,
  scanExternalSessions,
  scanLocalAgents,
} from "./scanner.mjs";
import {
  startMeasurement,
  updateMeasurement,
  endMeasurement,
  recoverMeasurements,
} from "./usage.mjs";
import {
  checkout,
  checkpoint,
  importRepository,
  inspectTree,
} from "./worktrees.mjs";
import { pairedListener } from "./pairing.mjs";
import { assignmentFor, beginDelegation, delegationReason, reportDelegationBlock, reportDelegatedRun } from "./delegation.mjs";
import { fireSchedule, previewSchedule, queuedRoutineReason, routineQuotaStop } from "./schedules.mjs";
import { maxUpload, mediaName, receiveMedia, saveMedia, streamMedia } from "./media.mjs";
import { identity, authorize, manageSpace, publicSpace } from "./access.mjs";
import {
  synchronizePrivacy,
  scopedSpace,
  authorizeContent,
  destinationOwner,
} from "./privacy.mjs";
import { readDelivery } from "./deliveries.mjs";
import { turnEnvelope, turnOutcome } from "./turn-outcome.mjs";
import {
  managePublication,
  publicationSummary,
  servePublication,
} from "./publications.mjs";
import { workspaceChanges, deliveryChanges } from "./review.mjs";
import { readLibrary, editLibrary, finalizeLibrary, libraryCatalog, reviseDocument } from "./library.mjs";
import { execFileSync } from "node:child_process";
import { addLoopIntake, applyCollectionCards, fdeContext, initializeLoops } from "./fde-loops.mjs";
import {
  exportGraph, graphSnapshot, initializeGraph,
  proposeGraph, queryGraph, traceProcess,
} from "./enterprise-graph.mjs";
import {
  hydrateEvidenceInputs, attachmentReadings, indexReviewWorkbooks, readWorkbook, citeDeliveryParts, usesOriginalEvidence, containsModelAction,
  requireTranscriptRevision, saveRecognizedTranscript, saveTranscript,
} from "./fde-inputs.mjs";
import { transcribeLocally } from "./local-asr.mjs";
import { readUploadPreview } from "./upload-preview.mjs";
import { recordSourceReads } from "./source-records.mjs";
import { advanceTeams, summarizeTeam, checkedResponseTimes } from "./team-runs.mjs";
import { createLicense } from "./license.mjs";
import { turnIslandState, validQuickAnswer } from "./turn-island-state.mjs";
import { userError } from "./public/user-error.js";
import { pendingActions } from "./public/pending-actions.js";

const root = dirname(fileURLToPath(import.meta.url));
const build = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
).version;
const folder = resolve(defaults.data);
const port = defaults.port;
const file = join(folder, "workspace.json");
let state, license, site, pairing, islandDropKey, network;
const clients = new Set();
const running = new Map();
const providers = modelProviders({
  folder, state: () => state, change, devices: space => pairing?.list(space) || [],
  canExecute: () => license.requireExecution(),
});
function modelsForActor(actor) {
  return modelSelectionService || {
    validate() {},
    bind: (space, _actor, ref) => providers.bind(space, actor, ref),
  };
}
const routineRuntime = {
  deviceAllowed: (space, auth) => Boolean(pairing?.list(space.id)
    .some(row => row.id === auth.deviceId && row.member === auth.actorId && row.expires > Date.now())),
  modelsFor: (space, auth) => modelsForActor({
    id: auth.actorId, role: auth.actorId === "owner" ? "owner" : space.members?.find(row => row.id === auth.actorId)?.role,
    local: auth.actorId === "owner" && !auth.deviceId, providerDevice: auth.deviceId,
  }),
};
function recheckProviderRuns() {
  for (const runner of running.values()) {
    if (runner.signal.aborted) continue;
    try {
      if (runner.routine) {
        const [sid, tid] = runner.routine;
        const space = find(state.spaces, sid);
        const reason = queuedRoutineReason(space, find(space.tasks, tid), routineRuntime, { running: true });
        if (reason) throw new ProviderError("provider_configuration", reason, 403);
      }
      if (runner.provider) providers.resolve(...runner.provider);
    }
    catch (error) { runner.abort(error); }
  }
}
let transcription;
function persist(next) {
  next.revision++;
  const temp = file + ".tmp";
  writeFileSync(temp, JSON.stringify(next), {
    encoding: "utf8",
    mode: 0o600,
    flush: true,
  });
  renameSync(temp, file);
  state = next;
  recheckProviderRuns();
  network?.recheck();
  for (const res of clients) res.write("data: " + next.revision + "\n\n");
}
function change(fn) {
  const next = structuredClone(state);
  const result = fn(next);
  for (const s of next.spaces) {
    advanceTeams(s, makeTask);
    synchronizePrivacy(s);
    const prior = state.spaces.find(space => space.id === s.id);
    const previous = new Map(prior?.tasks.map(task => [task.id, task]));
    const revoked = new Set(s.channels.flatMap(room => room.messages)
      .filter(message => message.teamRun?.status === "revoked").map(message => message.id));
    for (const task of s.tasks) traceTaskChange(task, previous.get(task.id), revoked.has(task.teamOrigin));
    const writes = (s.items || []).flatMap(item => item.reviewWrites || []);
    if (writes.length) {
      const earlier = new Map(prior?.items?.flatMap(item => item.reviewWrites || []).map(write => [write.id, write.status]));
      for (const write of writes) {
        if (earlier.get(write.id) === write.status) continue;
        const task = s.tasks.find(task => task.id === write.run);
        if (task) traceReviewWrite(task, write, write.status);
      }
    }
  }
  persist(next);
  return result;
}
function finishRun(sid, tid, epoch, fn) {
  const s = find(state.spaces, sid),
    t = find(s.tasks, tid);
  if (t.status !== "running" || t.epoch !== epoch) return;
  change((next) => {
    const s = find(next.spaces, sid);
    fn(s, find(s.tasks, tid));
  });
}
export function applyFdeResponse(s, t, decision) {
  if (t.reviewId) return ["审查意见已保留，现场采集与图谱变更由负责人确认。"];
  if (t.comparisonOf) return ["对照稿已保留，现场采集卡与图谱提案需在正式会话确认。"];
  const notices = [];
  if (Object.hasOwn(decision, "collect")) {
    try {
      const loop = s.loops.find((entry) => entry.id === t.fde?.loopId);
      check(loop && !t.privateOwner, "请在共享问题闭环中派发采集卡");
      check(effectiveFieldActions(s, t).includes("collect"), "此助手没有派发现场采集卡的权限");
      const cards = applyCollectionCards(loop, decision.collect, t.id);
      if (cards.length) notices.push("已派发 " + cards.length + " 张现场采集卡。");
    } catch (error) {
      notices.push("采集卡未建立 · " + error.message);
    }
  }
  if (Object.hasOwn(decision, "graphProposals")) {
    try {
      check(!t.privateOwner, "请在共享会话中提交企业图谱提案");
      check(effectiveFieldActions(s, t).includes("propose"), "此助手没有提交企业图谱提案的权限");
      const proposals = proposeGraph(s, decision.graphProposals, {
        sourceRunId: t.id, ...(t.fde ? { loopId: t.fde.loopId } : {}),
      });
      if (proposals.length) notices.push("已提交 " + proposals.length + " 项图谱提案，等待确认。");
    } catch (error) {
      notices.push("图谱提案未建立 · " + error.message);
    }
  }
  return notices;
}

async function run(sid, tid, pendingItem, reviewId) {
  const controller = new AbortController();
  let epoch;
  try {
    const s = find(state.spaces, sid);
    tid = change((next) => {
      const space = find(next.spaces, sid);
      const t = pendingItem ? beginDelegation(space, find(space.items, pendingItem), makeTask, reviewId) : find(space.tasks, tid);
      const routineBlock = queuedRoutineReason(space, t, routineRuntime);
      if (routineBlock) {
        t.status = "failed";
        log(t, routineBlock, "error");
        if (space.channels.some(row => row.id === t.channel) && space.assistants.some(row => row.id === t.assistant))
          conversationReply(space, t, routineBlock, "failed");
        return t.id;
      }
      epoch = ++t.epoch;
      t.status = "running";
      if (t.conversationWork || t.teamOrigin) conversationReply(space, t, "正在等待回答", "running");
      if (t.budgetStop) delete t.budgetStop;
      log(t, "宿主已开始执行 · " + (t.modelBinding?.engine || t.engine), "event", epoch);
      return t.id;
    });
    if (epoch === undefined) return;
    running.set(tid, controller);
    const t = structuredClone(find(find(state.spaces, sid).tasks, tid));
    if (t.scheduleGrant) controller.routine = [sid, tid];
    if (t.modelBinding) {
      controller.provider = [sid, t.modelBinding];
      providers.resolve(...controller.provider);
      Object.assign(t, { engine: t.modelBinding.engine, model: t.modelBinding.modelId, effort: t.modelBinding.effort || "" });
    }
    const annotation = t.annotationReview && annotationInput(s, t);
    if (annotation) t.annotationInput = { note: annotation.row.note, quote: annotation.quote,
      ...(annotation.row.htmlAnchor && { parts: annotation.row.htmlAnchor.parts }) };
    if (t.reviewId || t.chatAttachments) {
      const indexed = await indexReviewWorkbooks(folder, s, t, controller.signal);
      if (indexed.length) finishRun(sid, tid, epoch, (space, current) => {
        for (const { id, body, original } of indexed) Object.assign(find(current.inputs, id), { body, original });
        recordSourceReads(space, current, indexed);
      });
    }
    const loop = s.loops?.find((loop) => loop.id === t.fde?.loopId);
    const readings = attachmentReadings(s, t);
    const originalsOnly = usesOriginalEvidence(t);
    if (!originalsOnly && loop && !t.delegatedItem && !loop.deletedAt && !t.comparisonOf && !t.fde.diagnosis.diagnosisVersion) {
      const latest = fdeContext(s, loop);
      t.fde = latest.context;
      const known = new Set(t.inputs.map((d) => d.id));
      for (const id of latest.docIds) {
        if (known.has(id)) continue;
        const { title, body, files = [] } = find(s.docs, id);
        t.inputs.push({ id, title, body, files });
      }
    }
    if (controller.signal.aborted || find(find(state.spaces, sid).tasks, tid).epoch !== epoch) return;
    const permitted = effectiveFieldActions(s, t);
    t.collectionAllowed = !t.privateOwner && !t.comparisonOf && permitted.includes("collect");
    t.graphProposalsAllowed = !t.privateOwner && !t.comparisonOf && permitted.includes("propose");
    async function withTool(label, details, invoke, describe) {
      controller.signal.throwIfAborted();
      let step;
      finishRun(sid, tid, epoch, (_, current) => { step = traceEvent(current, "tool", label, details); });
      controller.signal.throwIfAborted();
      if (!step) throw Error("本轮执行已结束");
      try {
        const result = await invoke();
        controller.signal.throwIfAborted();
        finishRun(sid, tid, epoch, (_, current) => {
          finishTrace(current, step, "completed", { result: describe?.(result) || "已收到工具结果并用于本轮输入" });
        });
        return result;
      } catch (error) {
        finishRun(sid, tid, epoch, (_, current) => {
          finishTrace(current, step, controller.signal.aborted ? "canceled" : "failed",
            { result: "工具结果未用于本轮" });
        });
        throw error;
      }
    }
    if (!t.diagnostic && !originalsOnly && !t.writing && !annotation) {
      await augmentTask(t, controller.signal, (tool, invoke) => {
        const allowed = () => taskTools(find(state.spaces, sid), t.assistant).includes(tool.id);
        if (!allowed()) throw Error("资料工具授权已撤回");
        return withTool("宿主预读 · " + tool.name, {
          tool: tool.method, summary: "宿主使用本轮已授权的附件文本，先读取再发送给执行引擎。",
          ...(t.inputs.length === 1 && { docId: t.inputs[0].id }),
        }, async () => {
          const result = await invoke();
          if (!allowed()) throw Error("资料工具授权已撤回");
          return result;
        }, result => toolResultSummary(tool.id, result));
      });
    }
    const evidenceBot = s.assistants.some((a) => a.id === t.assistant && a.marketRole === "fde-evidence");
    if ((originalsOnly || loop || evidenceBot || t.delegatedItem) && t.engine !== "local")
      await hydrateEvidenceInputs(folder, s, t, controller.signal, input =>
        finishRun(sid, tid, epoch, (space, current) => recordSourceReads(space, current, [input])));
    if (!executionAvailable()) return;
    const current = find(find(state.spaces, sid).tasks, tid);
    if (current.status !== "running" || current.epoch !== epoch) return;
    const cwd = checkout(folder, sid, t);
    // Revisions and the old Git checkout can contain quotes from a revoked input.
    // Keep the archived delivery for its readers; never feed it to a new run.
    const restricted = Boolean(t.writing || annotation || t.schedule) || originalsOnly || Boolean(t.teamOrigin) || Boolean(t.revokedInputs?.length);
    const prior = !t.revokedInputs?.length && t.versions.length ? find(s.docs, t.versions.at(-1)) : null;
    const previous = prior
      ? prior.body +
        (prior.files?.length ? "\n" + JSON.stringify(prior.files) : "")
      : "";
    let lines = 0,
      pending = [],
      flushTimer;
    function flush() {
      const batch = pending;
      pending = [];
      if (batch.length)
        finishRun(sid, tid, epoch, (_, current) => {
          for (const entry of batch) log(current, entry, "engine", epoch);
        });
    }
    function report(entry) {
      if (lines >= 60 && !entry.includes("完成本轮")) return;
      lines++;
      pending.push(entry);
      if (!flushTimer)
        flushTimer = setTimeout(() => {
          flushTimer = null;
          flush();
        }, 400);
    }
    if (!executionAvailable()) return;
    const freshDirectory = restricted ? mkdtempSync(join(tmpdir(), "daily-reauthorized-")) : null;
    if (restricted) t.repository = null;
    // Ephemeral preview for local readers only. Durable state contains final deliveries only.
    let previewTimer, firstTextAt, modelTraceId, observedText = false, partial = "";
    function onText(chunk, reset) {
      if (!observedText && modelTraceId && !controller.signal.aborted && chunk?.trim()) {
        observedText = true;
        const received = new Date().toISOString();
        finishRun(sid, tid, epoch, (_, current) => traceFirstText(current, modelTraceId, received));
      }
      if (controller.signal.aborted || t.writing || annotation || originalsOnly || t.diagnostic || t.fde || t.delegatedItem || t.revokedInputs?.length) return;
      if (reset) { partial = ""; firstTextAt = undefined; }
      if (partial.length < 200000) partial += chunk;
      if (!previewTimer) previewTimer = setTimeout(() => {
        previewTimer = null;
        if (controller.signal.aborted || running.get(tid) !== controller) return;
        // Questions, handoffs and multi-file envelopes must not flash as raw JSON.
        const plain = partial.trimStart();
        controller.answer = !plain || /^(?:[{\x60<]|\[\s*(?:$|[{"\[]))/.test(plain) ? "" : partial.slice(0,200000);
        if (controller.answer) firstTextAt ??= new Date().toISOString();
        for (const res of clients) if (res.localPreview && !res.writableNeedDrain)
          res.write("event: answer\ndata: update\n\n");
      }, 90);
    }
    const nativeTools = new Map();
    function onTool(call) {
      if (controller.signal.aborted) return;
      finishRun(sid, tid, epoch, (_, current) => {
        const known = nativeTools.get(call.id);
        if (call.phase === "started" && !known) {
          nativeTools.set(call.id, traceEvent(current, "tool", "引擎请求 · 已授权只读工具", {
            tool: call.name, parentId: modelTraceId,
          }));
        } else if (known && call.phase !== "started") {
          finishTrace(current, known, call.phase, {
            result: call.phase === "completed" ? "引擎收到工具结果" : "工具未返回可用结果",
          });
        }
      });
    }
    let body, actualModel, budgetStopped = false,
      measured = false,
      engineCompleted = false;
    const rates = find(state.spaces, sid).usageRates || [];
    function metering(f) {
      return change((next) => f(find(find(next.spaces, sid).tasks, tid)));
    }
    function onRequest() {
      const reason = queuedRoutineReason(find(state.spaces, sid), t, routineRuntime);
      if (reason) throw new ProviderError("provider_configuration", reason, 403);
      if (measured || t.engine === "local") return;
      finishRun(sid, tid, epoch, (_, current) => {
        startMeasurement(current, rates);
        measured = true;
        const retry = current.trace?.findLast(row => row.epoch === epoch && row.kind === "wait" && row.parentId);
        modelTraceId = traceEvent(current, "model", t.modelSelection ? "模型请求" : "引擎开始本轮", {
          metered: true,
          summary: (t.modelBinding ? "本机宿主 → 已选供应商" :
            t.modelSelection || t.diagnostic ? "本机宿主 → 已选模型服务" : "本机宿主 → 本机引擎") +
            (t.teamOrigin ? "。仅使用分工授权的资料及上游交稿，不能访问工作区或图谱。" :
             annotation ? "。仅使用这条批注获准的内容。" :
             originalsOnly ? "。仅核对本轮授权的原件，不开放工作区和图谱。" :
             t.modelBinding ? "。按本轮授权发送内容，模型无本机工具权限。" :
             "。已实际调用的授权工具在下方记录。"),
          ...(retry && { parentId: retry.parentId }),
          ...(t.modelBinding && { providerId: t.modelBinding.providerId, providerGeneration: t.modelBinding.generation }),
        });
      });
    }
    try {
      if (t.diagnostic && budgetUsed(t) >= t.diagnostic.maxTokens)
        throw new DiagnosticBudgetStop("预算停止 · 本次审查累计 token 已用完或已预留。");
      if (annotation) annotationInput(find(state.spaces, sid), current);
      if (!originalsOnly && t.mcpBinding) {
        const receipt = await withTool("宿主预读 · 审查 MCP", { summary: "宿主按审查授权执行已注册的只读工具。" },
          () => callReviewTool(t, () => find(state.spaces, sid), controller.signal));
        controller.signal.throwIfAborted();
        finishRun(sid, tid, epoch, (_, current) => {
          (current.mcpReceipts ??= []).push(receipt);
          log(current, "已调用 MCP · " + receipt.name, "event", epoch);
        });
        const scope = receipt.ticket ? " · 查询工单 " + receipt.ticket + "（仅对该工单有效，跨工单只供对比，禁止当作本单证据）" : "";
        t.inputs.push({ title: receipt.name + " · MCP 回执" + scope, body: receipt.text });
      }
      if (t.modelBinding) {
        const record = receipt => {
          actualModel = receipt.actualModel;
          metering(current => updateMeasurement(current, epoch, {
            model: actualModel || "", input: receipt.input, output: receipt.output,
            cacheRead: receipt.cacheRead, cacheWrite: receipt.cacheWrite,
            fromResponse: Boolean(actualModel),
          }, rates));
        };
        const receipt = await providers.run(sid, t.modelBinding, promptFor(t, previous), controller.signal,
          { onText, onReceipt: record, onRequest });
        record(receipt);
        // One successful direct completion, regardless of how many SSE deltas arrived.
        finishRun(sid, tid, epoch, (_, current) => traceResponseCount(current, modelTraceId, 1));
        body = receipt.answer;
      } else body = t.diagnostic ? await runDiagnostic(t, previous, controller.signal,
        (input) => {
          const limit = metering(current => reserveDiagnostic(current, epoch, input));
          onRequest();
          return limit;
        },
        (reading) => metering((current) => {
          Object.assign(current.diagnosticRuns.find((r) => r.epoch === epoch), reading);
          updateMeasurement(current, epoch, { ...reading, fromResponse: true }, rates);
        })) : t.modelSelection ? await runSelectedModel(modelSelectionService, find(state.spaces, sid), t, {
          previous, signal: controller.signal, onText, onRequest,
          measure: reading => metering(current => updateMeasurement(current, epoch, reading, rates)),
        }) : await execute(
        t,
        previous,
        freshDirectory || cwd,
        controller.signal,
        report,
        (steer) => {
          controller.steer = steer;
          setImmediate(pump);
        },
        (reading) => metering(current => {
          updateMeasurement(current, epoch, reading, rates);
          traceResponseCount(current, modelTraceId, reading.responseCount);
        }),
        t.delegatedItem || t.channelRole || restricted ? null : graphSnapshot(s),
        onText, onRequest, onTool,
      );
      controller.signal.throwIfAborted();
      if (!observedText && modelTraceId && typeof body === "string" && body.trim())
        finishRun(sid, tid, epoch, (_, current) => traceFirstText(current, modelTraceId, new Date().toISOString()));
      if (originalsOnly && t.engine !== "local" && containsModelAction(readDelivery(body).body)) throw Error(originalReplyFailed);
      engineCompleted = true;
      controller.steer = null;
      await controller.sending;
    } catch (error) {
      budgetStopped = error instanceof DiagnosticBudgetStop;
      if (budgetStopped) metering((current) => {
        if (!current.diagnosticRuns?.some((run) => run.epoch === epoch)) {
          // Budget rejected the prompt before completion. Record the zero-use
          // receipt without scheduling a model request or reporting a response.
          if (!current.usage?.some(row => row.epoch === epoch)) startMeasurement(current, rates);
          updateMeasurement(current, epoch, { model: t.model, input: 0, output: 0 }, rates);
          endMeasurement(current, epoch, "interrupted");
        }
      });
      throw error;
    } finally {
      clearTimeout(previewTimer);
      delete controller.answer;
      if (measured) metering(current => {
        const interrupted = budgetStopped || controller.signal.aborted;
        endMeasurement(current, epoch, engineCompleted ? "completed" : interrupted ? "interrupted" : "failed");
        finishTrace(current, modelTraceId, engineCompleted ? "completed" : interrupted ? "paused" : "failed");
        for (const id of nativeTools.values())
          finishTrace(current, id, interrupted ? "paused" : "failed", { result: "未收到工具完成回执" });
      });
      if (freshDirectory) rmSync(freshDirectory, { recursive: true, force: true, maxRetries: 3 });
      clearTimeout(flushTimer);
      flush();
    }
    if (!executionAvailable()) return;
    controller.signal.throwIfAborted();
    if (annotation) {
      finishRun(sid, tid, epoch, (space, task) => {
        finishAnnotation(space, task, body);
        if (!task.annotationStale) tracePoint(task, "output", "批注反馈已记录", { parentId: modelTraceId });
      });
      return;
    }
    const usedModel = { model: t.modelBinding ? actualModel || "" : t.modelSelection?.modelId || t.model || "", effort: t.effort || "",
      ...(t.modelSelection && { configuredModel: t.modelSelection.modelId, providerId: t.modelSelection.providerId }) };
    const changes = t.writing && readChanges(t.writing,body);
    if (changes) body = changes.length ? "有 "+changes.length+" 条修改建议，原文未变。" : "这一段没有需要改动的句子。";
    const modelAnswer = !t.diagnostic && t.engine !== "local";
    const decision = modelAnswer ? turnEnvelope(body) : null;
    const classified = modelAnswer && turnOutcome(t, body, decision);
    const outcome = classified && (!originalsOnly || classified.kind === "clarification")
      ? classified : { kind: "delivery", text: body };
    const issuedInputs = t.inputs;
    finishRun(sid, tid, epoch, (s, t) => {
      suspendSteering(t);
      if (outcome.kind === "handoff") {
        requestHandoff(s, t, outcome.text);
        return;
      }
      if (outcome.kind === "clarification") {
        const original = find(s.channels, t.channel).messages.find(row => row.id === t.origin);
        t.question = {
          id: id(),
          text: outcome.text, options: outcome.options,
          ...(original?.authorId && { assignee: original.authorId }),
        };
        t.status = "waiting";
        if (t.conversationWork || t.teamOrigin) conversationReply(s, t, outcome.text, "clarification");
        log(t, t.question.text, "question");
        reportDelegatedRun(s, t, "需要补充信息 · " + t.question.text);
        return;
      }
      let actionText = "";
      if (!t.schedule && !originalsOnly && decision && (Object.hasOwn(decision, "collect") || Object.hasOwn(decision, "graphProposals"))) {
        const notices = applyFdeResponse(s, t, decision);
        for (const note of notices) log(t, note);
        actionText = notices.join("\n") || "本轮没有新增采集卡或图谱提案。";
      }
      if (!actionText && outcome.kind === "answer" && !t.teamOrigin) {
        conversationReply(s, t, outcome.text, "answer");
        t.status = "ready";
        tracePoint(t, "output", "已在原消息回复", { parentId: modelTraceId });
        log(t, "已回复");
        advanceFollowup(t);
        return;
      }
      const delivery =
        t.diagnostic || t.engine === "local" ? { body, files: [] }
          : actionText ? readDelivery(JSON.stringify({
              delivery: [decision.delivery, actionText].filter((text) => typeof text === "string" && text).join("\n\n"),
              files: decision.files ?? [], primaryFile: decision.primaryFile,
            })) : readDelivery(outcome.text);
      const sources = t.chatAttachments ? citeDeliveryParts(delivery, issuedInputs) : null;
      const responseChecks = t.teamOrigin && sources ? checkedResponseTimes(issuedInputs, sources.citations) : [];
      if (responseChecks.length) delivery.body = "### 表格核算\n\n" +
        responseChecks.map(c => c.text).join("\n") + "\n\n" + delivery.body;
      if (t.teamStep==="summary") delivery.body = summarizeTeam(s,t,delivery.body);
      if (readings.some(row => row.pending)) {
        delivery.body = "本稿未核对录音。请打开录音，选择本地转写或添加时间戳转录，再回到本轮继续核对。\n\n" + delivery.body;
      }
      const commit = checkpoint(
        cwd,
        t.id,
        t.versions.length + 1,
        delivery.body,
        delivery.files,
      );
      complete(s, t, delivery.body, delivery.files, readings);
      tracePoint(t, "output", "交付版本已保存", { docId: t.versions.at(-1), parentId: modelTraceId });
      Object.assign(find(s.docs, t.versions.at(-1)), { commit, runEpoch: epoch, ...usedModel,
        ...(delivery.primaryFile && { primaryFile: delivery.primaryFile }),
        ...(firstTextAt && { firstTextAt }),
        ...(changes && {changes}),
        ...(responseChecks.length && { responseChecks }),
        ...(sources?.citations.length && { citations: sources.citations }) });
      if (t.diagnostic) Object.assign(find(s.docs, t.versions.at(-1)), {
        diagnostic: { ...t.diagnostic }, measurement: { ...t.diagnosticRuns.find((r) => r.epoch === epoch) }
      });
      advanceFollowup(t);
    });
  } catch (e) {
    if (!tid) {
      change((next) => {
        const space = find(next.spaces, sid), item = find(space.items, pendingItem);
        const reason = "开工失败，请核对助手配置后重新委派";
        const d = assignmentFor(item, reviewId);
        d.state = "failed";
        reportDelegationBlock(space, item, reason, d);
      });
      return;
    }
    finishRun(sid, tid, epoch, (s, t) => {
      const stopped = e instanceof DiagnosticBudgetStop;
      let notice = stopped || e instanceof ProviderError || (t.diagnostic && /^诊断/.test(e.message)) ? e.message : failureNotice(e.message);
      if (t.annotationReview) {
        try { annotationInput(s, t); }
        catch { t.annotationStale = true; }
        notice = t.annotationStale ? "原文或授权已变化，批注未执行。" : "批注未收到可定位的反馈，可回原文重试。";
      }
      suspendSteering(t);
      t.status = stopped ? "paused" : "failed";
      tracePoint(t, "error", stopped ? "达到审查预算" : "本轮未完成", {
        status: stopped ? "paused" : "failed",
        result: stopped ? "已达到审查预算上限。" : failureNotice(e.message),
      });
      if (stopped) t.budgetStop = notice;
      if (t.scheduleGrant && e instanceof ProviderError && e.code === "quota")
        routineQuotaStop(s, t, "模型供应商额度不足，自动化已暂停。确认额度后请编辑并重新授权。");
      if (!t.delegatedItem && t.origin && !t.diagnostic) {
        if (t.conversationWork || t.teamOrigin) conversationReply(s, t, notice, "failed");
        else message(find(s.channels, t.channel), notice, "Daily", { reply: t.origin, relatedTask: t.id });
      }
      reportDelegatedRun(s, t, notice);
      log(t, notice, stopped ? "event" : "error");
    });
  } finally {
    running.delete(tid);
    setImmediate(pump);
  }
}
function executionAvailable() {
  if (license.status().canExecute) return true;
  const isRunning = (task) => task.status === "running" && running.has(task.id);
  if (running.size && state.spaces.some((s) => s.tasks.some(isRunning))) {
    change((next) => {
      for (const s of next.spaces)
        for (const t of s.tasks)
          if (isRunning(t)) {
            t.status = "paused";
            t.epoch++;
            log(t, "授权失效，已暂停执行。续期后可继续此会话。");
          }
    });
  }
  for (const runner of running.values()) runner.abort();
  return false;
}
function steeringEpoch(task) {
  const runner = running.get(task.id);
  return task.status === "running" && !task.teamOrigin && !task.annotationReview && !runner?.signal.aborted &&
    !runner?.sending && typeof runner?.steer === "function" ? task.epoch : undefined;
}
function pump() {
  const canExecute = executionAvailable();
  pumpReviewWrites({ folder, state, change, canExecute });
  if (!canExecute) return;
  for (const s of state.spaces)
    for (const t of s.tasks) {
      if (running.has(t.id) && t.status !== "running")
        running.get(t.id).abort();
      const runner = running.get(t.id);
      if (t.status === "running" && runner?.steer && !runner.sending) {
        const item = t.followups?.find((row) => row.steerEpoch === t.epoch);
        if (item) {
          const epoch = t.epoch;
          const update = (f) =>
            finishRun(s.id, t.id, epoch, (_, current) => {
              const row = current.followups.find((q) => q.id === item.id);
              if (row) f(current, row);
            });
          update((_, row) => {
            row.sendingEpoch = epoch;
          });
          runner.sending = runner
            .steer(item.text)
            .then(
              () => {
                update((current, row) => {
                  current.followups = current.followups.filter(
                    (q) => q.id !== row.id,
                  );
                  current.notes.push(row.text);
                  log(current, row.text, "user");
                  current.steerReceipt = { epoch, id: row.id, status: "accepted" };
                  log(current, "Codex 已在同一轮接收补充要求");
                  tracePoint(current, "control", "Codex 已接收本轮引导");
                });
              },
              (error) => {
                update((current, row) => {
                  delete row.sendingEpoch;
                  delete row.steerEpoch;
                  if (!error.rejectedByEngine) {
                    row.steerUncertain = true;
                    row.receiptEpoch = epoch;
                  }
                  current.steerReceipt = { epoch, id: row.id, status: row.steerUncertain ? "unknown" : "queued" };
                  log(current, row.steerUncertain ? "本轮引导接收情况未知，等待你决定" :
                    "引擎未接收引导，已排在下一轮");
                  tracePoint(current, "control", row.steerUncertain ? "引导接收情况未知，等待确认" : "引擎未接收引导，已保留至队列");
                });
              },
            )
            .finally(() => {
              runner.sending = null;
              setImmediate(pump);
            });
        }
      }
    }
  const pending = [];
  for (const s of state.spaces) {
    for (const item of s.items || []) {
      for (const d of [item.delegation, ...(item.reviews || [])]) {
        if (d?.state !== "pending") continue;
        const reason = delegationReason(s, item, d);
        if (!reason) pending.push({ sid: s.id, item: item.id, reviewId: d.id, created: d.created, priority: 0 });
        else if (reason !== d.reason) change((next) => {
          const space = find(next.spaces, s.id), current = find(space.items, item.id);
          reportDelegationBlock(space, current, reason, assignmentFor(current, d.id));
        });
      }
    }
  }
  if (running.size >= 2) return;
  const queue = state.spaces.flatMap((s) =>
    s.tasks
      .filter((t) => t.status === "queued" && !running.has(t.id))
      .map((t) => ({ sid: s.id, tid: t.id, created: t.created, priority: t.priority || 0 })),
  );
  queue.push(...pending);
  queue.sort((a, b) => b.priority - a.priority || a.created.localeCompare(b.created));
  for (const job of queue.slice(0, 2 - running.size)) void run(job.sid, job.tid, job.item, job.reviewId);
}
function tick() {
  network?.pump();
  if (!license.status().canExecute) return pump();
  const time = Date.now();
  if (
    state.spaces.some((s) => s.schedules.some((j) => j.active && j.at <= time))
  )
    change((next) => {
      for (const s of next.spaces)
        for (const j of s.schedules)
          if (j.active && j.at <= time) {
            fireSchedule(s, j, makeTask, { time, runtime: routineRuntime, post: message });
          }
    });
  pump();
}
const assets = new Map([
  ["/", ["index.html", "text/html"]],
  ["/daily.svg", ["daily.svg", "image/svg+xml"]],
  ["/model-icons/LICENSE-LobeHub.txt", ["model-icons/LICENSE-LobeHub.txt", "text/plain"]],
  ...["anthropic", "claude", "claudecode", "codex", "deepseek", "gemini", "geminicli", "google", "kimi",
    "openai", "openrouter", "opencode", "qwen"].map(name => ["/model-icons/" + name + ".svg",
    ["model-icons/" + name + ".svg", "image/svg+xml"]]),
  ["/island.html", ["island.html", "text/html"]],
  ...[
    "island.js",
    "user-error.js",
    "document-identity.js",
    "workspace-search.js",
    "settings-search.js",
    "session-study.js",
    "agent-turn.js",
    "chat-activity.js",
    "chat-trace.js",
    "trace-panel.js",
    "trace-panel.css",
    "chat-scroll.js",
    "web-read-task-ui.js",
    "running-preview-ui.js",
    "running-preview.css",
    "pinned-export.js",
    "web-source-pane.js",
    "web-source-pane.css",
    "web-source.js",
    "notepad-check.js",
    "web-source-ui.js",
    "web-sources.css",
    "message-tools.js",
    "conversation.css",
    "chat-model-picker.css",
    "chat-model-picker.js",
    "model-identity.js",
    "first-routine.js",
    "pending-actions.js",
    "space-switcher.css",
    "space-switcher.js",
    "workspace-view-state.js",
    "document-reader.css",
    "document-reader.js",
    "html-preview.js",
    "html-reader-selection.js",
    "provider-settings.js",
    "document-target.js",
    "chat-deliveries.js",
    "writing-review.js",
    "document-annotations.js",
    "document-annotations.css",
    "upload-reader.js",
    "draft-editor.js",
    "draft-editor.css",
    "assistant-profile.js",
    "agent-turn.css",
    "session-capture.js",
    "island.css",
    "license-ui.js",
    "discovery.js",
    "desk-layout.css",
    "desk-files.css",
    "desk-market.css",
    "desk-plans.css",
    "team-plans.js",
    "desk-shell.js",
    "bot-portrait.js",
    "bot-motion.js",
    "delivery-pages.js",
    "desk-files.js",
    "office-export.js",
    "desk-market.js",
    "team-members.js",
    "team-suggestion.js",
    "market-catalog.js",
    "market-connectors.js",
    "desk-plans.js",
    "schedule-time.js",
    "routine-ui.js",
    "fde-loops.js",
    "local-transcription.js",
    "enterprise-graph.js",
    "fde.css",
  ].map((file) => [
    "/" + file,
    [file, file.endsWith(".js") ? "text/javascript" : "text/css"],
  ]),
  ["/app.js", ["app.js", "text/javascript"]],
  ["/space-network.js", ["space-network.js", "text/javascript"]],
  ["/bridges.js", ["bridges.js", "text/javascript"]],
  ["/tool-catalog.js", ["tool-catalog.js", "text/javascript"]],
  ["/tools-ui.js", ["tools-ui.js", "text/javascript"]],
  ["/messages.js", ["messages.js", "text/javascript"]],
  ["/operations.js", ["operations.js", "text/javascript"]],
  ["/planning.js", ["planning.js", "text/javascript"]],
  ["/original-evidence.js", ["original-evidence.js", "text/javascript"]],
  ["/polls.js", ["polls.js", "text/javascript"]],
  ["/usage.js", ["usage.js", "text/javascript"]],
  ["/review.js", ["review.js", "text/javascript"]],
  ["/publish.js", ["publish.js", "text/javascript"]],
  ["/library.js", ["library.js", "text/javascript"]],
  ["/review.css", ["review.css", "text/css"]],
  ["/style.css", ["style.css", "text/css"]],
]);
const executionCommands = new Set([
  "task.create",
  "writing.request",
  "annotation.dispatch",
  "annotation.resume",
  "loop.startSession",
  "message.toSession",
  "message.handoff",
  "team.confirm",
  "team.retry",
  "task.fork",
  "task.resume",
  "task.revise",
  "task.note",
  "task.answer",
  "session.enqueue",
  "session.steer",
  "session.requeueSteer",
  "session.useTranscript",
  "session.jump",
  "item.dispatch",
  "item.delegate",
  "item.releaseDelegation",
  "mesh.dispatch",
  "item.inviteReviewer",
  "schedule.run",
]);
function startsExecution(op, params) {
  return (
    executionCommands.has(op) ||
    (op === "session.holdQueue" && params.hold === false) ||
    (op === "task.handback" && params.outcome === "done")
  );
}
const available = availability();
let agentDiscovery;
const sessionScans = new Map();
function discoverAgents() {
  agentDiscovery ??= scanLocalAgents()
    .then((agents) => {
      for (const { id, installed } of agents)
        if (Object.hasOwn(available, id)) available[id] = installed;
      return agents;
    })
    .finally(() => { agentDiscovery = undefined; });
  return agentDiscovery;
}
function discoverSessions(days) {
  if (!sessionScans.has(days))
    sessionScans.set(
      days,
      scanExternalSessions({ days }).finally(() => sessionScans.delete(days)),
    );
  return sessionScans.get(days);
}
function discoveryDays(value = 30) {
  const days = Number(value);
  check(
    Number.isInteger(days) && days >= 1 && days <= 365,
    "扫描天数须在 1 到 365 之间",
  );
  return days;
}
function sessionReferenceForPeer(task) {
  if (!task.externalSession) return task;
  const { cwd, sourceFile, ...externalSession } = task.externalSession;
  return { ...task, externalSession };
}
function json(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}
function rememberRequest(next, requestId, signature, result) {
  next.requests[requestId] = { signature, result };
  const keys = Object.keys(next.requests);
  if (keys.length > 4000) delete next.requests[keys[0]];
}

function transcribeDocument(actor, params, requestId, signature) {
  if (transcription) {
    if (transcription.requestId === requestId && transcription.signature === signature) return transcription.result;
    throw Object.assign(Error("宿主正在转写另一段录音，请稍后再试"), { httpStatus: 409 });
  }
  const { space, id, expectedRevision, task, job } = params;
  const controller = new AbortController();
  const currentSpace = () => find(state.spaces, space);
  function checkGrant() {
    if (!task) return;
    const session = find(currentSpace().tasks, task);
    check(session.chatAttachments && !session.revokedInputs?.includes(id) &&
      session.inputs.some(input => input.id === id), "录音已撤权或未授权给本会话");
  }
  checkGrant();
  const doc = find(currentSpace().docs, id);
  requireTranscriptRevision(doc, expectedRevision);
  const sha = doc.blob.sha;
  const result = (async () => {
    try {
      const segments = await transcribeLocally(folder, sha, controller.signal);
      check(!controller.signal.aborted, "已取消转写");
      checkGrant();
      authorizeContent(find(state.spaces, space), actor.id, "doc.transcribe", params);
      check(!Object.hasOwn(state.requests, requestId), "请求编号已用于其他操作");
      const saved = change((next) => {
        const target = find(find(next.spaces, space).docs, id);
        const key = saveRecognizedTranscript(target, expectedRevision, sha, segments);
        rememberRequest(next, requestId, signature, key);
        return key;
      });
      return { id: saved, revision: state.revision };
    } finally {
      transcription = undefined;
    }
  })();
  transcription = { requestId, signature, result, controller, task, space, id, job };
  return result;
}

function applyHostCommand(currentActor, op, params, requestId, guard) {
  check(
    typeof op === "string" &&
      params &&
      typeof params === "object" &&
      !Array.isArray(params),
    "命令格式无效",
  );
  if (op.startsWith("runningPreview.") && !currentActor.local)
    throw Object.assign(Error("运行服务仅在宿主电脑的 Daily 桌面预览。"), { httpStatus: 403 });
  authorize(currentActor, op, params);
  if (["doc.transcribe", "doc.cancelTranscription"].includes(op) && !currentActor.local)
    throw Object.assign(Error("请在宿主电脑上启动本地转写"), { httpStatus: 403 });
  if (op === "item.inviteReviewer" && params.mcpBinding && !currentActor.local)
    throw Error("请在宿主电脑上授权本次审查调用 MCP");
  if (op !== "space.create")
    authorizeContent(
      find(state.spaces, params.space),
      currentActor.id,
      op,
      params,
    );
  if (reviewWriteOperations.has(op)) reviewWriteItem(find(state.spaces, params.space), params.id, currentActor.id);
  delete params.actorId;
  delete params.actorName;
  delete params.sourceMessage;
  delete params.providerBindings;
  delete params.providerDefault;
  delete params.providerDevice;
  check(
    typeof requestId === "string" && /^[a-zA-Z0-9-]{8,80}$/.test(requestId),
    "缺少有效请求编号",
  );
  if (startsExecution(op, params)) license.requireExecution();
  const signature = createHash("sha256")
    .update(
      JSON.stringify(
        currentActor.id === "owner"
          ? [op, params]
          : [currentActor.id, op, params],
      ),
    )
    .digest("hex");
  const cached =
    Object.hasOwn(state.requests, requestId) && state.requests[requestId];
  if (cached) {
    check(cached.signature === signature, "请求编号已用于其他操作");
    return { id: cached.result, revision: state.revision };
  }
  guard?.();
  if (op === "graph.confirm" || op === "graph.reject") {
    const space = scopedSpace(find(state.spaces, params.space), currentActor.id);
    check(pendingActions(space, currentActor).some(row => row.kind === "approval" && row.item === params.id),
      "此审批已处理或不再可访问");
  }
  if (op === "task.answer" || op === "session.requeueSteer" || op === "session.recall") {
    const space = scopedSpace(find(state.spaces, params.space), currentActor.id);
    const task = space.tasks.find(row => row.id === params.id);
    const uncertain = task?.followups?.some(row => row.id === params.item && row.steerUncertain);
    if (op === "task.answer" && task?.status === "waiting" && task.question?.kind !== "handoff")
      check(pendingActions(space, currentActor).some(row => row.kind === "question" && row.task === task.id),
        "此问题已处理或不再可访问");
    if (uncertain)
      check(pendingActions(space, currentActor).some(row => row.kind === "receipt" && row.task === task.id && row.item === params.item),
        "此引导回执已处理或不再可访问");
  }
  if (op.startsWith("runningPreview."))
    return runningPreviewCommand({ getState: () => state, change, rememberRequest, actor: currentActor, op,
      p: params, requestId, signature, hostPort: server.address()?.port, folder });
  if (params.modelSelection !== undefined || params.modelSelections !== undefined) {
    check(["assistant.save", "message.post", "task.create", "message.handoff", "team.confirm", "session.enqueue",
      "task.note", "annotation.dispatch"].includes(op), "请在新消息或派单中选择模型");
  }
  const models = modelsForActor(currentActor);
  if (op === "schedule.preview") {
    const { authConfig, ...preview } = previewSchedule(find(state.spaces, params.space),
      { ...params, actorId: currentActor.id, providerDevice: currentActor.providerDevice }, models);
    return { id: preview, revision: state.revision };
  }
  if (op === "session.steer") {
    const task = find(find(state.spaces, params.space).tasks, params.id);
    const epoch = steeringEpoch(task);
    check(epoch !== undefined && epoch === params.expectedEpoch, "本轮暂不能接收引导，请改为排队发送");
  }
  if (["task.resume", "task.revise", "session.enqueue", "session.requeueSteer", "session.jump", "session.useTranscript",
    "session.holdQueue", "task.note", "task.answer", "task.handback", "team.retry", "annotation.resume"].includes(op)) {
    const space = find(state.spaces, params.space);
    const run = op === "team.retry" && space.channels.find(room => room.id === params.channel)
      ?.messages.find(row => row.id === params.id)?.teamRun;
    const annotationTask = op === "annotation.resume" && space.docs.find(row => row.id === params.target?.docId)
      ?.annotationReviews?.find(row => row.id === params.note && row.actor === currentActor.id)?.assignment?.task;
    const taskId = run ? run.steps.find(step => step.key === params.step)?.task : annotationTask || params.id;
    const task = space.tasks.find(t => t.id === taskId);
    if (task?.scheduleGrant && ["task.resume", "task.revise"].includes(op))
      throw Error("请在自动化中核对授权后发起新一轮。");
    if (task?.modelBinding) {
      if (task.modelBinding.actorId !== currentActor.id ||
          task.modelBinding.deviceId !== (currentActor.providerDevice || null))
        throw new ProviderError("provider_configuration", "请在原设备继续，或在新消息中重新选择模型", 403);
      providers.resolve(params.space, task.modelBinding);
    }
  }
  if (op === "doc.cancelTranscription") {
    check(transcription && params.job && transcription.job === params.job && transcription.space === params.space &&
      transcription.id === params.id, "本次转写已经结束");
    transcription.controller.abort();
    return { id: params.id, revision: state.revision };
  }
  if (op === "doc.transcribe") return transcribeDocument(currentActor, params, requestId, signature);
  params.actorId = currentActor.id;
  params.actorName = currentActor.name;
  params.providerDevice = currentActor.providerDevice || null;
  const result = change((next) => {
    let key;
    if (op.startsWith("annotation.")) {
      key = annotationCommand(next, find(next.spaces, params.space), op, params, models);
    } else if (op.startsWith("filedesk.")) {
      key = fileDeskCommand(
        find(next.spaces, params.space),
        currentActor,
        op,
        params,
      );
    } else if (reviewWriteOperations.has(op)) {
      key = reviewWriteCommand(find(next.spaces, params.space), op, params);
    } else if (op.startsWith("mesh.")) {
      key = network.command(next, currentActor, op, params);
    } else if (op.startsWith("cross.")) {
      key = bridgeCommand(next, currentActor, op, params);
    } else if (op.startsWith("connector.")) {
      if (!currentActor.local) throw Error("请在宿主电脑上配置外部连接");
      key = connectorCommand(find(next.spaces, params.space), op, params);
    } else if (op.startsWith("tool.")) {
      key = manageTool(find(next.spaces, params.space), op, params);
    } else if (op === "publish.deliverFinal") {
      if (!currentActor.local || !pairing)
        throw Error("请在已配置客户设备 HTTPS 配对的宿主电脑上操作。");
      key = deliverFinal(find(next.spaces, params.space), params);
    } else if (op === "publish.issueLink" || op === "publish.withdrawLink") {
      if (!currentActor.local) throw Error("请在宿主电脑上管理客户链接。");
      if (op === "publish.issueLink" && !pairing) throw Error("请先配置客户设备的 HTTPS 配对入口。");
      key = manageClientLink(find(next.spaces, params.space), op, params);
    } else if (op === "publish.visibility") {
      if (!currentActor.local || !site?.origin)
        throw Error("需在已配置独立站点入口的宿主上操作");
      if (params.enabled && params.price && !site.checkout)
        throw Error("尚未配置支付提供方及公开 HTTPS 地址");
      key = allowSiteVersion(
        find(next.spaces, params.space),
        params.id,
        params,
      );
    } else if (op === "doc.transcript") {
      key = saveTranscript(find(find(next.spaces, params.space).docs, params.id), params);
    } else if (op === "doc.finalize") {
      key = finalizeLibrary(find(next.spaces, params.space), currentActor, params);
    } else if (op === "doc.revise") {
      key = reviseDocument(find(next.spaces, params.space), currentActor, params);
    } else if (op === "doc.edit" || op === "doc.restore") {
      key = editLibrary(find(next.spaces, params.space), op, params);
    } else if (op.startsWith("publish.")) {
      key = managePublication(find(next.spaces, params.space), op, params);
    } else if (op === "workspace.attach" || op === "workspace.detach") {
      check(currentActor.local, "请在宿主电脑上选择代码仓库");
      const s = find(next.spaces, params.space);
      s.repository =
        op === "workspace.attach"
          ? importRepository(folder, params.path)
          : null;
      key = s.id;
    } else if (op === "task.restore") {
      check(!find(find(next.spaces,params.space).tasks,params.id).teamOrigin, "请从原话题管理协作步骤");
      const s = find(next.spaces, params.space),
        t = find(s.tasks, params.id);
      check(
        ["review", "accepted", "archived"].includes(t.status),
        "请等本轮结束后再恢复版本",
      );
      check(
        t.versions.at(-1) === params.expectedVersion,
        "当前版本已改变，请重新查看",
      );
      check(t.versions.includes(params.version), "版本不属于本任务");
      const source = find(s.docs, params.version),
        cwd = checkout(folder, s.id, t);
      const commit = checkpoint(
        cwd,
        t.id,
        t.versions.length + 1,
        source.body,
        source.files || [],
      );
      t.notes = [...(source.notes || [])];
      log(t, "从第 " + source.version + " 稿恢复，保留原版本");
      complete(s, t, source.body, source.files || []);
      const restored = find(s.docs, t.versions.at(-1));
      restored.commit = commit;
      if (source.primaryFile) restored.primaryFile = source.primaryFile;
      if (source.citations) restored.citations = structuredClone(source.citations);
      key = t.id;
    } else if (
      ["member.save", "member.remove", "space.profile"].includes(op)
    ) {
      key = manageSpace(find(next.spaces, params.space), op, params);
    } else key = runCommand(next, op, params, () => license.requireExecution(), models, routineRuntime);
    const labels = {
      "task.pause": "本人已停止本轮",
      "session.recall": "已撤回排队消息",
      "session.revokeAttachment": "已撤回附件访问",
    };
    const label = labels[op];
    if (label) {
      const task = find(find(next.spaces, params.space).tasks, params.id);
      const stopped = op === "task.pause";
      tracePoint(task, "control", label, {
        epoch: stopped ? task.epoch - 1 : task.epoch, ...(stopped && { status: "paused" }),
      });
    }
    rememberRequest(next, requestId, signature, key);
    return key;
  });
  if (op === "session.revokeAttachment" && transcription?.task === params.id &&
      transcription?.space === params.space && transcription?.id === params.doc) transcription.controller.abort();
  if (op === "member.remove") pairing?.removeMember(params.space, params.id);
  setImmediate(pump);
  return { id: result, revision: state.revision };
}

function respondFromIsland(actor, { space, kind, id, taskId, response, requestId }) {
  const current = find(state.spaces, space);
  const stillPending = () => pendingActions(scopedSpace(current, actor.id), actor)
    .some(row => row.kind === kind && row.item === id && (kind !== "question" || row.task === taskId));
  if (kind === "question") {
    return applyHostCommand(actor, "task.answer", {
      space, id: taskId, question: id, text: response,
    }, requestId, () => {
      const task = find(current.tasks, taskId);
      check(stillPending() && task.status === "waiting" && id && task.question?.id === id,
        "此决策卡已处理或更新");
      check(validQuickAnswer(task.question, response), "请在主窗口回答，或填写有效的单行答复");
    });
  }
  check(kind === "approval" && ["allow", "deny"].includes(response), "灵动岛操作无效");
  const allow = response === "allow";
  return applyHostCommand(actor, allow ? "graph.confirm" : "graph.reject", { space, id }, requestId, () => {
    if (allow) license.requireExecution();
    const proposal = find(current.pendingProposals, id);
    authorizeContent(current, actor.id, "graph.confirm", { task: proposal.sourceRunId });
  });
}

function readDroppedFile(path, remaining) {
  const pathError = "拖入项必须是可读取的本地普通文件";
  check(typeof path === "string" && isAbsolute(path) && path.length <= 4096 && !path.includes("\0"), pathError);
  const name = mediaName(basename(path));
  let fd;
  try {
    const entry = lstatSync(path);
    check(entry.isFile(), pathError);
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const file = fstatSync(fd);
    check(file.isFile() && file.ino === entry.ino && file.dev === entry.dev, pathError);
    check(file.size > 0 && file.size <= remaining, "附件不能为空，单次拖入总量最多 24 MiB");
    const bytes = Buffer.alloc(file.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const read = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (!read) break;
      offset += read;
    }
    check(offset === file.size, "拖入的文件已改变，请重试");
    return { bytes: bytes.subarray(0, offset), name };
  } catch (error) {
    if (error.code) throw Error(pathError);
    throw error;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function receiveIslandDrop(actor, { space, loop, card, paths, text }, token) {
  const current = find(state.spaces, space);
  authorize(actor, "doc.save", { space });
  const hasFiles = paths !== undefined;
  if (hasFiles) {
    const valid = typeof token === "string" && /^[a-f0-9]{64}$/.test(token) &&
      timingSafeEqual(Buffer.from(token, "hex"), islandDropKey);
    if (!valid) throw Object.assign(Error("本地文件须从系统拖入灵动岛"), { httpStatus: 403 });
    check(text === undefined && Array.isArray(paths) && paths.length > 0 && paths.length <= 8,
      "一次可拖入 1–8 个文件");
  } else {
    check(typeof text === "string" && text.trim() && text.length <= 4000, "请输入 1–4000 字的备忘");
    text = text.trim();
  }
  const target = loop === undefined ? null : find(current.loops, loop);
  check(!target || (!target.deletedAt && target.stage !== "closed"), "闭环已关闭或删除，请重新选择");
  if (card !== undefined) {
    check(target, "请选择采集卡所属的闭环");
    authorize(actor, "loop.cardRespond", { space });
    check(find(target.collectionCards, card).status === "pending", "采集卡已处理，请重新选择");
  }
  const dropped = [];
  let remaining = maxUpload;
  for (const path of hasFiles ? [...new Set(paths)] : []) {
    const file = readDroppedFile(path, remaining);
    remaining -= file.bytes.length;
    dropped.push(file);
  }
  return change((next) => {
    const s = find(next.spaces, space);
    const docIds = dropped.map(({ bytes, name }) => {
      const doc = saveMedia(folder, bytes, name);
      s.docs.unshift({ ...doc, creatorId: actor.id, editorId: actor.id, editor: actor.name });
      return doc.id;
    });
    if (text && !card) docIds.push(runCommand(next, "doc.save", {
      space, title: text.split(/\r?\n/)[0].slice(0, 120).trim() || "灵动岛备忘",
      body: text, actorId: actor.id, actorName: actor.name,
    }));
    if (card) {
      const currentCard = find(target.collectionCards, card);
      runCommand(next, "loop.cardRespond", {
        space, id: loop, cardId: card, status: "fulfilled",
        responseText: text ?? currentCard.responseText,
        attachmentDocIds: [...currentCard.attachmentDocIds, ...docIds],
        actorId: actor.id, actorName: actor.name,
      });
    } else if (target) {
      addLoopIntake(find(s.loops, loop), {
        source: { id: id(), channel: null, at: now(), author: actor.name },
        body: text ?? "通过灵动岛添加了附件",
        docIds,
      });
    }
    return { docIds, ...(card ? { cardId: card } : {}) };
  });
}

async function handle(req, res, paired = false) {
  try {
    const host = req.headers.host || "";
    const bound = server.address().port;
    if (!paired && !["127.0.0.1:" + bound, "localhost:" + bound].includes(host))
      return json(res, 403, { error: "本地宿主名称无效" });
    if (
      !paired &&
      req.headers.origin &&
      req.headers.origin !== "http://" + host
    )
      return json(res, 403, { error: "请求来源无效" });
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname;
    const actor = identity(state, paired);
    if (path === "/api/provider-settings" && req.method === "POST") {
      const key = req.headers["x-daily-provider"];
      const expected = providerVault.providerBridgeKey(islandDropKey);
      if (!actor.local || typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key) ||
          !timingSafeEqual(Buffer.from(key), Buffer.from(expected)))
        return json(res, 403, { error: "请在宿主电脑的桌面设置管理模型供应商" });
      return json(res, 200, { value: await providers.settings(actor, await readJson(req, 16384)) });
    }
    // srcdoc inherits the workbench policy, which deliberately forbids inline CSS.
    // This same-origin shell never receives user content or a filename from HTTP.
    if (path === "/html-review-frame" && req.method === "GET" && !paired?.clientLink) {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; script-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; sandbox allow-same-origin",
      });
      return res.end('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body></body></html>');
    }
    if (path === "/client-copy.css" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/css" });
      return res.end(readFileSync(join(root, "public/client-copy.css")));
    }
    if (paired?.clientLink || path.startsWith("/client-copy/")) {
      if (!paired?.clientLink || path !== "/client-copy/" + paired.clientLink)
        return json(res, 403, { error: "此设备仅能访问获授权的交付稿。" });
      const currentCopy = (next) => {
        const person = identity(next, paired);
        return clientCopy(find(next.spaces, person.space), paired.clientLink, person.id);
      };
      let copy = currentCopy(state);
      if (req.method === "POST") {
        check(req.headers["content-type"]?.split(";")[0] === "application/x-www-form-urlencoded", "需要签收表单");
        const fields = new URLSearchParams(await readBody(req, 32768));
        if (!paired.readAt) return json(res, 409, { error: "请先打开并阅读此稿。" });
        change((next) => recordDecision(currentCopy(next), identity(next, paired), fields, paired.readAt));
        res.writeHead(303, { location: path });
        return res.end();
      }
      if (req.method !== "GET") return json(res, 405, { error: "请打开交付稿或提交回执。" });
      if (!copy.link.readAt) {
        change((next) => {
          const { pub, link } = currentCopy(next);
          link.readAt = new Date().toISOString();
          pub.revision++;
        });
        copy = currentCopy(state);
      }
      paired.readAt ??= new Date().toISOString();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Referrer-Policy": "same-origin" });
      return res.end(copyPage(copy.version, copy.link));
    }
    if (path === "/api/island" || path.startsWith("/api/island/") || path === "/island.html") {
      if (!actor.local)
        return json(res, 403, { error: "灵动岛仅限本机" });
      if (req.method === "GET" && path === "/api/island")
        return json(res, 200, turnIslandState(state.spaces.map(space => scopedSpace(space, actor.id)), { actorId: actor.id }));
      if (req.method === "POST" && ["/api/island/respond", "/api/island/drop"].includes(path)) {
        check(req.headers["content-type"]?.split(";")[0] === "application/json", "需要 JSON 请求");
        const data = await readJson(req, 65_536);
        check(data && typeof data === "object" && !Array.isArray(data), "灵动岛请求无效");
        return path === "/api/island/respond"
          ? json(res, 200, respondFromIsland(identity(state, paired), data))
          : json(res, 201, receiveIslandDrop(identity(state, paired), data, req.headers["x-daily-island-drop"]));
      }
    }
    if (path.startsWith("/api/discovery/")) {
      if (!actor.local)
        return json(res, 403, { error: "请在宿主电脑上扫描和导入本机对话" });
      if (req.method === "GET" && path === "/api/discovery/agents")
        return json(res, 200, { agents: await discoverAgents() });
      if (req.method === "GET" && path === "/api/discovery/sessions") {
        const days = discoveryDays(url.searchParams.get("days") ?? undefined);
        return json(res, 200, { days, projects: await discoverSessions(days) });
      }
      if (req.method === "POST" && path === "/api/discovery/import") {
        check(
          req.headers["content-type"]?.split(";")[0] === "application/json",
          "需要 JSON 请求",
        );
        const input = await readJson(req, 50_000).catch(() => {
          throw Error("导入请求格式无效");
        });
        check(input && typeof input === "object", "导入请求格式无效");
        const { space, selection } = input;
        check(
          Array.isArray(selection) && selection.length > 0 && selection.length <= 500 &&
            selection.every((id) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id)),
          "请选择有效的本机会话",
        );
        find(state.spaces, space);
        const projects = await discoverSessions(discoveryDays(input.days));
        const result = change((next) =>
          importExternalSessions(next, selection, { space, projects }),
        );
        return json(res, 200, { ...result, revision: state.revision });
      }
      return json(res, 404, { error: "发现接口不存在" });
    }
    if (req.method === "GET" && path === "/api/license")
      return json(res, 200, license.status());
    if (req.method === "POST" && path === "/api/license/activate") {
      if (!actor.local)
        return json(res, 403, { error: "请在宿主电脑上兑换邀请码" });
      check(
        req.headers["content-type"]?.split(";")[0] === "application/json",
        "需要 JSON 请求",
      );
      const { code } = await readJson(req, 8192);
      const current = license.activate(code);
      json(res, 200, current);
      setImmediate(tick);
      return;
    }
    const actorSpaces = paired
      ? state.spaces.filter((s) => s.id === actor.space)
      : state.spaces;
    const visibleSpaces = actorSpaces.map((s) => scopedSpace(s, actor.id));
    if (req.method === "GET" && path === "/api/publication-copy") {
      if (!["owner", "admin"].includes(actor.role)) return json(res, 403, { error: "请联系空间管理员。" });
      const s = find(visibleSpaces, url.searchParams.get("space"));
      const pub = find(s.publications || [], url.searchParams.get("pub"));
      const v = pub.versions?.find((v) => v.number === Number(url.searchParams.get("version")));
      check(v, "冻结稿不存在");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(copyPage(v));
    }
    if (req.method === "POST" && path === "/api/connector") {
      if (!actor.local)
        return json(res, 403, { error: "外部工具仅在宿主电脑上使用" });
      if (req.headers["content-type"]?.split(";")[0] !== "application/json")
        throw Error("需要 JSON 输入");
      const p = await readJson(req, 120000),
        s = find(state.spaces, p.space),
        conn = find(s.connectors || [], p.id);
      license.requireExecution();
      return json(res, 200, { result: await useConnector(conn, p.action, p) });
    }
    if (req.method === "POST" && path === "/api/tool-preview") {
      if (!req.headers["content-type"]?.startsWith("application/json"))
        throw Error("需要 JSON 输入");
      const p = await readJson(req, 410000),
        who = identity(state, paired);
      authorize(who, "tool.preview", p);
      const space = find(state.spaces, p.space);
      if (!Object.hasOwn(space.toolbox || {}, p.tool))
        throw Error("此空间未安装工具");
      license.requireExecution();
      return json(res, 200, { text: await invokeTool(p.tool, p.text) });
    }
    if (req.method === "POST" && path === "/api/upload") {
      check(
        req.headers["content-type"] === "application/octet-stream",
        "需要二进制文件",
      );
      const q = new URL(req.url, "http://localhost").searchParams;
      const s = find(visibleSpaces, q.get("space"));
      authorize(actor, "doc.save", { space: s.id });
      const bytes = await receiveMedia(req);
      const currentActor = identity(state, paired);
      authorize(currentActor, "doc.save", { space: s.id });
      const owner = destinationOwner(
        find(state.spaces, s.id),
        q.get("channel"),
        currentActor.id,
      );
      const d = saveMedia(folder, bytes, q.get("name"));
      Object.assign(d, {
        creatorId: currentActor.id,
        editorId: currentActor.id,
        editor: currentActor.name,
      });
      if (owner) d.privateOwner = owner;
      change((next) => find(next.spaces, s.id).docs.unshift(d));
      return json(res, 201, { id: d.id });
    }
    if (req.method === "GET" && path === "/api/upload-preview") {
      const space = find(visibleSpaces, url.searchParams.get("space"));
      const doc = find(space.docs, url.searchParams.get("doc"));
      const sha = url.searchParams.get("sha");
      check(!doc.deletedAt && doc.blob?.sha === sha, "附件已变更，请重新打开");
      const preview = await readUploadPreview(folder, doc);
      // A member may lose access to this group while a local parser is running.
      const current = identity(state, paired);
      const latest = scopedSpace(find(state.spaces, space.id), current.id);
      const visible = find(latest.docs, doc.id);
      check(!visible.deletedAt && visible.blob?.sha === sha, "附件已变更，请重新打开");
      return json(res, 200, preview);
    }
    if (req.method === "GET" && path === "/api/workbook") {
      const s = find(visibleSpaces, url.searchParams.get("space"));
      const doc = find(s.docs, url.searchParams.get("doc"));
      check(doc.blob?.sha === url.searchParams.get("sha"), "工作簿原件已变更");
      const { entries } = await readWorkbook(folder, doc);
      return json(res, 200, { entries: entries.filter((e) => e.sheet === url.searchParams.get("sheet")) });
    }
    if (req.method === "GET" && path.startsWith("/media/")) {
      const d = visibleSpaces
        .flatMap((s) => s.docs)
        .find((d) => d.id === path.slice(7));
      if (!d?.blob) return json(res, 404, { error: "附件不存在" });
      return streamMedia(
        folder,
        req,
        res,
        d,
        new URL(req.url, "http://localhost").searchParams.has("download"),
      );
    }
    if (path === "/api/devices" && req.method === "GET") {
      if (paired) return json(res, 403, { error: "设备管理仅限宿主电脑" });
      const space = find(
        state.spaces,
        new URL(req.url, "http://localhost").searchParams.get("space"),
      );
      return json(res, 200, {
        enabled: Boolean(pairing),
        devices: pairing?.list(space.id) || [],
      });
    }
    if (!paired && path === "/api/pairing" && req.method === "POST") {
      check(
        req.headers["content-type"] === "application/json",
        "需要 JSON 请求",
      );
      check(pairing, "尚未启用手机接入，请配置局域网地址和 TLS 证书");
      const options = await readJson(req, 4096);
      const s = find(state.spaces, options.space || state.spaces[0].id);
      const member = options.member || "owner";
      if (member !== "owner") find(s.members || [], member);
      const label = String(options.label || "配对设备").trim();
      check(label && label.length <= 60, "设备名需要 1–60 个字");
      const clientLink = options.clientLink;
      if (clientLink !== undefined) clientCopy(s, clientLink, member);
      return json(res, 200, pairing.issue({ space: s.id, member, label, clientLink }));
    }
    if (path === "/api/devices/revoke" && req.method === "POST") {
      if (paired) return json(res, 403, { error: "设备管理仅限宿主电脑" });
      check(
        req.headers["content-type"]?.split(";")[0] === "application/json",
        "需要 JSON 请求",
      );
      const options = await readJson(req, 4096);
      check(pairing?.revoke(options.space, options.id), "设备已断开或不存在");
      recheckProviderRuns();
      return json(res, 200, { revoked: true });
    }
    if (req.method === "GET" && assets.has(path)) {
      const [filename, mime] = assets.get(path);
      res.writeHead(200, { "content-type": mime + "; charset=utf-8" });
      return res.end(readFileSync(join(root, "public", filename)));
    }
    if (req.method === "GET" && path === "/api/health")
      return json(res, 200, {
        app: defaults.appId,
        version: defaults.hostVersion,
        build,
        port: bound,
      });
    if (req.method === "GET" && path === "/api/workspace-snapshot") {
      if (!actor.local) return json(res, 403, { error: "请在本机浏览工作区" });
      const q = new URL(req.url, "http://localhost").searchParams;
      return json(
        res,
        200,
        workspaceSnapshot(folder, find(visibleSpaces, q.get("space")), q),
      );
    }
    if (req.method === "GET" && path === "/api/tree") {
      const q = new URL(req.url, "http://localhost").searchParams;
      const t = find(find(visibleSpaces, q.get("space")).tasks, q.get("task"));
      return json(
        res,
        200,
        inspectTree(
          join(folder, "sessions", t.id),
          q.get("blob"),
          q.get("q") || "",
          q.has("dir") ? q.get("dir") : undefined,
        ),
      );
    }
    if (req.method === "GET" && path === "/api/loops") {
      const s = find(visibleSpaces, url.searchParams.get("space"));
      const key = url.searchParams.get("id");
      return json(res, 200, key ? { loop: find(s.loops, key) } : { loops: s.loops });
    }
    if (req.method === "GET" && path.startsWith("/api/graph")) {
      const s = find(visibleSpaces, url.searchParams.get("space"));
      const graph = graphSnapshot(s);
      const q = url.searchParams;
      if (path === "/api/graph")
        return json(res, 200, queryGraph(graph, {
          query: q.get("q") || "", kind: q.get("kind") || "", nodeId: q.get("node") || "",
          offset: Number(q.get("offset") || 0),
        }));
      if (path === "/api/graph/trace")
        return json(res, 200, traceProcess(graph, {
          nodeId: q.get("node"), direction: q.get("direction") || "both",
          depth: Number(q.get("depth") ?? 4),
        }));
      if (path === "/api/graph/export") {
        const format = q.get("format") ?? "json";
        const body = exportGraph(graph, format);
        res.writeHead(200, {
          "Content-Type": format === "json" ? "application/json; charset=utf-8" : "text/markdown; charset=utf-8",
          "Content-Disposition": 'attachment; filename="daily-enterprise-graph.' +
            (format === "json" ? "json" : "md") + '"',
        });
        return res.end(body);
      }
    }
    if (req.method === "GET" && path === "/api/library") {
      const q = new URL(req.url, "http://localhost").searchParams;
      return json(
        res,
        200,
        readLibrary(find(visibleSpaces, q.get("space")), q),
      );
    }
    if (req.method === "GET" && path === "/api/review") {
      const params = new URL(req.url, "http://localhost").searchParams;
      const space = find(visibleSpaces, params.get("space"));
      const task = find(space.tasks, params.get("task"));
      const changes =
        params.get("mode") === "delivery"
          ? deliveryChanges(space, task, params)
          : workspaceChanges(join(folder, "sessions", task.id), params);
      return json(res, 200, changes);
    }
    if (req.method === "GET" && path === "/api/state")
      return json(res, 200, {
        ...state,
        networkLinks: undefined,
        runningPreviews: undefined,
        spaces: visibleSpaces.map((s) => {
          const shared = publicSpace(s, actor);
          const canReviewPublications = ["owner", "admin"].includes(actor.role);
          return {
            ...shared,
            modelCatalog: projectModelCatalog(modelSelectionService ? modelSelectionService.catalog(s, actor) : providers.catalog(s, actor)),
            network: network.overview(s, actor),
            tasks: shared.tasks.map(task => ({
              ...(paired ? sessionReferenceForPeer(task) : task),
              ...(actor.role !== "viewer" && { steerEpoch: steeringEpoch(task) }),
            })),
            connectors: actor.local ? s.connectors || [] : [],
            docs: libraryCatalog(s),
            publications: (s.publications || [])
              .filter((p) => !p.clientDelivery || canReviewPublications)
              .map((p) => publicationSummary(p, canReviewPublications)),
          };
        }),
        actorId: actor.id,
        clientOrigin: pairing?.origin || null,
        siteOrigin: site?.origin || null,
        siteCheckout: Boolean(site?.checkout),
        actorName: actor.name,
        actorRole: actor.role,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        requests: undefined,
        engines: available,
        localClient: !paired,
        pairingEnabled: !paired && Boolean(pairing),
      });
    if (req.method === "GET" && path === "/api/live-answers" && !paired) {
      const space = visibleSpaces.find(s => s.id === url.searchParams.get("space"));
      res.setHeader("Cache-Control", "no-store");
      return json(res, 200, (space?.tasks || []).filter(t => t.status === "running" && running.get(t.id)?.answer &&
        !running.get(t.id).signal.aborted &&
        !t.revokedInputs?.length).map(t => ({id:t.id, epoch:t.epoch, text:running.get(t.id).answer})));
    }
    if (req.method === "GET" && path === "/api/events") {
      res.localPreview = !paired;
      res.writeHead(200, {
        "content-type": "text/event-stream",
        connection: "keep-alive",
      });
      clients.add(res);
      res.write("data: " + state.revision + "\n\n");
      const heartbeat = setInterval(() => res.write(": heartbeat\n\n"), 20000);
      res.on("close", () => {
        clearInterval(heartbeat);
        clients.delete(res);
      });
      return;
    }
    if (req.method === "GET" && path.startsWith("/bundles/")) {
      const s = visibleSpaces.find((s) =>
        s.docs.some((d) => d.id === path.slice(9)),
      );
      const d = s?.docs.find((d) => d.id === path.slice(9));
      if (!d?.commit)
        return json(res, 404, { error: "没有可下载的工作区版本" });
      const prefix = d.task + "-v" + d.version;
      const zip = execFileSync(
        "git",
        [
          "-C",
          join(folder, "sessions", d.task),
          "archive",
          "--format=zip",
          d.commit,
          "--",
          prefix + ".md",
          ...(d.files?.length ? [prefix] : []),
        ],
        { windowsHide: true, maxBuffer: 4000000 },
      );
      res.writeHead(200, {
        "content-type": "application/zip",
        "Content-Disposition":
          'attachment; filename="delivery-v' + d.version + '.zip"',
      });
      return res.end(zip);
    }
    if (req.method === "GET" && path.startsWith("/files/")) {
      const [, , key, index] = path.split("/");
      const params = new URL(req.url, "http://localhost").searchParams;
      const d = visibleSpaces.filter((s) => !params.has("space") || s.id === params.get("space"))
        .flatMap((s) => s.docs).find((d) => d.id === key);
      if (!d || d.deletedAt) return json(res, 404, { error: "资料不存在" });
      const target = documentTarget(d, index === undefined ? -1 : /^\d+$/.test(index) ? Number(index) : NaN);
      if (!target) return json(res, 404, { error: "没有此文件" });
      if (params.has("revision") && params.get("revision") !== String(target.revision))
        return json(res, 409, { error: "稿次已变化，请重新打开后下载" });
      if (index !== undefined) {
        res.writeHead(200, {
          "content-type": "application/octet-stream",
          "Content-Disposition":
            "attachment; filename*=UTF-8''" +
            encodeURIComponent(target.path.split(/[\\/]/).at(-1)),
        });
        return res.end(target.text);
      }
      res.writeHead(200, {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition":
          "attachment; filename*=UTF-8''" +
          encodeURIComponent(d.title.replace(/\.(md|markdown)$/i, "").slice(0, 70) + ".md"),
      });
      return res.end(target.text);
    }
    if (
      req.method === "GET" &&
      (path.startsWith("/p/") || path.startsWith("/pv/"))
    ) {
      return servePublication(path, visibleSpaces, res);
    }
    if (req.method !== "POST" || path !== "/api/command")
      return json(res, 404, { error: "未知地址" });
    check(
      req.headers["content-type"]?.split(";")[0] === "application/json",
      "需要 JSON 请求",
    );
    const { op, params = {}, requestId } = await readJson(req, 1800000);
    if (op === "mesh.release") await network.checkRelease(identity(state, paired), params);
    return json(res, 200, await applyHostCommand({ ...identity(state, paired), providerDevice: paired?.id }, op, params, requestId));
  } catch (e) {
    if (paired?.clientLink && !res.headersSent) {
      res.writeHead(e.httpStatus || 400, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end(userError(e));
    }
    if (!res.headersSent)
      json(res, e.httpStatus || 400, {
        error: userError(e),
        ...(e.httpStatus && e.code ? { code: e.code } : {}),
        ...(e.code === "doc_revision_conflict" && e.draftConflict ? { draftConflict: e.draftConflict } : {}),
        ...(e.httpStatus === 402 ? { license: license.status() } : {}),
      });
    else res.end();
  }
}
async function readBody(req, maxSize) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= maxSize, "请求过大");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}
async function readJson(req, maxSize) {
  return JSON.parse(await readBody(req, maxSize) || "{}");
}
const server = http.createServer((req, res) => handle(req, res, false));
let modelSelectionService;
export async function startHost({ publicKey, clock, models } = {}) {
  modelSelectionService = models;
  const lockName =
    "daily-workbench-" +
    createHash("sha256")
      .update(process.platform === "win32" ? folder.toLowerCase() : folder)
      .digest("hex")
      .slice(0, 24);
  const lock = net.createServer((socket) => socket.end());
  const lockAddress =
    process.platform === "win32"
      ? "\\\\.\\pipe\\" + lockName
      : join(tmpdir(), lockName + ".sock");
  if (process.platform !== "win32" && existsSync(lockAddress)) {
    const live = await new Promise((resolve) => {
      const probe = net.createConnection(lockAddress);
      probe.once("connect", () => {
        probe.destroy();
        resolve(true);
      });
      probe.once("error", () => {
        probe.destroy();
        resolve(false);
      });
    });
    if (!live) rmSync(lockAddress, { force: true });
  }
  await new Promise((resolve, reject) =>
    lock.once("error", reject).listen(lockAddress, resolve),
  );
  const cleanupLock = () => {
    try {
      lock.close();
    } catch {}
    if (process.platform !== "win32") {
      try {
        rmSync(lockAddress, { force: true });
      } catch {}
    }
  };
  process.once("exit", cleanupLock);
  process.once("SIGTERM", () => {
    cleanupLock();
    process.exit(0);
  });
  process.once("SIGINT", () => {
    cleanupLock();
    process.exit(0);
  });
  mkdirSync(folder, { recursive: true });
  state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : initial();
  check(state.format === 1, "不支持的数据版本");
  license = createLicense({ folder, publicKey, clock });
  islandDropKey = randomBytes(32);
  const keyFile = join(folder, defaults.islandDropKeyFile);
  const tempKey = keyFile + "." + id();
  writeFileSync(tempKey, islandDropKey.toString("hex"), { mode: 0o600, flag: "wx" });
  renameSync(tempKey, keyFile);
  change((next) => {
    recoverNetworkJobs(next);
    for (const s of next.spaces) {
      initializeLoops(s);
      initializeGraph(s);
      const chatOrigins = new Map();
      for (const room of s.channels) {
        for (const message of room.messages) {
          if (message.relatedTask && message.reply && message.body === "已接单。")
            chatOrigins.set(message.relatedTask, message.reply);
        }
      }
      for (const t of s.tasks) {
        if (!t.modelBinding && t.modelSelection?.generation) {
          t.modelBinding = { ...t.modelSelection, channel: t.channel };
          t.modelSelection = selectionReference(t.modelSelection);
          const bot = s.assistants.find(row => row.id === t.assistant);
          if (t.engine === "openai" && bot) Object.assign(t, { engine: bot.engine, model: bot.model || "", effort: bot.effort || "" });
        }
        if (t.chatAttachments === undefined && !t.delegatedItem && chatOrigins.get(t.id) === t.origin && t.origin)
          t.chatAttachments = true;
        recoverMeasurements(t);
        recoverTrace(t);
        suspendSteering(t);
        if (t.status === "running") {
          t.status = "paused";
          t.epoch++;
          const notice = t.scheduleGrant ? "宿主在执行中退出，本次已停止，避免重复派发。" :
            "上次宿主在执行中退出，可从已有记录继续";
          log(t, notice);
          if (t.scheduleGrant && t.conversationWork && s.channels.some(row => row.id === t.channel) &&
              s.assistants.some(row => row.id === t.assistant)) conversationReply(s, t, notice, "paused");
          reportDelegatedRun(s, t, "宿主重启，已暂停，可从会话继续");
        }
      }
    }
  });
  site = siteListener(() => state.spaces);
  delete process.env.DAILY_WORKBENCH_STRIPE_SECRET;
  delete process.env.MIRADESK_STRIPE_SECRET;
  network = spaceNetwork({ folder, state: () => state, change, execution: () => license.requireExecution() });
  pairing = pairedListener(handle, async (req, res) => {
    try { json(res, 200, await network.receive(await readJson(req, 32768))); }
    catch { json(res, 403, { error: "组网请求未获授权" }); }
  });
  server.on("error", (err) => {
    console.error(err.message);
    process.exit(1);
  });
  server.listen(port, "127.0.0.1", () => {
    console.log("Daily http://127.0.0.1:" + server.address().port);
    tick();
    setInterval(tick, 1000).unref();
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  await startHost();
