import type { ConnectorCall, DomainEvent, Id, ISODateTime, Run, RunError, RunStatus, SquadExecutionStrategy, SquadRun } from '../../contracts/src/index.ts';
import { InMemoryConnectorCallStore } from './connector-call-store.ts';

export interface Clock {
  now(): ISODateTime;
}

export const systemClock: Clock = {
  now: () => new Date().toISOString(),
};

const allowedRunTransitions: Record<RunStatus, readonly RunStatus[]> = {
  deferred: ['queued', 'cancelled'],
  queued: ['dispatched', 'cancelled', 'failed'],
  dispatched: ['running', 'cancelled', 'failed'],
  running: ['awaiting_approval', 'completed', 'failed', 'cancelled', 'blocked', 'superseded'],
  awaiting_approval: ['running', 'completed', 'failed', 'cancelled', 'blocked'],
  completed: ['superseded'],
  failed: ['queued', 'cancelled', 'superseded'],
  cancelled: ['queued', 'superseded'],
  blocked: ['queued', 'cancelled', 'superseded'],
  superseded: [],
};

export function canTransitionRun(from: RunStatus, to: RunStatus): boolean {
  return allowedRunTransitions[from].includes(to);
}

export class InvalidRunTransitionError extends Error {
  public readonly from: RunStatus;
  public readonly to: RunStatus;

  constructor(from: RunStatus, to: RunStatus) {
    super(`Invalid Run transition from ${from} to ${to}`);
    this.from = from;
    this.to = to;
    this.name = 'InvalidRunTransitionError';
  }
}

export interface RunStore {
  create(run: Run): Run;
  list(): readonly Run[];
  get(id: Id): Run | undefined;
  getByIdempotencyKey(key: string): Run | undefined;
  attachOutputEvidence(id: Id, evidenceIds: readonly Id[]): Run;
  recordError(id: Id, error: RunError): Run;
  transition(id: Id, status: RunStatus): Run;
  /** Update approval metadata when the store supports it. */
  setApproval?(id: Id, approval: Run['approval']): Run;
  decideApproval?(id: Id, approval: Run['approval'], call?: ConnectorCall): Run;
  recordConnectorCall?(call: ConnectorCall): Run;
  finishConnectorCall?(call: ConnectorCall): Run;
  listConnectorCalls?(id: Id): readonly ConnectorCall[];
  retry(id: Id, reason?: string): Run;
  cancel(id: Id, reason?: string): Run;
  recoverable(): readonly Run[];
  appendEvent(event: DomainEvent): boolean;
  events(): readonly DomainEvent[];
}

/**
 * A dependency-free in-memory store for the first desktop prototype.
 * A durable SQLite-backed implementation can satisfy the same interface later.
 */
