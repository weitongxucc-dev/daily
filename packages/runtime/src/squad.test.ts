import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConnectorCallRequest, ConnectorClient, ConnectorCallResponse } from '../../connectors/src/contracts.ts';
import { InMemoryEvidenceStore, SingleAgentRunCoordinator } from './coordinator.ts';
import {
  InMemoryRunStore,
  createQueuedRun,
  createQueuedSquadRun,
} from './index.ts';
import {
  InMemorySquadRunStore,
  InMemorySquadStore,
  InvalidSquadRunTransitionError,
  JsonFileSquadStore,
  JsonFileSquadRunStore,
} from './squad-store.ts';
import { SquadRunCoordinator } from './squad-coordinator.ts';
import { JsonFileRunStore } from './file-store.ts';

const clock = { now: () => '2026-12-05T00:00:00.000Z' };
const calls: string[] = [];
const connector: ConnectorClient = {
  describe: () => ({
    id: 'fake',
    name: 'Fake',
    kind: 'custom',
    version: '1',
    dataLocality: 'local',
    runtimeRequirements: [],
    capabilities: [{ name: 'run', description: 'Read agent evidence', access: 'read',
      inputSchema: {}, outputSchema: {}, requiresApproval: false, producesEvidence: true,
      supportsCancellation: false, supportsPagination: false }],
  }),
  health: async () => ({ ok: true }),
  call: async <TInput, TOutput>(request: ConnectorCallRequest<TInput>): Promise<ConnectorCallResponse<TOutput>> => {
    const { context, input } = request;
    calls.push(context.runId ?? 'missing');
    const agentId = String((input as { agentId: string }).agentId);
    return {
      callId: `${context.runId}:call`,
      output: { agentId } as TOutput,
      evidence: [{
        sourceRef: agentId,
        sourceType: 'agent-output',
        observationType: 'Observed',
        content: `${agentId} output`,
        provider: 'fake',
      }],
    };
  },
};

const runs = new InMemoryRunStore(clock);
const parent = runs.create(createQueuedRun({ id: 'run-parent', issueId: 'issue-squad', idempotencyKey: 'parent' }, clock));
const evidence = new InMemoryEvidenceStore();
const single = new SingleAgentRunCoordinator(runs, evidence, new Map([['fake', connector]]), clock);
const squadRuns = new InMemorySquadRunStore(clock);
const coordinator = new SquadRunCoordinator(runs, squadRuns, single, clock);
const squads = new InMemorySquadStore();
squads.create({
  id: 'squad-1',
  issueId: 'issue-squad',
  strategy: 'parallel',
  agentIds: ['agent-a', 'agent-b'],
  members: [
    { agentId: 'agent-a', role: 'researcher', order: 0 },
    { agentId: 'agent-b', role: 'reviewer', order: 1 },
  ],
  createdAt: clock.now(),
  updatedAt: clock.now(),
});

const squadInput = {
  squadRun: createQueuedSquadRun({
    id: 'squad-run-1',
    issueId: 'issue-squad',
    squadId: 'squad-1',
    parentRunId: parent.id,
    strategy: 'parallel',
    idempotencyKey: 'squad-run-1',
  }, clock),
  assignments: [
    {
      agentId: 'agent-a', role: 'researcher', order: 0, connectorId: 'fake', capability: 'run',
      input: { agentId: 'agent-a' }, context: { workspaceId: 'workspace-1', actorId: 'user-1', idempotencyKey: 'a' },
    },
    {
      agentId: 'agent-b', role: 'reviewer', order: 1, connectorId: 'fake', capability: 'run',
      input: { agentId: 'agent-b' }, context: { workspaceId: 'workspace-1', actorId: 'user-1', idempotencyKey: 'b' },
    },
  ],
};
const result = await coordinator.execute(squadInput);

if (result.squadRun.status !== 'completed') throw new Error('squad run did not complete');
if (result.childRuns.length !== 2) throw new Error('child runs were not created');
if (result.childRuns.some((run) => run.squadRunId !== 'squad-run-1')) throw new Error('child squad lineage was not persisted');
if (result.childRuns[0].role !== 'researcher' || result.childRuns[1].sequence !== 1) throw new Error('child role/order was not recorded');
if (result.childRuns.some((run) => run.executionStrategy !== 'parallel')) throw new Error('child strategy was not recorded');
if (result.summaryOutputEvidenceIds.length !== 2) throw new Error('summary output evidence was not collected');
if (runs.get(parent.id)?.outputEvidenceIds.length !== 2) throw new Error('parent evidence summary was not linked');
if (calls.length !== 2) throw new Error('unexpected number of agent calls');
if (result.squadRun.retryCount !== 0) throw new Error('new Squad Run did not start with zero retries');
if (Object.values(result.squadRun.childRunStatuses).some((status) => status !== 'completed')) throw new Error('child statuses were not persisted');
const duplicateResult = await coordinator.execute(squadInput);
if (calls.length !== 2 || duplicateResult.squadRun.status !== 'completed') throw new Error('duplicate Squad Run execution was not idempotent');

