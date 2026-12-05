import { InMemoryRunStore, InvalidRunTransitionError, createQueuedRun } from './index.ts';

const store = new InMemoryRunStore({ now: () => '2026-12-03T00:00:00.000Z' });
const run = createQueuedRun({ id: 'run-1', issueId: 'issue-1', idempotencyKey: 'issue-1:manual:1' }, { now: () => '2026-12-03T00:00:00.000Z' });

if (store.create(run).id !== 'run-1') throw new Error('run create failed');
if (store.create(run).id !== 'run-1') throw new Error('idempotent create failed');
store.transition('run-1', 'dispatched');
store.transition('run-1', 'running');
if (store.get('run-1')?.status !== 'running') throw new Error('run transition failed');
try {
  store.transition('run-1', 'queued');
  throw new Error('invalid transition was accepted');
} catch (error) {
  if (!(error instanceof InvalidRunTransitionError)) throw error;
}

// The P0.3 acceptance path is kept as a separate test module so that the
// focused state-machine assertions above remain easy to read. It is imported
// here because this file is part of the root `npm test` runtime suite.
await import('./p0.3-acceptance.test.ts');