export class InMemoryRunStore implements RunStore {
  private readonly runs = new Map<Id, Run>();
  private readonly idempotencyKeys = new Map<string, Id>();
  private readonly eventLog: DomainEvent[] = [];
  private readonly seenEventIds = new Set<string>();
  private readonly connectorCalls = new InMemoryConnectorCallStore();
  private readonly clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.clock = clock;
  }

  create(run: Run): Run {
    const existingId = this.idempotencyKeys.get(run.idempotencyKey);
    if (existingId) {
      const existing = this.runs.get(existingId);
      if (existing) return existing;
    }

    if (this.runs.has(run.id)) throw new Error(`Run already exists: ${run.id}`);
    const stored = { ...run, connectorCallIds: [...(run.connectorCallIds ?? [])], retryCount: run.retryCount ?? 0, createdAt: run.createdAt || this.clock.now(), updatedAt: run.updatedAt || this.clock.now() };
    this.runs.set(stored.id, stored);
    this.idempotencyKeys.set(stored.idempotencyKey, stored.id);
    return stored;
  }

  list(): readonly Run[] {
    return [...this.runs.keys()].map((id) => this.get(id)!);
  }

  get(id: Id): Run | undefined {
    const run = this.runs.get(id);
    return run ? { ...run, approval: { ...run.approval }, connectorCallIds: [...run.connectorCallIds], outputEvidenceIds: [...run.outputEvidenceIds] } : undefined;
  }

  getByIdempotencyKey(key: string): Run | undefined {
    const id = this.idempotencyKeys.get(key);
    return id ? this.get(id) : undefined;
  }

  attachOutputEvidence(id: Id, evidenceIds: readonly Id[]): Run {
    const current = this.runs.get(id);
    if (!current) throw new Error(`Run not found: ${id}`);
    const outputEvidenceIds = [...new Set([...current.outputEvidenceIds, ...evidenceIds])];
    const updated = { ...current, outputEvidenceIds, updatedAt: this.clock.now() };
    this.runs.set(id, updated);
    return this.get(id)!;
  }

  recordError(id: Id, error: RunError): Run {
    const current = this.runs.get(id);
    if (!current) throw new Error(`Run not found: ${id}`);
    const updated = { ...current, error: cloneRunError(error), updatedAt: this.clock.now() };
    this.runs.set(id, updated);
    return this.get(id)!;
  }

  transition(id: Id, status: RunStatus): Run {
    const current = this.runs.get(id);
    if (!current) throw new Error(`Run not found: ${id}`);
    if (current.status === status) return this.get(id)!;
    if (!canTransitionRun(current.status, status)) throw new InvalidRunTransitionError(current.status, status);

    const now = this.clock.now();
    const updated: Run = {
      ...current,
      status,
      approval: status === 'awaiting_approval'
        ? { ...current.approval, required: true, status: 'pending' }
        : status === 'running' && current.status === 'awaiting_approval'
          ? { ...current.approval, required: true, status: 'approved' }
          : current.approval,
      startedAt: current.startedAt ?? (status === 'running' ? now : undefined),
      finishedAt: ['completed', 'failed', 'cancelled', 'superseded'].includes(status) ? now : current.finishedAt,
      ...(status === 'completed' && { error: undefined }),
      updatedAt: now,
    };
    this.runs.set(id, updated);
    return this.get(id)!;
  }

  setApproval(id: Id, approval: Run['approval']): Run {
    const current = this.runs.get(id);
    if (!current) throw new Error(`Run not found: ${id}`);
    const updated = { ...current, approval: { ...approval }, updatedAt: this.clock.now() };
    this.runs.set(id, updated);
    return this.get(id)!;
  }

  decideApproval(id: Id, approval: Run['approval'], call?: ConnectorCall): Run {
    const current = this.get(id);
    if (current?.status !== 'awaiting_approval') throw new Error(`Run is not awaiting approval: ${id}`);
    if (approval.status !== 'approved' && approval.status !== 'rejected') throw new Error('Expected a final approval decision');
    if (call && call.runId !== id) throw new Error('Connector Call belongs to a different Run');
    if (call) this.recordConnectorCall(call);
    this.setApproval(id, approval);
    const rejected = approval.status === 'rejected';
    const updated = this.transition(id, rejected ? 'cancelled' : 'running');
    this.appendEvent({
      type: rejected ? 'run.cancelled' : 'run.started',
      eventId: rejected ? `${id}:approval-rejected:${current.retryCount}` : `${id}:approved:${current.retryCount}`,
      entityId: id,
      payload: { runId: id, reason: approval.reason ?? (rejected ? 'Approval rejected' : undefined) },
    });
    return updated;
  }

  recordConnectorCall(call: ConnectorCall, touchRun = true): Run {
    const current = this.runs.get(call.runId);
    if (!current) throw new Error(`Run not found: ${call.runId}`);
    this.connectorCalls.save(call);
    const connectorCallIds = [...new Set([...current.connectorCallIds, call.id])];
    this.runs.set(current.id, { ...current, connectorCallIds, updatedAt: touchRun ? this.clock.now() : current.updatedAt });
    return this.get(current.id)!;
  }

  listConnectorCalls(id: Id): readonly ConnectorCall[] {
    return this.connectorCalls.listByRunId(id);
  }

  finishConnectorCall(call: ConnectorCall): Run {
    return finishConnectorRun(this, call);
  }

  retry(id: Id, reason?: string): Run {
    const current = this.runs.get(id);
    if (!current) throw new Error(`Run not found: ${id}`);
    if (current.status === 'queued') return this.get(id)!;
    if (current.approval.status === 'rejected') throw new Error('Run approval was rejected');
    if (!['failed', 'cancelled', 'blocked'].includes(current.status)) {
      throw new InvalidRunTransitionError(current.status, 'queued');
    }
    this.transition(id, 'queued');
    const queued = this.runs.get(id)!;
    const approval: Run['approval'] = queued.approval.required ? { required: true, status: 'pending' } : queued.approval;
    const updated = { ...queued, approval, retryCount: (queued.retryCount ?? 0) + 1, error: undefined, finishedAt: undefined, updatedAt: this.clock.now() };
    this.runs.set(id, updated);
    this.appendEvent({ type: 'run.retrying', eventId: `${id}:retrying:${updated.retryCount}`, entityId: id, payload: { runId: id, retryCount: updated.retryCount, reason } });
    return this.get(id)!;
  }

  cancel(id: Id, reason = 'cancelled by user'): Run {
    const current = this.runs.get(id);
    if (!current) throw new Error(`Run not found: ${id}`);
    if (current.status === 'cancelled') return this.get(id)!;
    this.transition(id, 'cancelled');
    this.appendEvent({ type: 'run.cancelled', eventId: `${id}:cancelled`, entityId: id, payload: { runId: id, reason } });
    return this.get(id)!;
  }

  recoverable(): readonly Run[] {
    return this.list().filter((run) => run.status === 'queued' || run.status === 'running' || run.status === 'awaiting_approval');
  }

  appendEvent(event: DomainEvent): boolean {
    if (this.seenEventIds.has(event.eventId)) return false;
    this.seenEventIds.add(event.eventId);
    this.eventLog.push(event);
    return true;
  }

  events(): readonly DomainEvent[] {
    return this.eventLog.map((event) => ({ ...event }));
  }
}

