import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { transaction } from '../src/db/index.ts'
import { claim } from '../src/service/scheduler.ts'
import { runRecord } from '../src/service/traces.ts'
import { fixture, Pending } from './fixture.ts'

const intent = { actionKind: 'create', targetSystem: 'offline', idempotencyKey: 'one', payloadDigest: 'digest' }
const actor = { reconciledBy: '核对人', note: '人工查验记录' }

for (const decision of ['confirmed_applied', 'confirmed_not_applied'] as const) {
  test('lost receipt durable across reopen with zero replay, then ' + decision, async t => {
    const adapter = new Pending()
    const { db, path, host, projectId, other, itemId, reopen } = fixture(t, adapter)
    const { ref } = transaction(db, () => {
      const result = claim(db, adapter, 'owner', projectId, itemId, {})
      assert.equal(result.kind, 'new')
      return result
    })
    const reader = new DatabaseSync(path, { readOnly: true })
    let calls = 0
    const readIntent = () => reader.prepare('SELECT * FROM tool_attempts').get()
    let saved: ReturnType<typeof readIntent>
    const lost = await host.executeExternalAction({ ...ref, ...intent }, async () => {
      calls++
      saved = readIntent()
      throw new Error('connection lost')
    })
    reader.close()
    assert.ok(saved)
    assert.equal(saved.status, 'pending')
    assert.equal(saved.payload_digest, 'digest')
    assert.equal(saved.idempotency_key, 'one')
    assert.equal(saved.fencing_token, ref.fencingToken)
    assert.equal(lost.status, 'unknown')
    const next = reopen()
    const executor = async () => { calls++; return 'receipt' }
    const id = String(lost.attemptId)
    assert.equal(next.toolAttempts(projectId)[0].attemptId, id)
    assert.deepEqual(next.toolAttempts(other), [])
    assert.deepEqual(next.recoverOnStartup(), { paused: 0, unknown: 0 })
    await assert.rejects(next.executeExternalAction({ ...ref, ...intent }, executor), { code: 'STALE_LEASE' })
    assert.throws(() => next.resumeRun(projectId, ref.runId), { code: 'RECONCILE_REQUIRED' })
    assert.throws(() => next.reconcileToolAttempt(other, id, { ...actor, decision }), { code: 'PROJECT_SCOPE' })
    const result = next.reconcileToolAttempt(projectId, id, { ...actor, decision })
    assert.equal(result.reconciled_by, actor.reconciledBy)
    assert.equal(result.reconcile_note, actor.note)
    assert.ok(Number(result.reconciled_at) > 0)
    assert.throws(() => next.reconcileToolAttempt(projectId, id, { ...actor, decision }), { code: 'ALREADY_SETTLED' })
    assert.equal(calls, 1)
    assert.equal(adapter.calls.length, 0)
    const current = next.resumeRun(projectId, ref.runId)
    await assert.rejects(next.executeExternalAction({ ...current, ...intent }, executor), { code: 'DUPLICATE_ACTION' })
    const replacement = { ...current, ...intent, idempotencyKey: 'two' }
    if (decision === 'confirmed_applied') {
      assert.equal(result.status, 'succeeded')
      assert.equal(current.checkpointStep, 1)
      await assert.rejects(next.executeExternalAction(replacement, executor), { code: 'DUPLICATE_ACTION' })
      assert.equal(calls, 1)
    } else {
      assert.equal(result.status, 'failed')
      assert.equal(current.checkpointStep, 0)
      assert.equal((await next.executeExternalAction(replacement, executor)).receiptRef, 'receipt')
      assert.equal(calls, 2)
    }
    next.cancel(projectId, current.runId)
    adapter.release()
  })
}

test('timeout of uncooperative executor and missing receipt are both unknown, keys scoped per project', async t => {
  const adapter = new Pending()
  const { host, projectId, itemId, other } = fixture(t, adapter)
  const first = host.startRun(projectId, itemId)
  const lost = await host.executeExternalAction({ ...first, ...intent, timeoutMs: 10 }, () => new Promise(() => {}))
  assert.equal(lost.status, 'unknown')
  host.patchBot('fdeer', { projectId: other, member: true })
  const second = host.startRun(other, host.createItem(other, '另一项', 'single_bot', 'fdeer').itemId)
  const missing = await host.executeExternalAction({ ...second, ...intent }, async () => '')
  assert.equal(missing.status, 'unknown')
  assert.equal(host.toolAttempts(other).length, 1)
  assert.equal(host.toolAttempts(projectId).length, 1)
  adapter.release()
})

