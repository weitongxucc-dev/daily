import type { ConnectorCallRequest } from '../../connectors/src/contracts.ts';
import type { Evidence, Id, Run, RunError, SquadRun } from '../../contracts/src/index.ts';
import { createQueuedRun, type RunStore, type Clock, systemClock } from './index.ts';
import { SingleAgentRunCoordinator, type ApprovalDecision, type SingleAgentRunInput } from './coordinator.ts';
import { type SquadRunStore } from './squad-store.ts';

export interface SquadAgentTask<TInput = unknown> {
  agentId: Id;
  role: string;
  order: number;
  runId?: Id;
  connectorId: string;
  capability: string;
  input: TInput;
  context: Omit<ConnectorCallRequest<TInput>['context'], 'runId'>;
  inputContextDigest?: string;
}

export interface SquadRunInput {
  squadRun: SquadRun;
  assignments: readonly SquadAgentTask[];
}

export interface SquadRunError {
  agentId: Id;
  runId: Id;
  error: RunError;
}

export interface SquadRunResult {
  squadRun: SquadRun;
  childRuns: readonly Run[];
  summaryOutputEvidenceIds: readonly Id[];
  errors: readonly SquadRunError[];
}

export interface SquadAgentRunResult {
  run: Run;
  evidence: readonly Evidence[];
}

/** Coordinates child Agent Runs while delegating each actual call to the single-agent coordinator. */
export class SquadRunCoordinator {
  private readonly runs: RunStore;
  private readonly squadRuns: SquadRunStore;
  private readonly singleAgent: SingleAgentRunCoordinator;
  private readonly clock: Clock;
  private readonly activePlans = new Set<Id>();

  constructor(
    runs: RunStore,
    squadRuns: SquadRunStore,
    singleAgent: SingleAgentRunCoordinator,
    clock: Clock = systemClock,
  ) {
    this.runs = runs;
    this.squadRuns = squadRuns;
    this.singleAgent = singleAgent;
    this.clock = clock;
  }

  async execute(input: SquadRunInput): Promise<SquadRunResult> {
    const id = input.squadRun.id;
    if (this.activePlans.has(id)) throw new Error(`Squad Run is already executing: ${id}`);
    this.activePlans.add(id);
    try {
      return await this.executePlan(input);
    } finally {
      this.activePlans.delete(id);
    }
  }

  private async executePlan(input: SquadRunInput): Promise<SquadRunResult> {
    validateSquadRunInput(input);
    const existing = this.squadRuns.get(input.squadRun.id);
    if (!existing) this.squadRuns.create(input.squadRun);
    let current = this.squadRuns.get(input.squadRun.id)!;
    if (current.status === 'completed') return this.collectResult(current.id);
    if (!['queued', 'running'].includes(current.status)) throw new Error(`Squad Run is not executable from status: ${current.status}`);

    const assignments = [...input.assignments].sort((left, right) => left.order - right.order);
    const children = assignments.map((assignment) => this.ensureChildRun(current, assignment));
    for (const [index, child] of children.entries()) {
      if (child.status === 'queued') this.singleAgent.stage(childInput(assignments[index], child));
    }
    this.squadRuns.attachChildRuns(current.id, children.map((run) => run.id));
    current = this.squadRuns.get(current.id)!;
    if (current.status === 'queued') {
      this.appendSquadEvent('squad.run.queued', current.id);
      this.squadRuns.transition(current.id, 'running');
      this.appendSquadEvent('squad.run.started', current.id);
    } else {
      this.appendSquadEvent('squad.run.resumed', current.id);
    }
    for (const child of children) this.squadRuns.recordChildRun(current.id, child.id, child.status, child.error);

    const results: Array<{ run: Run } | undefined> = [];
    const errors: SquadRunError[] = [];
    if (current.strategy === 'parallel') {
      const settled = await Promise.all(assignments.map((assignment, index) => this.executeChild(assignment, children[index])));
      for (const item of settled) {
        if (item.result) results.push(item.result);
        if (item.error) errors.push(item.error);
      }
    } else {
      for (let index = 0; index < assignments.length; index += 1) {
        const item = await this.executeChild(assignments[index], children[index]);
        if (item.result) results.push(item.result);
        if (item.error) {
          errors.push(item.error);
          break;
        }
        if (item.result?.run.status === 'awaiting_approval') break;
      }
    }

    const latest = this.squadRuns.get(current.id)!;
    if (latest.status === 'cancelled') return this.collectResult(current.id, results, errors);
    if (latest.childRunIds.some((childRunId) => this.runs.get(childRunId)?.status === 'awaiting_approval')) {
      return this.collectResult(current.id, results, errors);
    }
    const summaryOutputEvidenceIds = [...new Set(results.flatMap((item) => item?.run.outputEvidenceIds ?? []))];
    this.squadRuns.attachSummaryOutputEvidence(current.id, summaryOutputEvidenceIds);
    if (current.parentRunId && this.runs.get(current.parentRunId)) {
      this.runs.attachOutputEvidence(current.parentRunId, summaryOutputEvidenceIds);
    }
    const finalStatus = errors.length === 0 ? 'completed' : 'failed';
    if (errors.length > 0) this.squadRuns.recordError(current.id, errors[0].error);
    this.squadRuns.transition(current.id, finalStatus);
    this.appendSquadEvent(finalStatus === 'completed' ? 'squad.run.completed' : 'squad.run.failed', current.id);
    return this.collectResult(current.id, results, errors);
  }

