import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type {
  ConnectorCall,
  Evidence,
  EvidenceStatus,
  Id,
  JsonValue,
  Run,
} from "../../contracts/src/index.ts";
import type {
  ConnectorCallRequest,
  ConnectorClient,
  EvidenceDraft,
} from "../../connectors/src/contracts.ts";
import { ConnectorError } from "../../connectors/src/contracts.ts";
import { type Clock, createQueuedRun, finishConnectorRun, type RunStore, systemClock } from "./index.ts";
import {
  InMemoryPendingExecutionStore,
  summarizePendingPayload,
  type PendingExecution,
  type PendingExecutionPayload,
  type PendingExecutionResolver,
  type PendingExecutionStore,
} from "./pending-execution-store.ts";
import { credentialValues, hasRedactedCredential, redactJson, redactText, toJsonValue } from "./redaction.ts";

export interface EvidenceStore {
  save(evidence: Evidence): Evidence;
  list(): readonly Evidence[];
}

export class InMemoryEvidenceStore implements EvidenceStore {
  private readonly evidence = new Map<Id, Evidence>();

  save(evidence: Evidence): Evidence {
    const existing = this.evidence.get(evidence.id);
    if (existing) return existing;
    this.evidence.set(evidence.id, evidence);
    return evidence;
  }

  list(): readonly Evidence[] {
    return [...this.evidence.values()].map((item) => ({ ...item, parentEvidenceIds: [...item.parentEvidenceIds], limitations: [...item.limitations], unknowns: [...item.unknowns] }));
  }
}

export interface SingleAgentRunInput<TInput = unknown> {
  run: Run;
  connectorId: string;
  capability: string;
  input: TInput;
  context: Omit<ConnectorCallRequest<TInput>["context"], "runId">;
  agentId?: Id;
}

export interface SingleAgentRunResult {
  run: Run;
  connectorCall: ConnectorCall;
  evidence: Evidence[];
}

export interface ApprovalDecision {
  approverId: Id;
  reason?: string;
}

/** Executes one Connector call while preserving Run and Evidence lineage. */
export class SingleAgentRunCoordinator {
  private readonly runs: RunStore;
  private readonly evidence: EvidenceStore;
  private readonly connectors: ReadonlyMap<string, ConnectorClient>;
  private readonly clock: Clock;
  private readonly pendingExecutions: PendingExecutionStore;
  private readonly resolvePendingPayload?: PendingExecutionResolver;
  private readonly activeRuns = new Map<Id, AbortController>();

  constructor(
    runs: RunStore,
    evidence: EvidenceStore,
    connectors: ReadonlyMap<string, ConnectorClient>,
    clock: Clock = systemClock,
    pendingExecutions: PendingExecutionStore = new InMemoryPendingExecutionStore(),
    resolvePendingPayload?: PendingExecutionResolver,
  ) {
    this.runs = runs;
    this.evidence = evidence;
    this.connectors = connectors;
    this.clock = clock;
    this.pendingExecutions = pendingExecutions;
    this.resolvePendingPayload = resolvePendingPayload;
  }

  async execute<TInput, TOutput>(input: SingleAgentRunInput<TInput>): Promise<SingleAgentRunResult> {
    const current = this.runs.get(input.run.id);
    if (current && this.pendingExecutions.get(current.id) &&
        (["queued", "dispatched", "running"].includes(current.status) ||
          this.lastCall(current)?.error?.code === "connector_outcome_unknown")) {
      return this.resume(current.id);
    }
    return this.executeInternal<TInput, TOutput>(input);
  }

  stage(input: SingleAgentRunInput): void {
    const { run, connectorId, capability, agentId, context } = input;
    if (!this.pendingExecutions.get(run.id)) {
      this.pendingExecutions.save({ runId: run.id, connectorId, capability, agentId, context, input: toJsonValue(input.input) });
    }
  }

  staged(input: SingleAgentRunInput): SingleAgentRunInput {
    const pending = this.pendingExecutions.get(input.run.id);
    return pending ? { run: input.run, ...pending, ...this.requirePayload(pending) } : input;
  }

  result(runId: Id): SingleAgentRunResult {
    const run = this.runs.get(runId);
    const connectorCall = run && this.lastCall(run);
    if (!run || !connectorCall) throw new Error(`Run has no connector receipt: ${runId}`);
    const ids = new Set(connectorCall.evidenceIds);
    return { run, connectorCall, evidence: this.evidence.list().filter(item => ids.has(item.id)) };
  }

