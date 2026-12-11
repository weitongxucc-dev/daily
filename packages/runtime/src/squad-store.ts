import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Clock } from './index.ts';
import { systemClock } from './index.ts';
import type { Id, RunError, RunStatus, Squad, SquadRun, SquadRunStatus } from '../../contracts/src/index.ts';

export interface SquadStore {
  create(squad: Squad): Squad;
  list(): readonly Squad[];
  get(id: Id): Squad | undefined;
}

export class InMemorySquadStore implements SquadStore {
  private readonly squads = new Map<Id, Squad>();

  create(squad: Squad): Squad {
    validateSquad(squad);
    if (this.squads.has(squad.id)) throw new Error(`Squad already exists: ${squad.id}`);
    const stored = cloneSquad(squad);
    this.squads.set(stored.id, stored);
    return cloneSquad(stored);
  }

  list(): readonly Squad[] {
    return [...this.squads.values()].map(cloneSquad);
  }

  get(id: Id): Squad | undefined {
    const squad = this.squads.get(id);
    return squad ? cloneSquad(squad) : undefined;
  }
}

export interface SquadRunStore {
  create(run: SquadRun): SquadRun;
  list(): readonly SquadRun[];
  get(id: Id): SquadRun | undefined;
  getByIdempotencyKey(key: string): SquadRun | undefined;
  attachChildRuns(id: Id, childRunIds: readonly Id[]): SquadRun;
  recordChildRun(id: Id, childRunId: Id, status: RunStatus, error?: RunError): SquadRun;
  attachSummaryOutputEvidence(id: Id, evidenceIds: readonly Id[]): SquadRun;
  transition(id: Id, status: SquadRunStatus): SquadRun;
  recordError(id: Id, error: RunError): SquadRun;
  retry(id: Id, reason?: string): SquadRun;
  cancel(id: Id, reason?: string): SquadRun;
  recoverable(): readonly SquadRun[];
}

const allowedSquadRunTransitions: Record<SquadRunStatus, readonly SquadRunStatus[]> = {
  queued: ['running', 'failed', 'cancelled'],
  running: ['completed', 'failed', 'cancelled', 'blocked', 'superseded'],
  completed: ['superseded'],
  failed: ['queued', 'cancelled', 'superseded'],
  cancelled: ['queued', 'superseded'],
  blocked: ['queued', 'cancelled', 'superseded'],
  superseded: [],
};

export function canTransitionSquadRun(from: SquadRunStatus, to: SquadRunStatus): boolean {
  return from === to || allowedSquadRunTransitions[from].includes(to);
}

export class InvalidSquadRunTransitionError extends Error {
  readonly from: SquadRunStatus;
  readonly to: SquadRunStatus;

  constructor(from: SquadRunStatus, to: SquadRunStatus) {
    super(`Invalid Squad Run transition from ${from} to ${to}`);
    this.from = from;
    this.to = to;
    this.name = 'InvalidSquadRunTransitionError';
  }
}

