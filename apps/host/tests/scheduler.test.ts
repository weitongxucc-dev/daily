import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { openDatabase } from '../src/db/index.ts'
import { ScriptedAdapter, type Context, type Step } from '../src/harness/index.ts'
import { Host } from '../src/service/host.ts'
import { commitStep } from '../src/service/scheduler.ts'
import { runRecord, traces } from '../src/service/traces.ts'
import { fixture, Pending } from './fixture.ts'

const step: Step = { role: 'assistant', title: '起草', content: '初稿', artifact: '原稿', costCents: 100 }

class TwoSteps extends ScriptedAdapter {
  calls: number[] = []
  hold = Promise.withResolvers<void>()
  async execute(ctx: Context, emit: (step: Step) => void) {
    for (let i = ctx.checkpointStep; i < 2; i++) {
      this.calls.push(i)
      emit({ ...step, title: '工作' + i })
      if (!i) await this.hold.promise
    }
    return '完成'
  }
}

test('two connections, single lease, resume latest checkpoint only, stale token and late emit fenced', async t => {
  const adapter = new TwoSteps()
  const { host, db, path, projectId, itemId } = fixture(t, adapter)
  const peer = new Host(openDatabase(path), adapter)
  t.after(() => peer.db.close())
  const first = host.run(projectId, itemId)
  const firstId = String(db.prepare('SELECT runId FROM runs').get()!.runId)
  const old = runRecord(db, projectId, firstId)
  assert.throws(() => peer.startRun(projectId, itemId), { code: 'BUSY' })
  assert.equal(peer.pauseRun(projectId, firstId).checkpointStep, 1)
  assert.throws(() => host.startRun(projectId, itemId), { code: 'INVALID_RESUME' })
  const next = peer.resumeRun(projectId, firstId)
  assert.ok(next.fencingToken > old.fencingToken)
  assert.equal(next.checkpointStep, 1)
  assert.throws(() => commitStep(db, old, step), { code: 'STALE_LEASE' })
  assert.throws(() => commitStep(db, { ...next, fencingToken: old.fencingToken }, step), { code: 'STALE_LEASE' })
  assert.throws(() => host.cancel(projectId, firstId), { code: 'STALE_LEASE' })
  assert.throws(() => host.pauseRun(projectId, firstId), { code: 'STALE_LEASE' })
  adapter.hold.resolve()
  assert.equal((await first).status, 'paused')
  assert.equal(runRecord(db, projectId, next.runId).status, 'completed')
  assert.equal(db.prepare('SELECT resumed_from_run_id FROM runs WHERE runId=?').get(next.runId)!.resumed_from_run_id, firstId)
  assert.equal(traces(db, projectId, firstId).artifacts.length, 1)
  assert.deepEqual(adapter.calls, [0, 1, 1]) // old adapter tried step 1 again after being fenced
  assert.equal(db.prepare("SELECT count(*) n FROM work_steps WHERE title='工作1'").get()!.n, 1)
  assert.throws(() => peer.resumeRun(projectId, firstId), { code: 'INVALID_RESUME' })
})

test('per-step cap preserves draft and spent amount, no launch until explicit funded resume', async t => {
  const adapter = new TwoSteps()
  adapter.hold.resolve()
  const { host, db, projectId, itemId, reopen } = fixture(t, adapter)
  host.configure({ projectId, itemId }, 'set', { budget: 1 })
  const first = await host.run(projectId, itemId)
  assert.ok('runId' in first)
  assert.equal(first.status, 'paused')
  assert.equal(first.checkpointStep, 1)
  assert.equal(first.spent_cents, 100)
  assert.equal(db.prepare('SELECT pause_reason FROM runs').get()!.pause_reason, 'budget_exhausted')
  assert.equal(traces(db, projectId, first.runId).artifacts[0].content, '原稿')
  const next = reopen()
  assert.throws(() => next.resumeRun(projectId, first.runId), { code: 'BUDGET_EXCEEDED' })
  next.configure({ projectId, itemId }, 'set', { budget: 2 })
  assert.equal(next.items(projectId)[0].status, 'paused')
  assert.deepEqual(adapter.calls, [0, 1])
  const resumed = next.resumeRun(projectId, first.runId)
  await setImmediate()
  const done = runRecord(next.db, projectId, resumed.runId)
  assert.equal(done.status, 'completed')
  assert.equal(done.checkpointStep, 2)
  assert.equal(done.spent_cents, 200)
  assert.deepEqual(adapter.calls, [0, 1, 1])
})

for (const status of ['paused', 'cancelled']) {
  test('non-cooperative emit after ' + status + ' returns durable receipt', async t => {
    const adapter = new TwoSteps()
    const { host, db, projectId, itemId } = fixture(t, adapter)
    const result = host.run(projectId, itemId)
    const id = String(db.prepare('SELECT runId FROM runs').get()!.runId)
    if (status === 'paused') host.pauseRun(projectId, id)
    else host.cancel(projectId, id)
    adapter.hold.resolve()
    assert.equal((await result).status, status)
    assert.equal(traces(db, projectId, id).artifacts.length, 1)
    assert.equal(runRecord(db, projectId, id).checkpointStep, 1)
  })
}

test('expired lease rejects step before recovery and does not accept final output', async t => {
  const adapter = new Pending()
  const { host, db, projectId, itemId } = fixture(t, adapter)
  const result = host.run(projectId, itemId)
  db.exec('UPDATE runs SET lease_expires_at=0')
  assert.throws(() => commitStep(db, adapter.calls[0], step), { code: 'STALE_LEASE' })
  adapter.release()
  assert.equal((await result).status, 'paused')
  assert.equal(db.prepare('SELECT pause_reason FROM runs').get()!.pause_reason, 'lease_expired_recovered')
  assert.equal(db.prepare('SELECT * FROM artifacts').get(), undefined)
})

test('emit write failure rolls back debit, message, trace, artifact and checkpoint even if adapter swallows it', async t => {
  const adapter = new ScriptedAdapter()
  adapter.execute = async (_, emit) => {
    assert.throws(() => emit(step), /checkpoint disk/)
    return '不应交付'
  }
  const { host, db, projectId, itemId } = fixture(t, adapter)
  db.exec(`CREATE TRIGGER fail BEFORE UPDATE OF checkpoint_step ON runs
    BEGIN SELECT RAISE(ABORT,'checkpoint disk'); END`)
  await assert.rejects(host.run(projectId, itemId), /checkpoint disk/)
  const run = db.prepare('SELECT * FROM runs').get()!
  assert.equal(run.status, 'failed')
  assert.equal(run.spent_cents, 0)
  assert.equal(run.checkpoint_step, 0)
  const result = traces(db, projectId, String(run.runId))
  assert.deepEqual(result.spans.map(s => s.title), ['工作要求', '执行失败'])
  assert.equal(result.artifacts.length, 0)
  assert.equal(db.prepare("SELECT 1 FROM agent_messages WHERE content='初稿'").get(), undefined)
})