  canCancel(runId: Id): boolean {
    const run = this.runs.get(runId);
    const call = run && this.lastCall(run);
    return !(call && (call.error?.code === "connector_outcome_unknown" ||
      (run?.status === "running" && call.status === "running" && call.effect !== "read")));
  }

  cancel(runId: Id, reason?: string): Run {
    const run = this.runs.get(runId);
    if (run?.status === "awaiting_approval") return this.rejectApproval(runId, { approverId: "desktop-user", reason });
    if (!this.canCancel(runId)) throw new Error("connector_outcome_unknown: 核对写入结果后才能取消。");
    const result = this.runs.cancel(runId, reason === undefined ? undefined : redactText(reason, new Set()));
    this.activeRuns.get(runId)?.abort();
    const call = this.lastCall(result);
    if (call?.status === "running") this.runs.recordConnectorCall?.({ ...call, status: "cancelled", finishedAt: this.clock.now() });
    return result;
  }

  async resume(runId: Id): Promise<SingleAgentRunResult> {
    const run = this.runs.get(runId);
    if (!run) throw new Error(`Run not found: ${runId}`);
    if (run.status === "completed") return this.result(runId);
    if (!["queued", "dispatched", "running", "failed"].includes(run.status)) throw new Error(`Run cannot be resumed: ${run.status}`);
    if (this.activeRuns.has(runId)) throw new Error(`Run is already executing: ${runId}`);
    const pending = this.pendingExecutions.get(runId);
    if (!pending) throw new Error(`Pending execution not found: ${runId}`);
    const input = { run, ...pending, ...this.requirePayload(pending) };
    const call = this.lastCall(run);
    const uncertain = call?.status === "running" || call?.error?.code === "connector_outcome_unknown";
    if (call && uncertain && call.effect !== "read") {
      const connector = this.connectors.get(call.connectorId);
      if (!connector) throw new Error(`Connector not found: ${call.connectorId}`);
      if (run.status === "failed") this.runs.transition(run.id, "queued");
      if (this.runs.get(run.id)?.status === "queued") this.runs.transition(run.id, "dispatched");
      if (this.runs.get(run.id)?.status === "dispatched") this.runs.transition(run.id, "running");
      this.runs.appendEvent({ type: "run.recovery_checked", eventId: `${call.id}:recovery_checked`,
        entityId: run.id, payload: { runId: run.id } });
      return this.invoke(input, { ...call, status: "running", error: undefined, finishedAt: undefined }, connector, true);
    }
    if (run.status === "failed") throw new Error(`Run cannot be resumed: ${run.status}`);
    // Approval is persisted separately from starting the connector. Only the
    // current attempt may use it, including a crash before the call was started.
    const approvedAttempt = run.status === "running" && run.approval.status === "approved" &&
      call?.id === callId(run, pending.connectorId, pending.capability);
    return this.executeInternal(input, approvedAttempt ? run.approval : undefined);
  }

  private lastCall(run: Run): ConnectorCall | undefined {
    return this.runs.listConnectorCalls?.(run.id).find(call => call.id === run.connectorCallIds.at(-1));
  }

  /** Approve a gated call and resume it through the normal connector path. */
  async approveAndResume<TOutput = unknown>(runId: Id, decision: ApprovalDecision): Promise<SingleAgentRunResult> {
    const current = this.requireAwaitingApproval(runId);
    const pending = this.pendingExecutions.get(runId);
    if (!pending) throw new Error(`Approval request not found: ${runId}`);
    const payload = this.requirePayload(pending);
    if (!this.connectors.has(pending.connectorId)) throw new Error(`Connector not found: ${pending.connectorId}`);
    const approval = this.approvalRecord(decision, "approved", payload);
    this.applyApproval(current, approval);
    return this.executeInternal<unknown, TOutput>({
      run: current,
      connectorId: pending.connectorId,
      capability: pending.capability,
      ...payload,
      agentId: pending.agentId,
    }, approval);
  }

  rejectApproval(runId: Id, decision: ApprovalDecision): Run {
    const current = this.requireAwaitingApproval(runId);
    const pending = this.pendingExecutions.get(runId);
    const approval = this.approvalRecord(decision, "rejected", this.pendingExecutions.getPayload?.(runId));
    const call = pending && {
      ...this.pendingCall(current, pending),
      status: "cancelled" as const,
      approval,
      finishedAt: approval.decidedAt,
    };
    const cancelled = this.applyApproval(current, approval, call);
    this.pendingExecutions.delete(runId);
    return cancelled;
  }