/** Apply the terminal call and Run changes together in the durable Run store. */
export function finishConnectorRun(store: RunStore, call: ConnectorCall): Run {
  const { runId, status, error } = call;
  const run = store.get(runId);
  if (!run) throw new Error(`Run not found: ${runId}`);
  if (status !== 'completed' && (status !== 'failed' || !error)) throw new Error('Expected a terminal Connector Call');
  if (run.status !== 'cancelled' && !canTransitionRun(run.status, status)) throw new InvalidRunTransitionError(run.status, status);
  store.recordConnectorCall?.(call);
  if (status === 'completed') store.attachOutputEvidence(runId, call.evidenceIds);
  if (run.status === 'cancelled') return store.get(runId)!;
  if (error) store.recordError(runId, error);
  const updated = store.transition(runId, status);
  const suffix = run.retryCount ? `:retry:${run.retryCount}` : '';
  store.appendEvent({ type: `run.${status}`, eventId: `${runId}:${status}${suffix}`, entityId: runId, payload: { runId } });
  return updated;
}

export interface RunFactoryInput {
  id: Id;
  issueId: Id;
  idempotencyKey: string;
  agentId?: Id;
  runtimeId?: Id;
  parentRunId?: Id;
  squadRunId?: Id;
  role?: string;
  sequence?: number;
  executionStrategy?: SquadExecutionStrategy;
  trigger?: Run['trigger'];
  inputContextDigest?: string;
}

export function createQueuedRun(input: RunFactoryInput, clock: Clock = systemClock): Run {
  const timestamp = clock.now();
  return {
    id: input.id,
    issueId: input.issueId,
    agentId: input.agentId,
    runtimeId: input.runtimeId,
    parentRunId: input.parentRunId,
    squadRunId: input.squadRunId,
    role: input.role,
    sequence: input.sequence,
    executionStrategy: input.executionStrategy,
    status: 'queued',
    trigger: input.trigger ?? { kind: 'manual' },
    inputContextDigest: input.inputContextDigest,
    connectorCallIds: [],
    outputEvidenceIds: [],
    approval: { required: false, status: 'not_required' },
    idempotencyKey: input.idempotencyKey,
    retryCount: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export interface SquadRunFactoryInput {
  id: Id;
  issueId: Id;
  idempotencyKey: string;
  squadId?: Id;
  parentRunId?: Id;
  strategy: SquadExecutionStrategy;
}

export function createQueuedSquadRun(input: SquadRunFactoryInput, clock: Clock = systemClock): SquadRun {
  const timestamp = clock.now();
  return {
    id: input.id,
    issueId: input.issueId,
    squadId: input.squadId,
    parentRunId: input.parentRunId,
    strategy: input.strategy,
    status: 'queued',
    childRunIds: [],
    childRunStatuses: {},
    childRunErrors: {},
    summaryOutputEvidenceIds: [],
    idempotencyKey: input.idempotencyKey,
    retryCount: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function cloneRunError(error: RunError): RunError {
  return { ...error, details: error.details === undefined ? undefined : JSON.parse(JSON.stringify(error.details)) };
}

export * from './squad-store.ts';
export * from './squad-coordinator.ts';
export * from './connector-call-store.ts';
export * from './engagement-domain.ts';
export * from './engagement-domain-store.ts';
