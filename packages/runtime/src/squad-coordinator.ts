import type { ConnectorCallRequest } from '../../connectors/src/contracts.ts';
import type { Evidence, Id, Run, RunError, SquadRun } from '../../contracts/src/index.ts';
import { createQueuedRun, type RunStore, type Clock, systemClock } from './index.ts';
import { SingleAgentRunCoordinator } from './coordinator.ts';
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
    validateSquadRunInput(input);
    const existing = this.squadRuns.get(input.squadRun.id);
    if (!existing) this.squadRuns.create(input.squadRun);
    const current = this.squadRuns.get(input.squadRun.id)!;
    if (current.status !== 'queued') throw new Error(`Squad Run is not executable from status: ${current.status}`);

    const assignments = [...input.assignments].sort((left, right) => left.order - right.order);
    const children = assignments.map((assignment) => this.ensureChildRun(current, assignment));
    this.squadRuns.attachChildRuns(current.id, children.map((run) => run.id));
    this.appendSquadEvent('squad.run.queued', current.id);
    this.squadRuns.transition(current.id, 'running');
    this.appendSquadEvent('squad.run.started', current.id);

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
      }
    }

    const summaryOutputEvidenceIds = [...new Set(results.flatMap((item) => item?.run.outputEvidenceIds ?? []))];
    this.squadRuns.attachSummaryOutputEvidence(current.id, summaryOutputEvidenceIds);
    if (current.parentRunId && this.runs.get(current.parentRunId)) {
      this.runs.attachOutputEvidence(current.parentRunId, summaryOutputEvidenceIds);
    }
    const finalStatus = errors.length === 0 ? 'completed' : 'failed';
    this.squadRuns.transition(current.id, finalStatus);
    this.appendSquadEvent(finalStatus === 'completed' ? 'squad.run.completed' : 'squad.run.failed', current.id);
    return {
      squadRun: this.squadRuns.get(current.id)!,
      childRuns: children.map((run) => this.runs.get(run.id)!).filter((run): run is Run => Boolean(run)),
      summaryOutputEvidenceIds,
      errors,
    };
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
    if (child.status === 'completed') return { run: child, evidence: [] };
    const result = await this.singleAgent.execute({
      run: child,
      connectorId: input.assignment.connectorId,
      capability: input.assignment.capability,
      input: input.assignment.input,
      context: input.assignment.context,
      agentId: input.assignment.agentId,
    });
    return { run: result.run, evidence: result.evidence };
  }

  /** Collect child output evidence and optionally close a Squad Run. */
  summarize(squadRunId: Id, expectedChildRunCount?: number): SquadRunResult {
    const squadRun = this.squadRuns.get(squadRunId);
    if (!squadRun) throw new Error(`Squad Run not found: ${squadRunId}`);
    const childRuns = squadRun.childRunIds
      .map((id) => this.runs.get(id))
      .filter((run): run is Run => Boolean(run));
    const summaryOutputEvidenceIds = [...new Set(childRuns.flatMap((run) => run.outputEvidenceIds))];
    this.squadRuns.attachSummaryOutputEvidence(squadRunId, summaryOutputEvidenceIds);
    if (squadRun.parentRunId && this.runs.get(squadRun.parentRunId)) {
      this.runs.attachOutputEvidence(squadRun.parentRunId, summaryOutputEvidenceIds);
    }
    const hasFailure = childRuns.some((run) => run.status === 'failed');
    const expected = expectedChildRunCount ?? childRuns.length;
    if (hasFailure) {
      this.squadRuns.transition(squadRunId, 'failed');
      this.appendSquadEvent('squad.run.failed', squadRunId);
    } else if (childRuns.length >= expected && childRuns.length > 0 && childRuns.every((run) => run.status === 'completed')) {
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
    if (run.status === 'completed') return { result: { run } };
    try {
      const result = await this.singleAgent.execute({
        run,
        connectorId: assignment.connectorId,
        capability: assignment.capability,
        input: assignment.input,
        context: assignment.context,
        agentId: assignment.agentId,
      });
      return { result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        error: {
          agentId: assignment.agentId,
          runId: run.id,
          error: { code: 'agent_run_failed', message, retryable: true },
        },
      };
    }
  }

  private appendSquadEvent(type: 'squad.run.queued' | 'squad.run.started' | 'squad.run.completed' | 'squad.run.failed', squadRunId: Id): void {
    this.runs.appendEvent({ type, eventId: `${squadRunId}:${type}`, entityId: squadRunId, payload: { squadRunId } });
  }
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