  private requireAwaitingApproval(runId: Id): Run {
    const run = this.runs.get(runId);
    if (run?.status !== "awaiting_approval") throw new Error(`Run is not awaiting approval: ${runId}`);
    return run;
  }

  private approvalRecord(decision: ApprovalDecision, status: "approved" | "rejected", payload?: PendingExecutionPayload): Run["approval"] {
    if (!decision.approverId.trim()) throw new Error("Approval decision requires an approver");
    return {
      required: true,
      status,
      approverId: decision.approverId,
      decidedAt: this.clock.now(),
      reason: decision.reason === undefined ? undefined : redactText(decision.reason, credentialValues(toJsonValue(payload))),
    };
  }

  private applyApproval(run: Run, approval: Run["approval"], call?: ConnectorCall): Run {
    if (this.runs.decideApproval) return this.runs.decideApproval(run.id, approval, call);
    if (!this.runs.setApproval) throw new Error("Run store does not support approval decisions");
    if (call) this.runs.recordConnectorCall?.(call);
    this.runs.setApproval(run.id, approval);
    if (approval.status === "rejected") return this.runs.cancel(run.id, approval.reason ?? "Approval rejected");
    const resumed = this.runs.transition(run.id, "running");
    this.runs.appendEvent({ type: "run.started", eventId: `${run.id}:approved:${run.retryCount}`, entityId: run.id, payload: { runId: run.id } });
    return resumed;
  }

  private requirePayload(pending: PendingExecution): PendingExecutionPayload {
    if (!pending.requiresRecovery) return { input: pending.input, context: pending.context };
    const payload = this.pendingExecutions.getPayload?.(pending.runId) ?? this.resolvePendingPayload?.(pending);
    if (!payload) throw new Error(`Authorized recovery payload required for Run: ${pending.runId}`);
    const expected = { input: pending.input, context: pending.context };
    if (hasRedactedCredential(toJsonValue(payload)) || isDeepStrictEqual(payload, expected)
      || !isDeepStrictEqual(summarizePendingPayload(payload), expected)) {
      throw new Error(`Recovery payload does not match pending execution: ${pending.runId}`);
    }
    return payload;
  }

  private pendingCall(run: Run, pending: PendingExecution): ConnectorCall {
    const id = callId(run, pending.connectorId, pending.capability);
    return this.runs.listConnectorCalls?.(run.id).find((call) => call.id === id) ?? {
      id,
      runId: run.id,
      connectorId: pending.connectorId,
      capability: pending.capability,
      status: "queued",
      input: summarizePendingPayload(pending).input,
      evidenceIds: [],
      approval: { ...run.approval },
    };
  }

