import test from 'node:test'
import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import { createWatcher, evaluateWatcher, watchers } from '../src/service/watcher.ts'
import { commitStep } from '../src/service/scheduler.ts'
import { runRecord } from '../src/service/traces.ts'
import { fixture, Pending } from './fixture.ts'

test('watching uses no adapter calls, ignores old events, stays unknown after disconnect or timeout and reopen', t => {
  const adapter = new Pending()
  const { db, projectId, itemId, other, reopen } = fixture(t, adapter)
  const subscription = { itemId, targetType: 'client_reply' as const, wakePolicy: 'decision' as const }
  assert.throws(() => createWatcher(db, other, subscription), { code: 'PROJECT_SCOPE' })
  const first = String(createWatcher(db, projectId, subscription).watcherId)
  assert.throws(() => evaluateWatcher(db, other, first, { kind: 'decision' }), { code: 'PROJECT_SCOPE' })
  const wake = () => assert.fail('unexpected wake')
  for (const [at, kind] of (['pending','success','failure'] as const).entries()) {
    assert.equal(evaluateWatcher(db, projectId, first, { kind, at }, wake).status, 'watching')
  }
  assert.equal(evaluateWatcher(db, projectId, first, { kind: 'decision', at: 1 }, wake).triggered, false)
  for (const kind of ['disconnect','timeout'] as const) {
    const id = String(createWatcher(db, projectId, { ...subscription, targetType: 'post_launch_metric' }).watcherId)
    assert.equal(evaluateWatcher(db, projectId, id, { kind }, wake).status, 'unknown')
    assert.equal(evaluateWatcher(db, projectId, id, { kind: 'decision' }, wake).triggered, false)
  }
  assert.equal(adapter.calls.length, 0)
  assert.equal(db.prepare('SELECT 1 FROM runs').get(), undefined)
  const next = reopen()
  assert.deepEqual(watchers(next.db, projectId).map(w => w.status), ['watching','unknown','unknown'])
  let calls = 0
  const result = evaluateWatcher(next.db, projectId, first, { kind: 'decision', at: 3 }, id => {
    assert.equal(next.db.isTransaction, false)
    assert.equal(id, itemId)
    calls++
  })
  assert.equal(result.triggered, true)
  assert.equal(calls, 1)
  assert.equal(evaluateWatcher(reopen().db, projectId, first, { kind: 'decision', at: 4 }, wake).triggered, false)
})

test('untimestamped events within the same millisecond still settle, explicit replays are ignored', t => {
  const { db, projectId, itemId } = fixture(t)
  t.mock.method(Date, 'now', () => 1000)
  const id = String(createWatcher(db, projectId, { itemId, targetType: 'pr_ci', wakePolicy: 'failure' }).watcherId)
  assert.equal(evaluateWatcher(db, projectId, id, { kind: 'success' }).status, 'watching')
  assert.equal(evaluateWatcher(db, projectId, id, { kind: 'failure', at: 1000 }).triggered, false)
  assert.equal(evaluateWatcher(db, projectId, id, { kind: 'timeout' }).status, 'unknown')
})

test('two simultaneous evaluators on separate threads and SQLite connections commit exactly one wake', async t => {
  const { db, projectId, itemId, path } = fixture(t)
  const { watcherId } = createWatcher(db, projectId, { itemId, targetType: 'pr_ci', wakePolicy: 'failure' })
  const latch = new Int32Array(new SharedArrayBuffer(8))
  const workerData = { path, projectId, watcherId, latch,
    dbModule: new URL('../src/db/index.ts', import.meta.url).href,
    watcherModule: new URL('../src/service/watcher.ts', import.meta.url).href }
  const workers = [1,2].map(() => new Worker(`
    const { workerData: data, parentPort } = require('node:worker_threads')
    Promise.all([import(data.dbModule), import(data.watcherModule)]).then(([store, service]) => {
      const db = store.openDatabase(data.path)
      parentPort.postMessage('ready')
      Atomics.wait(data.latch, 0, 0)
      const result = service.evaluateWatcher(db, data.projectId, data.watcherId, { kind: 'failure' },
        () => Atomics.add(data.latch, 1, 1))
      db.close()
      parentPort.postMessage(result.triggered)
    })
  `, { eval: true, workerData }))
  try {
    await Promise.all(workers.map(async w => assert.deepEqual(await once(w, 'message'), ['ready'])))
    const responses = workers.map(w => once(w, 'message'))
    const exits = workers.map(w => once(w, 'exit'))
    Atomics.store(latch, 0, 1)
    Atomics.notify(latch, 0)
    assert.deepEqual((await Promise.all(responses)).flat().sort(), [false,true])
    assert.deepEqual(await Promise.all(exits), [[0],[0]])
    assert.equal(latch[1], 1)
    assert.equal(watchers(db, projectId)[0].status, 'woken')
  } finally {
    await Promise.all(workers.map(w => w.terminate()))
  }
})

test('lease heartbeat carries configured TTL across checkpoints, protects long work and fences stale writers', async t => {
  const adapter = new Pending()
  const { host, db, projectId, itemId } = fixture(t, adapter)
  assert.throws(() => host.startRun(projectId, itemId, { leaseTtlMs: -1 }))
  const started = host.run(projectId, itemId, { leaseTtlMs: 120000 })
  const lease = adapter.calls[0]
  const { runId, fencingToken } = lease
  const run = () => runRecord(db, projectId, runId)
  assert.equal(Number(run().lease_expires_at) - run().startMs, 120000)
  assert.throws(() => host.renewLease(runId, fencingToken + 1), { code: 'STALE_LEASE' })
  assert.throws(() => host.renewLease(runId, fencingToken, 0))
  commitStep(db, lease, { role: 'assistant', title: '核对', content: '记录' })
  assert.ok(Number(run().lease_expires_at) >= run().startMs + 120000)
  const before = Number(run().lease_expires_at)
  const heartbeat = host.renewLease(runId, fencingToken, 240000)
  assert.ok(heartbeat.leaseExpiresAt > before)
  assert.equal(host.recoverOnStartup(before + 1).paused, 0)
  db.exec('UPDATE runs SET lease_expires_at=0')
  assert.throws(() => host.renewLease(runId, fencingToken), { code: 'STALE_LEASE' })
  adapter.release()
  assert.equal((await started).status, 'paused')
  assert.equal(run().lease_expires_at, null)
})