  /** Re-enter a persisted queued or running Squad Run after a client restart. */
  async resume(input: SquadRunInput): Promise<SquadRunResult> {
    return this.execute(input);
  }

  /** Approve one persisted child Run and refresh the parent Squad state. */
  async approveChildRun(squadRunId: Id, childRunId: Id, decision: ApprovalDecision): Promise<SquadRunResult & { run: Run; connectorCall: Awaited<ReturnType<SingleAgentRunCoordinator['approveAndResume']>>['connectorCall']; evidence: Evidence[] }> {
    const squadRun = this.squadRuns.get(squadRunId);
    if (!squadRun) throw new Error(`Squad Run not found: ${squadRunId}`);
    if (!squadRun.childRunIds.includes(childRunId)) throw new Error(`Run ${childRunId} is not a child of Squad Run ${squadRunId}`);
    try {
      const result = await this.singleAgent.approveAndResume(childRunId, decision);
      this.squadRuns.recordChildRun(squadRunId, childRunId, result.run.status, result.run.error);
      const summary = this.summarize(squadRunId, squadRun.childRunIds.length);
      return { ...summary, run: result.run, connectorCall: result.connectorCall, evidence: result.evidence };
    } catch (error) {
      const failed = this.runs.get(childRunId);
      if (failed) {
        this.squadRuns.recordChildRun(squadRunId, childRunId, failed.status, failed.error);
        this.summarize(squadRunId, squadRun.childRunIds.length);
      }
      throw error;
    }
  }

  /** Re-queue a failed, blocked, or cancelled Squad Run and its unfinished children. */
  async retry(input: SquadRunInput, reason = 'retry requested'): Promise<SquadRunResult> {
    validateSquadRunInput(input);
    const current = this.squadRuns.get(input.squadRun.id);
    if (!current) throw new Error(`Squad Run not found: ${input.squadRun.id}`);
    if (this.activePlans.has(current.id)) throw new Error(`Squad Run is already executing: ${current.id}`);
    const retried = this.squadRuns.retry(current.id, reason);
    for (const childRunId of retried.childRunIds) {
      const child = this.runs.get(childRunId);
      if (child && ['failed', 'cancelled', 'blocked'].includes(child.status)) {
        if (child.error?.retryable === false || child.approval.status === 'rejected') continue;
        this.runs.retry(childRunId, reason);
        this.squadRuns.recordChildRun(current.id, childRunId, 'queued');
      }
    }
    this.runs.appendEvent({ type: 'squad.run.retrying', eventId: `${current.id}:retrying:${retried.retryCount}`, entityId: current.id, payload: { squadRunId: current.id, retryCount: retried.retryCount, reason } });
    return this.execute(input);
  }

  /** Cancel a Squad Run and all active child Runs. Repeated cancellation is idempotent. */
  cancel(squadRunId: Id, reason = 'cancelled by user'): SquadRunResult {
    const current = this.squadRuns.get(squadRunId);
    if (!current) throw new Error(`Squad Run not found: ${squadRunId}`);
    if (current.childRunIds.some(id => !this.singleAgent.canCancel(id))) {
      throw new Error("connector_outcome_unknown: 请先核对正在写入的子 Run。");
    }
    if (current.status === 'completed' || current.status === 'superseded') return this.collectResult(squadRunId);
    if (current.status !== 'cancelled') {
      this.squadRuns.cancel(squadRunId, reason);
      this.appendSquadEvent('squad.run.cancelled', squadRunId, reason);
    }
    for (const childRunId of current.childRunIds) {
      const child = this.runs.get(childRunId);
      if (child && ['deferred', 'queued', 'dispatched', 'running', 'awaiting_approval'].includes(child.status)) {
        this.singleAgent.cancel(childRunId, reason);
      }
      const latestChild = this.runs.get(childRunId);
      if (latestChild) this.squadRuns.recordChildRun(squadRunId, childRunId, latestChild.status, latestChild.error);
    }
    return this.collectResult(squadRunId);
  }