  private async executeInternal<TInput, TOutput>(input: SingleAgentRunInput<TInput>, approval?: Run["approval"]): Promise<SingleAgentRunResult> {
    if (this.activeRuns.has(input.run.id)) throw new Error(`Run is already executing: ${input.run.id}`);
    const existing = this.runs.get(input.run.id);
    const pending = this.pendingExecutions.get(input.run.id);
    if (existing?.status === "awaiting_approval") {
      if (pending) return { run: existing, connectorCall: this.pendingCall(existing, pending), evidence: [] };
      throw new Error(`Run is awaiting approval: ${existing.id}`);
    }
    const current = existing ?? input.run;
    if (current.status === "completed") throw new Error(`Run already completed: ${current.id}`);
    if (!["queued", "dispatched", "running"].includes(current.status)) throw new Error(`Run is not executable from status: ${current.status}`);
    if (current.approval.status === "rejected" && pending) throw new Error(`Pending execution was rejected: ${current.id}`);
    const connector = this.connectors.get(input.connectorId);
    if (!connector) throw new Error(`Connector not found: ${input.connectorId}`);
    const capability = connector.describe().capabilities.find((item) => item.name === input.capability);
    if (!capability) throw new ConnectorError({ code: "capability_not_found",
      message: `Connector capability not found: ${input.capability}`, retryable: false });
    let request: { input: unknown; context: SingleAgentRunInput["context"] } = input;
    if (!approval && pending?.requiresRecovery && pending.connectorId === input.connectorId && pending.capability === input.capability) {
      const summary = summarizePendingPayload({ input: toJsonValue(input.input), context: input.context });
      if (!isDeepStrictEqual(summary, { input: pending.input, context: pending.context })) {
        throw new Error(`Request does not match pending execution: ${current.id}`);
      }
      request = this.requirePayload(pending);
    }
    if (!existing) {
      const duplicate = this.runs.getByIdempotencyKey(input.run.idempotencyKey);
      if (duplicate && duplicate.id !== input.run.id) {
        throw new Error(`Run idempotency key already belongs to another Run: ${input.run.id}`);
      }
      this.stage({ ...input, ...request });
      this.runs.create(input.run);
    }
    if (current.status === "queued") {
      this.runs.appendEvent({ type: "run.queued", eventId: `${current.id}:queued`, entityId: current.id, payload: { runId: current.id } });
      this.runs.transition(current.id, "dispatched");
      this.runs.appendEvent({ type: "run.dispatched", eventId: `${current.id}:dispatched`, entityId: current.id, payload: { runId: current.id } });
    }
    if (this.runs.get(input.run.id)?.status === "dispatched") {
      this.runs.transition(input.run.id, "running");
      this.runs.appendEvent({ type: "run.started", eventId: `${input.run.id}:started`, entityId: input.run.id, payload: { runId: input.run.id } });
    }

    // A fresh retry of an approval-gated operation requires a fresh decision.
    const policy = request.context.agent?.approvalPolicy;
    const highRisk = policy?.highRiskActions.some(action => action === input.capability ||
      action === `${input.connectorId}:${input.capability}`);
    const approvalRequired = !approval && (capability.requiresApproval || capability.access !== "read" || policy?.default === "human" ||
      highRisk || current.approval.required);
    const rawInput = toJsonValue(request.input);
    const credentials = credentialValues([rawInput, toJsonValue(request.context)]);
    const connectorCall: ConnectorCall = {
      id: callId(current, input.connectorId, input.capability),
      runId: input.run.id,
      connectorId: input.connectorId,
      capability: input.capability,
      effect: this.lastCall(current)?.effect === "write" || capability.access !== "read" ? "write" : "read",
      status: approvalRequired ? "queued" : "running",
      input: redactJson(rawInput, credentials),
      evidenceIds: [],
      approval: approval ?? (approvalRequired ? { required: true, status: "pending" } : { required: false, status: "not_required" }),
      startedAt: approvalRequired ? undefined : this.clock.now(),
    };

    this.pendingExecutions.save({
      runId: input.run.id,
      connectorId: input.connectorId,
      capability: input.capability,
      input: rawInput,
      context: request.context,
      agentId: input.agentId,
    });
    this.runs.recordConnectorCall?.(connectorCall);

    if (approvalRequired) {
      this.runs.setApproval?.(input.run.id, connectorCall.approval);
      this.runs.transition(input.run.id, "awaiting_approval");
      this.runs.appendEvent({ type: "run.awaiting_approval", eventId: `${connectorCall.id}:awaiting_approval`, entityId: input.run.id, payload: { runId: input.run.id, reason: "Connector capability requires human approval" } });
      return { run: this.runs.get(input.run.id)!, connectorCall, evidence: [] };
    }

    return this.invoke<TOutput>(input, connectorCall, connector, false, request);
  }