export class InMemorySquadRunStore implements SquadRunStore {
  private readonly runs = new Map<Id, SquadRun>();
  private readonly idempotencyKeys = new Map<string, Id>();
  private readonly clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.clock = clock;
  }

  create(run: SquadRun): SquadRun {
    const existingId = this.idempotencyKeys.get(run.idempotencyKey);
    if (existingId) return this.get(existingId)!;
    if (this.runs.has(run.id)) throw new Error(`Squad Run already exists: ${run.id}`);
    const stored = {
      ...cloneSquadRun(run),
      childRunStatuses: { ...(run.childRunStatuses ?? {}) },
      childRunErrors: cloneRunErrors(run.childRunErrors ?? {}),
      retryCount: run.retryCount ?? 0,
      createdAt: run.createdAt || this.clock.now(),
      updatedAt: run.updatedAt || this.clock.now(),
    };
    this.runs.set(stored.id, stored);
    this.idempotencyKeys.set(stored.idempotencyKey, stored.id);
    return this.get(stored.id)!;
  }

  list(): readonly SquadRun[] {
    return [...this.runs.values()].map(cloneSquadRun);
  }

  get(id: Id): SquadRun | undefined {
    const run = this.runs.get(id);
    return run ? cloneSquadRun(run) : undefined;
  }

  getByIdempotencyKey(key: string): SquadRun | undefined {
    const id = this.idempotencyKeys.get(key);
    return id ? this.get(id) : undefined;
  }

  attachChildRuns(id: Id, childRunIds: readonly Id[]): SquadRun {
    const current = this.require(id);
    const childRunStatuses = { ...current.childRunStatuses };
    for (const childRunId of childRunIds) {
      if (!childRunStatuses[childRunId]) childRunStatuses[childRunId] = 'queued';
    }
    const updated = { ...current, childRunIds: [...new Set([...current.childRunIds, ...childRunIds])], childRunStatuses, updatedAt: this.clock.now() };
    this.runs.set(id, updated);
    return this.get(id)!;
  }

  recordChildRun(id: Id, childRunId: Id, status: RunStatus, error?: RunError): SquadRun {
    const current = this.require(id);
    if (!current.childRunIds.includes(childRunId)) throw new Error(`Run ${childRunId} is not a child of Squad Run ${id}`);
    const childRunStatuses = { ...current.childRunStatuses, [childRunId]: status };
    const childRunErrors = { ...current.childRunErrors };
    if (error) childRunErrors[childRunId] = cloneRunError(error);
    else delete childRunErrors[childRunId];
    const updated = { ...current, childRunStatuses, childRunErrors, updatedAt: this.clock.now() };
    this.runs.set(id, updated);
    return this.get(id)!;
  }

  attachSummaryOutputEvidence(id: Id, evidenceIds: readonly Id[]): SquadRun {
    const current = this.require(id);
    const updated = { ...current, summaryOutputEvidenceIds: [...new Set([...current.summaryOutputEvidenceIds, ...evidenceIds])], updatedAt: this.clock.now() };
    this.runs.set(id, updated);
    return this.get(id)!;
  }

  transition(id: Id, status: SquadRunStatus): SquadRun {
    const current = this.require(id);
    if (current.status === status) return this.get(id)!;
    if (!canTransitionSquadRun(current.status, status)) throw new InvalidSquadRunTransitionError(current.status, status);
    const updated = { ...current, status, updatedAt: this.clock.now() };
    this.runs.set(id, updated);
    return this.get(id)!;
  }

  recordError(id: Id, error: RunError): SquadRun {
    const current = this.require(id);
    const updated = { ...current, error: cloneRunError(error), updatedAt: this.clock.now() };
    this.runs.set(id, updated);
    return this.get(id)!;
  }

  retry(id: Id, reason?: string): SquadRun {
    const current = this.require(id);
    if (current.status === 'queued') return this.get(id)!;
    if (!['failed', 'cancelled', 'blocked'].includes(current.status)) {
      throw new InvalidSquadRunTransitionError(current.status, 'queued');
    }
    this.transition(id, 'queued');
    const queued = this.runs.get(id)!;
    const updated = { ...queued, retryCount: (queued.retryCount ?? 0) + 1, error: undefined, updatedAt: this.clock.now() };
    this.runs.set(id, updated);
    return this.get(id)!;
  }

  cancel(id: Id, reason = 'cancelled by user'): SquadRun {
    const current = this.require(id);
    if (current.status === 'cancelled') return this.get(id)!;
    this.transition(id, 'cancelled');
    return this.get(id)!;
  }

  recoverable(): readonly SquadRun[] {
    return this.list().filter((run) => run.status === 'queued' || run.status === 'running');
  }

  private require(id: Id): SquadRun {
    const run = this.runs.get(id);
    if (!run) throw new Error(`Squad Run not found: ${id}`);
    return run;
  }
}

interface SquadSnapshot {
  version: 1;
  squads: Squad[];
}

export class JsonFileSquadStore implements SquadStore {
  private readonly memory = new InMemorySquadStore();
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.restore();
  }

  create(squad: Squad): Squad {
    const created = this.memory.create(squad);
    this.persist();
    return created;
  }

  list(): readonly Squad[] {
    return this.memory.list();
  }

  get(id: Id): Squad | undefined {
    return this.memory.get(id);
  }

  private restore(): void {
    if (!existsSync(this.filePath)) return;
    const snapshot = JSON.parse(readFileSync(this.filePath, 'utf8')) as SquadSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.squads)) throw new Error(`Unsupported Squad snapshot: ${this.filePath}`);
    for (const squad of snapshot.squads) this.memory.create(squad);
  }

  private persist(): void {
    writeAtomic(this.filePath, { version: 1, squads: this.memory.list() });
  }
}

interface SquadRunSnapshot {
  version: 1;
  runs: SquadRun[];
}

export class JsonFileSquadRunStore implements SquadRunStore {
  private readonly memory: InMemorySquadRunStore;
  private readonly filePath: string;

  constructor(filePath: string, clock: Clock = systemClock) {
    this.filePath = filePath;
    this.memory = new InMemorySquadRunStore(clock);
    this.restore();
  }

  create(run: SquadRun): SquadRun {
    const created = this.memory.create(run);
    this.persist();
    return created;
  }