  /** Execute one child Agent Run while keeping the Squad Run open for more assignments. */
  async executeAgent(input: { squadRun: SquadRun; assignment: SquadAgentTask }): Promise<SquadAgentRunResult> {
    validateSquadRunInput({ squadRun: input.squadRun, assignments: [input.assignment] });
    const existing = this.squadRuns.get(input.squadRun.id);
    if (!existing) this.squadRuns.create(input.squadRun);
    const current = this.squadRuns.get(input.squadRun.id)!;
    if (!['queued', 'running'].includes(current.status)) {
      throw new Error(`Squad Run is not executable from status: ${current.status}`);
    }
    const child = this.ensureChildRun(current, input.assignment);
    this.squadRuns.attachChildRuns(current.id, [child.id]);
    if (current.status === 'queued') {
      this.appendSquadEvent('squad.run.queued', current.id);
      this.squadRuns.transition(current.id, 'running');
      this.appendSquadEvent('squad.run.started', current.id);
    }
    if (child.status === 'completed') {
      this.squadRuns.recordChildRun(current.id, child.id, child.status, child.error);
      return { run: child, evidence: [] };
    }
    try {
      const result = await this.singleAgent.execute({
        run: child,
        connectorId: input.assignment.connectorId,
        capability: input.assignment.capability,
        input: input.assignment.input,
        context: input.assignment.context,
        agentId: input.assignment.agentId,
      });
      this.squadRuns.recordChildRun(current.id, child.id, result.run.status, result.run.error);
      return { run: result.run, evidence: result.evidence };
    } catch (error) {
      const failed = this.runs.get(child.id);
      if (failed) this.squadRuns.recordChildRun(current.id, child.id, failed.status, failed.error);
      throw error;
    }
  }

  /** Collect child output evidence and optionally close a Squad Run. */
  summarize(squadRunId: Id, expectedChildRunCount?: number): SquadRunResult {
    const squadRun = this.squadRuns.get(squadRunId);
    if (!squadRun) throw new Error(`Squad Run not found: ${squadRunId}`);
    const childRuns = squadRun.childRunIds
      .map((id) => this.runs.get(id))
      .filter((run): run is Run => Boolean(run));
    for (const childRun of childRuns) this.squadRuns.recordChildRun(squadRunId, childRun.id, childRun.status, childRun.error);
    const summaryOutputEvidenceIds = [...new Set(childRuns.flatMap((run) => run.outputEvidenceIds))];
    this.squadRuns.attachSummaryOutputEvidence(squadRunId, summaryOutputEvidenceIds);
    if (squadRun.parentRunId && this.runs.get(squadRun.parentRunId)) {
      this.runs.attachOutputEvidence(squadRun.parentRunId, summaryOutputEvidenceIds);
    }
    const hasFailure = childRuns.some((run) => run.status === 'failed' || run.status === 'cancelled');
    const expected = expectedChildRunCount ?? childRuns.length;
    if (squadRun.status === 'cancelled') {
      // Cancellation is terminal and must not be overwritten by a late child result.
    } else if (hasFailure && squadRun.status !== 'queued') {
      const failedRun = childRuns.find((run) => run.status === 'failed');
      if (failedRun?.error) this.squadRuns.recordError(squadRunId, failedRun.error);
      this.squadRuns.transition(squadRunId, 'failed');
      this.appendSquadEvent('squad.run.failed', squadRunId);
    } else if (childRuns.length >= expected && childRuns.length > 0 && childRuns.every((run) => run.status === 'completed')) {
      if (squadRun.status === 'failed' || squadRun.status === 'blocked') this.squadRuns.transition(squadRunId, 'queued');
      if (this.squadRuns.get(squadRunId)?.status === 'queued') this.squadRuns.transition(squadRunId, 'running');
      this.squadRuns.transition(squadRunId, 'completed');
      this.appendSquadEvent('squad.run.completed', squadRunId);
    }
    return {
      squadRun: this.squadRuns.get(squadRunId)!,
      childRuns,
      summaryOutputEvidenceIds,
      errors: [],
    };
  }

  private ensureChildRun(squadRun: SquadRun, assignment: SquadAgentTask): Run {
    const id = assignment.runId ?? `${squadRun.id}:agent:${assignment.agentId}:${assignment.order}`;
    const existing = this.runs.get(id);
    if (existing) {
      if (existing.squadRunId !== squadRun.id || existing.agentId !== assignment.agentId) {
        throw new Error(`Run ${id} is not a child of Squad Run ${squadRun.id}`);
      }
      return existing;
    }
    return this.runs.create(createQueuedRun({
      id,
      issueId: squadRun.issueId,
      agentId: assignment.agentId,
      parentRunId: squadRun.parentRunId,
      squadRunId: squadRun.id,
      role: assignment.role,
      sequence: assignment.order,
      executionStrategy: squadRun.strategy,
      trigger: { kind: 'workflow', sourceId: squadRun.id },
      idempotencyKey: `${squadRun.id}:${assignment.agentId}:${assignment.order}`,
      inputContextDigest: assignment.inputContextDigest,
    }, this.clock));
  }

