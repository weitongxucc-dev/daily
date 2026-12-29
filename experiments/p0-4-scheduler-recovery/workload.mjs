import assert from 'node:assert/strict';

export function checkDraft(state) {
  assert.deepEqual(state.draft, {
    author: 'writer', version: 1, source: 'BX-0681', text: 'BX-0681',
    writeSeconds: 2, waitSeconds: 478
  });
  assert.deepEqual(state.review, { by: 'reviewer', version: 1, verified: true });
}

export async function suspended(host, id, route, budget) {
  const lease = host.start(id, route, budget);
  for (let i = 0; i < 3; i++) {
    if (await host.tick(lease) === 'waiting') break;
  }
  const run = host.read(id);
  assert.equal(run.status, 'waiting');
  checkDraft(run.checkpoint);
  if (route === 'B') {
    assert.equal(run.checkpoint.superstep, 2);
    assert.equal(run.checkpoint.next, 'approval');
    assert.deepEqual(run.checkpoint.interrupt, { version: 1 });
  }
  return lease;
}

export async function approved(host, id, route, budget) {
  const lease = await suspended(host, id, route, budget);
  assert.equal(await host.tick(lease, { resume: true }), 'active');
  return lease;
}