const incremental = createQueuedSquadRun({
  id: 'squad-run-incremental', issueId: 'issue-squad', strategy: 'sequential', idempotencyKey: 'squad-run-incremental',
}, clock);
const incrementalAssignment = (agentId: string, order: number) => ({
  agentId, role: 'researcher', order, connectorId: 'fake', capability: 'run',
  input: { agentId }, context: { workspaceId: 'workspace-1', actorId: 'user-1', idempotencyKey: `incremental-${agentId}` },
});
const firstChild = await coordinator.executeAgent({ squadRun: incremental, assignment: incrementalAssignment('agent-a', 0) });
if (firstChild.run.status !== 'completed') throw new Error('single Squad Agent Run did not complete');
if (coordinator.summarize(incremental.id, 2).squadRun.status !== 'running') throw new Error('partial Squad summary closed too early');
await coordinator.executeAgent({ squadRun: incremental, assignment: incrementalAssignment('agent-b', 1) });
const incrementalSummary = coordinator.summarize(incremental.id, 2);
if (incrementalSummary.squadRun.status !== 'completed' || incrementalSummary.summaryOutputEvidenceIds.length !== 2) {
  throw new Error('incremental Squad summary did not close with all evidence');
}

const approvalRuns = new InMemoryRunStore(clock);
const approvalCallCount = { value: 0 };
const getApprovalCallCount = (): number => approvalCallCount.value;
const approvalConnector: ConnectorClient = {
  describe: () => ({
    id: 'approval-fake', name: 'Approval Fake', kind: 'custom', version: '1', dataLocality: 'local', runtimeRequirements: [],
    capabilities: [{ name: 'run', description: 'approval test', access: 'write', inputSchema: {}, outputSchema: {}, producesEvidence: true, supportsCancellation: false, supportsPagination: false, requiresApproval: true }],
  }),
  health: async () => ({ ok: true }),
  call: async <TInput, TOutput>(request: ConnectorCallRequest<TInput>): Promise<ConnectorCallResponse<TOutput>> => {
    approvalCallCount.value += 1;
    return { callId: `${request.context.runId}:approval`, output: {} as TOutput };
  },
};
const approvalSquads = new InMemorySquadRunStore(clock);
const approvalCoordinator = new SquadRunCoordinator(approvalRuns, approvalSquads, new SingleAgentRunCoordinator(approvalRuns, new InMemoryEvidenceStore(), new Map([['approval-fake', approvalConnector]]), clock), clock);
const approvalSquad = createQueuedSquadRun({ id: 'squad-run-approval', issueId: 'issue-squad', strategy: 'sequential', idempotencyKey: 'squad-run-approval' }, clock);
const approvalInput = { squadRun: approvalSquad, assignments: [{ agentId: 'agent-approval', role: 'writer', order: 0, connectorId: 'approval-fake', capability: 'run', input: { value: 'review' }, context: { workspaceId: 'workspace-1', actorId: 'user-1', idempotencyKey: 'squad-approval' } }] };
const approvalPending = await approvalCoordinator.execute(approvalInput);
if (getApprovalCallCount() !== 0 || approvalPending.squadRun.status !== 'running' || approvalPending.childRuns[0]?.status !== 'awaiting_approval') throw new Error('Squad approval did not pause the child Run');
if (approvalCoordinator.summarize(approvalSquad.id, 1).squadRun.status !== 'running') throw new Error('Squad summary closed while approval was pending');
const approvalResumed = await approvalCoordinator.approveChildRun(approvalSquad.id, approvalPending.childRuns[0].id, { approverId: 'reviewer-1' });
if (getApprovalCallCount() !== 1 || approvalResumed.squadRun.status !== 'completed' || approvalResumed.run.status !== 'completed') throw new Error('Squad child approval did not complete the Squad');

const invalid = new InMemorySquadRunStore(clock);
invalid.create(createQueuedSquadRun({ id: 'invalid', issueId: 'issue-squad', strategy: 'sequential', idempotencyKey: 'invalid' }, clock));
invalid.transition('invalid', 'running');
try {
  invalid.transition('invalid', 'queued');
  throw new Error('invalid squad transition was accepted');
} catch (error) {
  if (!(error instanceof InvalidSquadRunTransitionError)) throw error;
}