  private async executeChild(assignment: SquadAgentTask, run: Run): Promise<{ result?: { run: Run }; error?: SquadRunError }> {
    if (run.status === 'cancelled') {
      return { error: { agentId: assignment.agentId, runId: run.id,
        error: { code: 'child_cancelled', message: '子 Run 已取消', retryable: false } } };
    }
    if (run.status === 'completed') {
      if (run.squadRunId) this.squadRuns.recordChildRun(run.squadRunId, run.id, run.status, run.error);
      return { result: { run } };
    }
    try {
      const result = run.error?.code === "connector_outcome_unknown"
        ? await this.singleAgent.resume(run.id)
        : await this.singleAgent.execute(this.singleAgent.staged(childInput(assignment, run)));
      this.squadRuns.recordChildRun(run.squadRunId!, run.id, result.run.status, result.run.error);
      if (result.run.status === 'failed' && result.run.error) {
        return { error: { agentId: assignment.agentId, runId: run.id, error: result.run.error } };
      }
      return { result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failure: RunError = this.runs.get(run.id)?.error ?? { code: 'agent_run_failed', message, retryable: true };
      if (this.runs.get(run.id)?.status !== 'failed') {
        this.runs.recordError(run.id, failure);
        this.runs.transition(run.id, 'failed');
        this.runs.appendEvent({ type: 'run.failed', eventId: `${run.id}:failed`, entityId: run.id, payload: { runId: run.id, reason: failure.message } });
      }
      if (run.squadRunId) this.squadRuns.recordChildRun(run.squadRunId, run.id, 'failed', failure);
      return {
        error: {
          agentId: assignment.agentId,
          runId: run.id,
          error: failure,
        },
      };
    }
  }

  private collectResult(squadRunId: Id, results: Array<{ run: Run } | undefined> = [], errors: SquadRunError[] = []): SquadRunResult {
    const squadRun = this.squadRuns.get(squadRunId);
    if (!squadRun) throw new Error(`Squad Run not found: ${squadRunId}`);
    const childRuns = squadRun.childRunIds.map((id) => this.runs.get(id)).filter((run): run is Run => Boolean(run));
    const summaryOutputEvidenceIds = [...new Set([
      ...squadRun.summaryOutputEvidenceIds,
      ...results.flatMap((item) => item?.run.outputEvidenceIds ?? []),
      ...childRuns.flatMap((run) => run.outputEvidenceIds),
    ])];
    if (summaryOutputEvidenceIds.length > squadRun.summaryOutputEvidenceIds.length) this.squadRuns.attachSummaryOutputEvidence(squadRunId, summaryOutputEvidenceIds);
    return {
      squadRun: this.squadRuns.get(squadRunId)!,
      childRuns,
      summaryOutputEvidenceIds,
      errors,
    };
  }

  private appendSquadEvent(type: 'squad.run.queued' | 'squad.run.started' | 'squad.run.resumed' | 'squad.run.completed' | 'squad.run.failed' | 'squad.run.cancelled', squadRunId: Id, reason?: string): void {
    this.runs.appendEvent({ type, eventId: `${squadRunId}:${type}`, entityId: squadRunId, payload: { squadRunId, reason } });
  }
}

function childInput(assignment: SquadAgentTask, run: Run): SingleAgentRunInput {
  const { connectorId, capability, input, context, agentId } = assignment;
  return { run, connectorId, capability, input, context, agentId };
}

function validateSquadRunInput(input: SquadRunInput): void {
  if (!input.squadRun.id.trim()) throw new Error('Squad Run ID is required');
  if (!input.squadRun.issueId.trim()) throw new Error('Squad Run Issue ID is required');
  if (!['sequential', 'parallel'].includes(input.squadRun.strategy)) throw new Error(`Unsupported Squad strategy: ${input.squadRun.strategy}`);
  if (input.assignments.length === 0) throw new Error('Squad Run must have at least one Agent assignment');
  const agentIds = new Set<Id>();
  const orders = new Set<number>();
  for (const assignment of input.assignments) {
    if (!assignment.agentId.trim()) throw new Error('Agent assignment ID is required');
    if (agentIds.has(assignment.agentId)) throw new Error(`Agent assignment is duplicated: ${assignment.agentId}`);
    if (!assignment.role.trim()) throw new Error(`Agent assignment role is required: ${assignment.agentId}`);
    if (!Number.isInteger(assignment.order) || assignment.order < 0) throw new Error(`Agent assignment order is invalid: ${assignment.agentId}`);
    if (orders.has(assignment.order)) throw new Error(`Agent assignment order is duplicated: ${assignment.order}`);
    agentIds.add(assignment.agentId);
    orders.add(assignment.order);
  }
}
