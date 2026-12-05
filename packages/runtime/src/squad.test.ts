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
    capabilities: [],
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

const result = await coordinator.execute({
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
});

if (result.squadRun.status !== 'completed') throw new Error('squad run did not complete');
if (result.childRuns.length !== 2) throw new Error('child runs were not created');
if (result.childRuns.some((run) => run.squadRunId !== 'squad-run-1')) throw new Error('child squad lineage was not persisted');
if (result.childRuns[0].role !== 'researcher' || result.childRuns[1].sequence !== 1) throw new Error('child role/order was not recorded');
if (result.childRuns.some((run) => run.executionStrategy !== 'parallel')) throw new Error('child strategy was not recorded');
if (result.summaryOutputEvidenceIds.length !== 2) throw new Error('summary output evidence was not collected');
if (runs.get(parent.id)?.outputEvidenceIds.length !== 2) throw new Error('parent evidence summary was not linked');
if (calls.length !== 2) throw new Error('unexpected number of agent calls');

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

const invalid = new InMemorySquadRunStore(clock);
invalid.create(createQueuedSquadRun({ id: 'invalid', issueId: 'issue-squad', strategy: 'sequential', idempotencyKey: 'invalid' }, clock));
invalid.transition('invalid', 'running');
try {
  invalid.transition('invalid', 'queued');
  throw new Error('invalid squad transition was accepted');
} catch (error) {
  if (!(error instanceof InvalidSquadRunTransitionError)) throw error;
}

const directory = mkdtempSync(join(tmpdir(), 'daily-squad-'));
try {
  const path = join(directory, 'squad-runs.json');
  const first = new JsonFileSquadRunStore(path, clock);
  first.create(result.squadRun);
  const second = new JsonFileSquadRunStore(path, clock);
  if (second.get('squad-run-1')?.summaryOutputEvidenceIds.length !== 2) throw new Error('squad run persistence failed');
  const squadPath = join(directory, 'squads.json');
  const persistedSquads = new JsonFileSquadStore(squadPath);
  persistedSquads.create(squads.get('squad-1')!);
  if (new JsonFileSquadStore(squadPath).get('squad-1')?.agentIds?.length !== 2) throw new Error('squad persistence failed');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