  list(): readonly SquadRun[] {
    return this.memory.list();
  }

  get(id: Id): SquadRun | undefined {
    return this.memory.get(id);
  }

  getByIdempotencyKey(key: string): SquadRun | undefined {
    return this.memory.getByIdempotencyKey(key);
  }

  attachChildRuns(id: Id, childRunIds: readonly Id[]): SquadRun {
    const updated = this.memory.attachChildRuns(id, childRunIds);
    this.persist();
    return updated;
  }

  recordChildRun(id: Id, childRunId: Id, status: RunStatus, error?: RunError): SquadRun {
    const updated = this.memory.recordChildRun(id, childRunId, status, error);
    this.persist();
    return updated;
  }

  attachSummaryOutputEvidence(id: Id, evidenceIds: readonly Id[]): SquadRun {
    const updated = this.memory.attachSummaryOutputEvidence(id, evidenceIds);
    this.persist();
    return updated;
  }

  transition(id: Id, status: SquadRunStatus): SquadRun {
    const updated = this.memory.transition(id, status);
    this.persist();
    return updated;
  }

  recordError(id: Id, error: RunError): SquadRun {
    const updated = this.memory.recordError(id, error);
    this.persist();
    return updated;
  }

  retry(id: Id, reason?: string): SquadRun {
    const updated = this.memory.retry(id, reason);
    this.persist();
    return updated;
  }

  cancel(id: Id, reason?: string): SquadRun {
    const updated = this.memory.cancel(id, reason);
    this.persist();
    return updated;
  }

  recoverable(): readonly SquadRun[] {
    return this.memory.recoverable();
  }

  private restore(): void {
    if (!existsSync(this.filePath)) return;
    const snapshot = JSON.parse(readFileSync(this.filePath, 'utf8')) as SquadRunSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.runs)) throw new Error(`Unsupported Squad Run snapshot: ${this.filePath}`);
    for (const run of snapshot.runs) this.memory.create(run);
  }

  private persist(): void {
    writeAtomic(this.filePath, { version: 1, runs: this.memory.list() });
  }
}

export function validateSquad(squad: Squad): void {
  if (!squad.id.trim()) throw new Error('Squad ID is required');
  if (!squad.issueId.trim()) throw new Error('Squad Issue ID is required');
  if (!['sequential', 'parallel'].includes(squad.strategy)) throw new Error(`Unsupported Squad strategy: ${squad.strategy}`);
  if (squad.members.length === 0) throw new Error('Squad must have at least one member');
  const agentIds = new Set<Id>();
  const orders = new Set<number>();
  for (const member of squad.members) {
    if (!member.agentId.trim()) throw new Error('Squad member Agent ID is required');
    if (agentIds.has(member.agentId)) throw new Error(`Squad member Agent is duplicated: ${member.agentId}`);
    if (!member.role.trim()) throw new Error(`Squad member role is required: ${member.agentId}`);
    if (!Number.isInteger(member.order) || member.order < 0) throw new Error(`Squad member order is invalid: ${member.agentId}`);
    if (orders.has(member.order)) throw new Error(`Squad member order is duplicated: ${member.order}`);
    agentIds.add(member.agentId);
    orders.add(member.order);
  }
  if (squad.agentIds && (squad.agentIds.length !== squad.members.length || squad.agentIds.some((id) => !agentIds.has(id)))) {
    throw new Error('Squad agentIds must match members');
  }
}

function cloneSquad(squad: Squad): Squad {
  return { ...squad, members: squad.members.map((member) => ({ ...member })), agentIds: squad.agentIds ? [...squad.agentIds] : undefined };
}

function cloneSquadRun(run: SquadRun): SquadRun {
  return {
    ...run,
    inputAgentIds: run.inputAgentIds && [...run.inputAgentIds],
    childRunIds: [...run.childRunIds],
    childRunStatuses: { ...(run.childRunStatuses ?? {}) },
    childRunErrors: cloneRunErrors(run.childRunErrors ?? {}),
    summaryOutputEvidenceIds: [...run.summaryOutputEvidenceIds],
    error: run.error ? cloneRunError(run.error) : undefined,
  };
}

function cloneRunError(error: RunError): RunError {
  return { ...error, details: error.details === undefined ? undefined : JSON.parse(JSON.stringify(error.details)) };
}

function cloneRunErrors(errors: Record<Id, RunError>): Record<Id, RunError> {
  return Object.fromEntries(Object.entries(errors).map(([id, error]) => [id, cloneRunError(error)]));
}

function writeAtomic(filePath: string, value: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, JSON.stringify(value, null, 2), 'utf8');
  renameSync(temporaryPath, filePath);
}