test('sleep recovery is idempotent, fences a late receipt and preserves manual reconciliation', async t => {
  const adapter = new Pending()
  const { host, projectId, itemId, db } = fixture(t, adapter)
  const run = host.startRun(projectId, itemId)
  const response = Promise.withResolvers<string>()
  const inFlight = host.executeExternalAction({ ...run, ...intent }, () => response.promise)
  const now = Number(run.lease_expires_at) + 45 * 60_000
  assert.deepEqual(host.recoverOnStartup(now), { paused: 1, unknown: 1 })
  assert.deepEqual(host.recoverOnStartup(now), { paused: 0, unknown: 0 })
  assert.equal(db.prepare('SELECT pause_reason FROM runs').get()!.pause_reason, 'lease_expired_recovered')
  const id = String(host.toolAttempts(projectId)[0].attemptId)
  host.reconcileToolAttempt(projectId, id, { decision: 'confirmed_not_applied', ...actor })
  response.resolve('late')
  const result = await inFlight
  assert.equal(result.status, 'failed')
  assert.equal(result.receiptRef, null)
  assert.equal(runRecord(db, projectId, run.runId).checkpointStep, 0)
  adapter.release()
})

test('intent insert and settlement failures propagate, pending after crash becomes unknown on reopen', async t => {
  const { host, projectId, itemId, db, reopen } = fixture(t, new Pending())
  const run = host.startRun(projectId, itemId)
  let calls = 0
  const executor = async () => { calls++; return 'receipt' }
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON tool_attempts BEGIN SELECT RAISE(ABORT,'intent disk'); END")
  await assert.rejects(host.executeExternalAction({ ...run, ...intent }, executor), /intent disk/)
  assert.equal(calls, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM work_steps').get()!.n, 1)
  db.exec(`DROP TRIGGER fail; CREATE TRIGGER fail BEFORE UPDATE ON tool_attempts WHEN NEW.status='succeeded'
    BEGIN SELECT RAISE(ABORT,'receipt disk'); END`)
  await assert.rejects(host.executeExternalAction({ ...run, ...intent }, executor), /receipt disk/)
  assert.equal(calls, 1)
  const next = reopen()
  assert.equal(next.toolAttempts(projectId, 'pending').length, 1)
  assert.deepEqual(next.recoverOnStartup(), { paused: 1, unknown: 1 })
  assert.equal(next.toolAttempts(projectId)[0].status, 'unknown')
  assert.equal(next.items(projectId)[0].status, 'paused')
  assert.equal(calls, 1)
})

test('abrupt process exit after intent commit recovers without executing again', t => {
  const { path, projectId, itemId, reopen } = fixture(t)
  const child = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', `
    import { openDatabase } from './src/db/index.ts'
    import { Host } from './src/service/host.ts'
    import { Pending } from './tests/fixture.ts'
    const [path, projectId, itemId] = process.argv.slice(1)
    const host = new Host(openDatabase(path), new Pending())
    const run = host.startRun(projectId, itemId)
    await host.executeExternalAction({ ...run, ...${JSON.stringify(intent)} }, async () => process.exit(27))
  `, path, projectId, itemId])
  assert.equal(child.status, 27, child.stderr.toString())
  const next = reopen()
  assert.equal(next.toolAttempts(projectId, 'pending').length, 1)
  assert.deepEqual(next.recoverOnStartup(), { paused: 1, unknown: 1 })
  assert.deepEqual(next.recoverOnStartup(), { paused: 0, unknown: 0 })
  const [action] = next.toolAttempts(projectId)
  assert.equal(action.idempotency_key, intent.idempotencyKey)
  assert.throws(() => next.resumeRun(projectId, String(action.runId)), { code: 'RECONCILE_REQUIRED' })
})

test('external writes blocked before executor on expired token, missing permission or depleted cap', async t => {
  const adapter = new Pending()
  const { host, projectId, itemId, db } = fixture(t, adapter)
  host.configure({ projectId }, 'set', { permissions: ['execute'] })
  const run = host.startRun(projectId, itemId)
  let calls = 0
  const execute = async () => { calls++; return 'receipt' }
  await assert.rejects(host.executeExternalAction({ ...run, ...intent }, execute), { code: 'PERMISSION_DENIED' })
  db.exec('UPDATE runs SET lease_expires_at=1')
  await assert.rejects(host.executeExternalAction({ ...run, ...intent }, execute), { code: 'STALE_LEASE' })
  host.configure({ projectId }, 'follow')
  const fresh = host.resumeRun(projectId, run.runId)
  await assert.rejects(host.executeExternalAction({ ...fresh, ...intent, costCents: 6100 }, execute), { code: 'BUDGET_EXCEEDED' })
  assert.equal(calls, 0)
  assert.equal(host.items(projectId)[0].status, 'paused')
  adapter.release()
})