  private async invoke<TOutput>(
    input: SingleAgentRunInput, connectorCall: ConnectorCall, connector: ConnectorClient, reconcile: boolean,
    request: Pick<SingleAgentRunInput, "input" | "context"> = input,
  ): Promise<SingleAgentRunResult> {
    const controller = new AbortController();
    this.activeRuns.set(input.run.id, controller);
    const credentials = credentialValues([toJsonValue(request.input), toJsonValue(request.context)]);
    try {
      let savedEvidence: Evidence[];
      let output: JsonValue;
      try {
        const context = { ...request.context, runId: input.run.id };
        const supportsCancellation = connectorCall.effect === "read" && connector.describe().capabilities
          .some(capability => capability.name === input.capability && capability.supportsCancellation);
        if (supportsCancellation) {
          context.signal = context.signal ? AbortSignal.any([context.signal, controller.signal]) : controller.signal;
        }
        const callRequest = { capability: input.capability, input: request.input, context };
        const response = reconcile
          ? await connector.reconcile?.<unknown, TOutput>(callRequest)
          : await connector.call<unknown, TOutput>(callRequest);
        if (!response) throw new ConnectorError({ code: "connector_outcome_unknown",
          message: "宿主未能核对写入回执。可以再次核对，原写入不会被重送。", retryable: false });
        if (this.runs.get(input.run.id)?.status === "cancelled") return this.result(input.run.id);
        const evidence = (response.evidence ?? []).map((draft) => evidenceFromDraft(draft, input.run.id, input.agentId, this.clock));
        savedEvidence = evidence.map((item) => this.evidence.save(item));
        output = toJsonValue(response.output);
      } catch (error) {
        if (this.runs.get(input.run.id)?.status === "cancelled") return this.result(input.run.id);
        const failure = sanitizedError(error, credentials);
        connectorCall.status = "failed";
        connectorCall.finishedAt = this.clock.now();
        const known = failure instanceof ConnectorError ? failure.shape : undefined;
        const uncertain = reconcile || (connectorCall.effect !== "read" && known?.effect !== "not_applied");
        connectorCall.error = uncertain ? { code: "connector_outcome_unknown",
          message: "写入结果待确认 · " + failure.message, retryable: false } :
          { code: known?.code ?? "connector_failed", message: failure.message, retryable: known?.retryable ?? true };
        const failed = this.finishCall(connectorCall);
        if (failed.status === "cancelled") {
          this.pendingExecutions.delete(input.run.id);
          return { run: failed, connectorCall, evidence: [] };
        }
        if (reconcile) return { run: failed, connectorCall, evidence: [] };
        throw failure;
      }
      connectorCall.status = "completed";
      connectorCall.output = redactJson(output, new Set([...credentials, ...credentialValues(output)]));
      connectorCall.evidenceIds = savedEvidence.map((item) => item.id);
      connectorCall.finishedAt = this.clock.now();
      const completed = this.finishCall(connectorCall);
      this.pendingExecutions.delete(input.run.id);
      return { run: completed, connectorCall, evidence: savedEvidence };
    } finally {
      this.activeRuns.delete(input.run.id);
    }
  }

  private finishCall(call: ConnectorCall): Run {
    return this.runs.finishConnectorCall?.(call) ?? finishConnectorRun(this.runs, call);
  }
}

function callId(run: Run, connectorId: string, capability: string): Id {
  const base = `${run.id}:${connectorId}:${capability}`;
  return run.retryCount ? `${base}:retry:${run.retryCount}` : base;
}

export function evidenceFromDraft(draft: EvidenceDraft, runId: Id, createdBy: Id | undefined, clock: Clock): Evidence {
  const normalizedResult = toJsonValue(draft.normalizedResult ?? draft.content);
  const digest = createHash("sha256").update(JSON.stringify({ source: draft.sourceRef, normalizedResult })).digest("hex");
  const status: EvidenceStatus = "normalized";
  return {
    id: `evidence-${digest.slice(0, 16)}`,
    sourceRef: {
      id: draft.sourceRef,
      type: draft.sourceType,
      uri: draft.sourceRef,
      location: draft.sourceLocation ? { path: draft.sourceLocation } : undefined,
    },
    producedAt: clock.now(),
    content: typeof draft.content === "string" ? draft.content : undefined,
    normalizedResult,
    rawResultRef: draft.rawResultRef,
    observationType: draft.observationType.toLowerCase(),
    authority: draft.provider,
    coverage: { status: "unknown", ...(draft.coverage as Record<string, unknown>) } as Evidence["coverage"],
    limitations: draft.limitations ?? [],
    unknowns: draft.unknowns ?? [],
    digest,
    parentEvidenceIds: [],
    status,
    createdBy,
    sync: { status: "local", version: 1 },
  };
}

function sanitizedError(error: unknown, credentials: Set<string>): Error {
  if (error instanceof ConnectorError) {
    const details = error.shape.details && toJsonValue(error.shape.details) as Record<string, JsonValue>;
    const known = new Set([...credentials, ...credentialValues(details ?? null)]);
    return new ConnectorError({
      ...error.shape,
      message: redactText(error.shape.message, known),
      details: details && redactJson(details, known) as Record<string, JsonValue>,
    });
  }
  const result = new Error(redactText(error instanceof Error ? error.message : String(error), credentials));
  if (error instanceof Error) result.name = error.name;
  return result;
}

export { createQueuedRun };
