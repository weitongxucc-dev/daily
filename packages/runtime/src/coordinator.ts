import { createHash } from "node:crypto";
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
import { type Clock, createQueuedRun, type RunStore, systemClock } from "./index.ts";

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

/** Executes one Connector call while preserving Run and Evidence lineage. */
export class SingleAgentRunCoordinator {
  private readonly runs: RunStore;
  private readonly evidence: EvidenceStore;
  private readonly connectors: ReadonlyMap<string, ConnectorClient>;
  private readonly clock: Clock;

  constructor(
    runs: RunStore,
    evidence: EvidenceStore,
    connectors: ReadonlyMap<string, ConnectorClient>,
    clock: Clock = systemClock,
  ) {
    this.runs = runs;
    this.evidence = evidence;
    this.connectors = connectors;
    this.clock = clock;
  }

  async execute<TInput, TOutput>(input: SingleAgentRunInput<TInput>): Promise<SingleAgentRunResult> {
    const connector = this.connectors.get(input.connectorId);
    if (!connector) throw new Error(`Connector not found: ${input.connectorId}`);
    const existing = this.runs.get(input.run.id);
    if (!existing) this.runs.create(input.run);
    const current = this.runs.get(input.run.id)!;
    if (current.status === "completed") throw new Error(`Run already completed: ${current.id}`);
    // A persisted running Run may have been interrupted by a client restart.
    // Re-issuing the connector call is safe because the request carries the
    // same idempotency key and the Run store deduplicates its lineage.
    if (!['queued', 'dispatched', 'running'].includes(current.status)) throw new Error(`Run is not executable from status: ${current.status}`);
    if (current.status === "queued") {
      this.runs.appendEvent({ type: "run.queued", eventId: `${current.id}:queued`, entityId: current.id, payload: { runId: current.id } });
      this.runs.transition(current.id, "dispatched");
      this.runs.appendEvent({ type: "run.dispatched", eventId: `${current.id}:dispatched`, entityId: current.id, payload: { runId: current.id } });
    }
    if (this.runs.get(input.run.id)?.status === "dispatched") {
      this.runs.transition(input.run.id, "running");
      this.runs.appendEvent({ type: "run.started", eventId: `${input.run.id}:started`, entityId: input.run.id, payload: { runId: input.run.id } });
    }

    const connectorCall: ConnectorCall = {
      id: `${input.run.id}:${input.connectorId}:${input.capability}`,
      runId: input.run.id,
      connectorId: input.connectorId,
      capability: input.capability,
      status: "running",
      input: toJsonValue(input.input),
      evidenceIds: [],
      approval: { required: false, status: "not_required" },
      startedAt: this.clock.now(),
    };

    try {
      const response = await connector.call<TInput, TOutput>({
        capability: input.capability,
        input: input.input,
        context: { ...input.context, runId: input.run.id },
      });
      const evidence = (response.evidence ?? []).map((draft) => evidenceFromDraft(draft, input.run.id, input.agentId, this.clock));
      const savedEvidence = evidence.map((item) => this.evidence.save(item));
      this.runs.attachOutputEvidence(input.run.id, savedEvidence.map((item) => item.id));
      connectorCall.status = "completed";
      connectorCall.output = toJsonValue(response.output);
      connectorCall.evidenceIds = savedEvidence.map((item) => item.id);
      connectorCall.finishedAt = this.clock.now();
      const currentAfterCall = this.runs.get(input.run.id);
      if (currentAfterCall?.status === "cancelled") {
        return { run: currentAfterCall, connectorCall, evidence: savedEvidence };
      }
      const completed = this.runs.transition(input.run.id, "completed");
      this.runs.appendEvent({ type: "run.completed", eventId: `${input.run.id}:completed`, entityId: input.run.id, payload: { runId: input.run.id } });
      return { run: completed, connectorCall, evidence: savedEvidence };
    } catch (error) {
      const cancelled = this.runs.get(input.run.id);
      if (cancelled?.status === "cancelled") {
        return { run: cancelled, connectorCall, evidence: [] };
      }
      connectorCall.status = "failed";
      connectorCall.finishedAt = this.clock.now();
      connectorCall.error = { code: "connector_failed", message: error instanceof Error ? error.message : String(error), retryable: true };
      this.runs.recordError(input.run.id, connectorCall.error!);
      this.runs.transition(input.run.id, "failed");
      this.runs.appendEvent({ type: "run.failed", eventId: `${input.run.id}:failed`, entityId: input.run.id, payload: { runId: input.run.id } });
      throw error;
    }
  }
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

function toJsonValue(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as JsonValue;
}

export { createQueuedRun };