const retryable = createQueuedSquadRun({ id: 'squad-run-retry', issueId: 'issue-squad', strategy: 'sequential', idempotencyKey: 'squad-run-retry' }, clock);
squadRuns.create(retryable);
squadRuns.transition(retryable.id, 'running');
squadRuns.recordError(retryable.id, { code: 'agent_failed', message: 'temporary failure', retryable: true });
squadRuns.transition(retryable.id, 'failed');
const retried = squadRuns.retry(retryable.id, 'retry temporary failure');
if (retried.status !== 'queued' || retried.retryCount !== 1 || retried.error) throw new Error('Squad retry state was not persisted');

const cancelled = createQueuedSquadRun({ id: 'squad-run-cancel', issueId: 'issue-squad', strategy: 'sequential', idempotencyKey: 'squad-run-cancel' }, clock);
squadRuns.create(cancelled);
const cancelledResult = coordinator.cancel(cancelled.id, 'user stopped the run');
if (cancelledResult.squadRun.status !== 'cancelled') throw new Error('Squad cancellation was not persisted');
if (!runs.events().some((event) => event.type === 'squad.run.cancelled' && event.entityId === cancelled.id)) throw new Error('Squad cancellation event was not recorded');

const directory = mkdtempSync(join(tmpdir(), 'daily-squad-'));
try {
  const path = join(directory, 'squad-runs.json');
  const first = new JsonFileSquadRunStore(path, clock);
  first.create(result.squadRun);
  const second = new JsonFileSquadRunStore(path, clock);
  if (second.get('squad-run-1')?.summaryOutputEvidenceIds.length !== 2) throw new Error('squad run persistence failed');
  if (second.recoverable().length !== 0) throw new Error('completed Squad Run was reported as recoverable');
  const resumablePath = join(directory, 'resumable-squad-runs.json');
  const resumableRunPath = join(directory, 'resumable-runs.json');
  const resumableSquads = new JsonFileSquadRunStore(resumablePath, clock);
  const resumableRuns = new JsonFileRunStore(resumableRunPath, clock);
  const resumableSquad = createQueuedSquadRun({ id: 'squad-run-resume', issueId: 'issue-squad', strategy: 'sequential', idempotencyKey: 'squad-run-resume' }, clock);
  resumableSquads.create(resumableSquad);
  const resumableChild = createQueuedRun({ id: 'squad-run-resume:child', issueId: 'issue-squad', agentId: 'agent-resume', squadRunId: resumableSquad.id, idempotencyKey: 'squad-run-resume:child' }, clock);
  resumableRuns.create(resumableChild);
  resumableSquads.attachChildRuns(resumableSquad.id, [resumableChild.id]);
  resumableRuns.transition(resumableChild.id, 'dispatched');
  resumableRuns.transition(resumableChild.id, 'running');
  resumableSquads.recordChildRun(resumableSquad.id, resumableChild.id, 'running');
  resumableSquads.transition(resumableSquad.id, 'running');
  const reopenedSquads = new JsonFileSquadRunStore(resumablePath, clock);
  const reopenedRuns = new JsonFileRunStore(resumableRunPath, clock);
  if (reopenedSquads.recoverable().length !== 1 || reopenedRuns.recoverable().length !== 1) throw new Error('queued/running state was not recoverable after restart');
  if (reopenedSquads.get(resumableSquad.id)?.childRunStatuses[resumableChild.id] !== 'running') throw new Error('child status was not restored after restart');
  const resumedCoordinator = new SquadRunCoordinator(reopenedRuns, reopenedSquads, new SingleAgentRunCoordinator(reopenedRuns, new InMemoryEvidenceStore(), new Map([['fake', connector]]), clock), clock);
  const resumed = await resumedCoordinator.resume({
    squadRun: reopenedSquads.get(resumableSquad.id)!,
    assignments: [{ agentId: 'agent-resume', role: 'researcher', order: 0, runId: resumableChild.id, connectorId: 'fake', capability: 'run', input: { agentId: 'agent-resume' }, context: { workspaceId: 'workspace-1', actorId: 'user-1', idempotencyKey: 'resume' } }],
  });
  if (resumed.squadRun.status !== 'completed' || !reopenedRuns.events().some((event) => event.type === 'squad.run.resumed')) throw new Error('running Squad Run did not resume after restart');
  const squadPath = join(directory, 'squads.json');
  const persistedSquads = new JsonFileSquadStore(squadPath);
  persistedSquads.create(squads.get('squad-1')!);
  if (new JsonFileSquadStore(squadPath).get('squad-1')?.agentIds?.length !== 2) throw new Error('squad persistence failed');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
