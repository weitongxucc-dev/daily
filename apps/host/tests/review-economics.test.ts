import test from 'node:test'
import assert from 'node:assert/strict'
import { ScriptedAdapter, type Step } from '../src/harness/index.ts'
import { reviews, submitReview } from '../src/service/review.ts'
import { summarizeEconomics } from '../src/service/economics.ts'
import { fixture, Pending } from './fixture.ts'

test('author comes from artifact run, independent checks fail closed, history cannot be replaced', async t => {
  const { host, db, projectId, itemId, botId, other, reopen } = fixture(t)
  await host.run(projectId, itemId)
  const artifactId = String(db.prepare('SELECT artifactId FROM artifacts').get()!.artifactId)
  const input = { artifactId, targetArtifactVersion: 1, reviewerId: 'zhiwei' }
  const verified = { item: '用时', status: 'verified' as const, evidenceRefs: ['来源一'] }
  const good = { ...input, checks: [verified] }
  assert.throws(() => submitReview(db, projectId, { ...good, reviewerId: botId }), { code: 'SELF_REVIEW' })
  assert.throws(() => db.prepare(`INSERT INTO reviews VALUES('v',?,?,1,'fdeer','fdeer','[]','approved')`)
    .run(projectId, artifactId), /CHECK constraint/)
  assert.throws(() => db.prepare(`INSERT INTO reviews VALUES('v',?,?,1,'fdeer','other','[]','approved')`)
    .run(projectId, artifactId), /invalid review/)
  assert.throws(() => submitReview(db, other, good), { code: 'PROJECT_SCOPE' })
  assert.throws(() => submitReview(db, projectId, good), { code: 'NOT_MEMBER' })
  host.patchBot('zhiwei', { active: true })
  host.patchBot('zhiwei', { projectId, member: true })
  assert.throws(() => submitReview(db, projectId, { ...good, targetArtifactVersion: 2 }))
  assert.throws(() => submitReview(db, projectId, { ...good, checks: [{ ...verified, status: 'ok' as never }] }))
  assert.throws(() => submitReview(db, projectId, { ...good, verdict: 'approved' } as typeof good))
  for (const status of ['conflict','insufficient','uncovered'] as const) {
    const checks = [verified, { item: '结论', status, evidenceRefs: [] }]
    assert.equal(submitReview(db, projectId, { ...input, checks }).verdict, 'needs_review')
  }
  for (const checks of [[], [{ ...verified, evidenceRefs: [] }]]) {
    assert.equal(submitReview(db, projectId, { ...input, checks }).verdict, 'needs_review')
  }
  const pass = submitReview(db, projectId, good)
  assert.equal(pass.verdict, 'approved')
  assert.equal(summarizeEconomics(db, projectId).acceptedResults, 0)
  assert.throws(() => db.exec("UPDATE reviews SET verdict='approved'"), /immutable/)
  assert.throws(() => db.exec('DELETE FROM reviews'), /immutable/)
  assert.throws(() => db.exec(`INSERT OR REPLACE INTO reviews
    SELECT verdictId,projectId,artifactId,targetArtifactVersion,reviewer_id,author_bot_id,checks,'approved' FROM reviews`))
  assert.deepEqual(reviews(db, other), [])
  const history = reviews(reopen().db, projectId)
  assert.equal(history.length, 6)
  assert.equal(history[0].checks[1].status, 'conflict')
  assert.equal(history.at(-1)!.verdictId, pass.verdictId)
})

const step: Step = { role: 'assistant', title: '计算', content: '草稿', artifact: '依据' }
test('per accepted result includes failures, cancellations and rework, distinct buckets preserve mixed unknown', async t => {
  const adapter = new ScriptedAdapter()
  const { host, db, projectId, other, itemId, reopen } = fixture(t, adapter)
  const summary = () => summarizeEconomics(db, projectId)
  assert.equal(summary().totalCents, null)
  const run = (usage: Partial<Step>, outcome = 'ok') => {
    adapter.execute = async (_, emit) => {
      emit({ ...step, ...usage })
      if (outcome === 'fail') throw new Error('断开')
      if (outcome === 'cancel') throw new DOMException('取消', 'AbortError')
      return '交付'
    }
    return host.run(projectId, itemId)
  }
  await assert.rejects(run({ costBucket: 'api_actual', costCents: 15 }, 'fail'), { code: 'EXECUTION_FAILED' })
  assert.equal((await run({ costBucket: 'subscription', costCents: 25 }, 'cancel')).status, 'cancelled')
  await run({ costBucket: 'estimated', costCents: 30 })
  await run({ costBucket: 'local', costCents: 0 })
  assert.equal(summary().costPerAcceptedResult, null)
  assert.deepEqual(Object.values(summary().byBucket).map(b => b.totalCents), [25,15,30,0])
  const accept = db.prepare(`INSERT INTO acceptances SELECT ?,projectId,artifactId,version,'人工',?,?,'凭据'
    FROM artifacts WHERE content='交付' ORDER BY rowid LIMIT 1 OFFSET ?`)
  accept.run('1','accepted',1,0)
  accept.run('2','accepted',2,0)
  assert.equal(summary().costPerAcceptedResult, 70)
  accept.run('3','accepted',3,1)
  assert.equal(summary().costPerAcceptedResult, 35)
  accept.run('4','rejected',4,1)
  assert.equal(summary().costPerAcceptedResult, 70)
  assert.equal(summarizeEconomics(db, other).acceptedResults, 0)
  await run({ costBucket: 'api_actual', costCents: null })
  await run({ costBucket: 'subscription' })
  const result = summarizeEconomics(reopen().db, projectId)
  assert.equal(result.byBucket.api_actual.totalCents, null)
  assert.equal(result.byBucket.api_actual.unknownCount, 1)
  assert.equal(result.byBucket.subscription.totalCents, null)
  assert.equal(result.byBucket.estimated.totalCents, 30)
  assert.equal(result.totalCents, null)
  assert.equal(result.costPerAcceptedResult, null)
})

test('ledger failure blocks both external dispatch and terminal success without a billed emission', async t => {
  const adapter = new Pending()
  const { db, host, projectId, itemId } = fixture(t, adapter)
  const running = host.run(projectId, itemId)
  const ref = adapter.calls[0]
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON cost_ledger BEGIN SELECT RAISE(ABORT,'disk'); END")
  let dispatched = 0
  await assert.rejects(host.executeExternalAction({ ...ref, actionKind: 'create', targetSystem: 'offline',
    payloadDigest: 'one', idempotencyKey: 'one', costBucket: 'api_actual', costCents: 11 },
  async () => { dispatched++; return 'receipt' }), /disk/)
  assert.equal(dispatched, 0)
  assert.equal(db.prepare('SELECT 1 FROM tool_attempts').get(), undefined)
  assert.equal(db.prepare('SELECT spent_cents FROM runs').get()!.spent_cents, 0)
  adapter.release()
  await assert.rejects(running, { code: 'EXECUTION_FAILED' })
  assert.equal(db.prepare('SELECT status FROM runs').get()!.status, 'failed')
  assert.equal(db.prepare('SELECT 1 FROM artifacts').get(), undefined)
  assert.equal(summarizeEconomics(db, projectId).totalCents, null)
})

for (const failure of ["RAISE(ABORT,'disk')", 'RAISE(IGNORE)']) {
  test('ledger failure rolls back emission, budget and artifact even if adapter returns output ' + failure, async t => {
    const adapter = new ScriptedAdapter()
    const { db, host, projectId, itemId } = fixture(t, adapter)
    db.exec(`CREATE TRIGGER fail BEFORE INSERT ON cost_ledger BEGIN SELECT ${failure}; END`)
    adapter.execute = async (_, emit) => {
      assert.throws(() => emit({ ...step, costCents: 20 }))
      return '不应成功'
    }
    await assert.rejects(host.run(projectId, itemId), /disk|费用未能保存/)
    const run = db.prepare('SELECT * FROM runs').get()!
    assert.equal(run.status, 'failed')
    assert.equal(run.spent_cents, 0)
    assert.equal(run.checkpoint_step, 0)
    assert.equal(db.prepare("SELECT 1 FROM agent_messages WHERE content='草稿'").get(), undefined)
    assert.equal(db.prepare('SELECT 1 FROM artifacts').get(), undefined)
    assert.equal(db.prepare('SELECT 1 FROM cost_ledger').get(), undefined)
    assert.equal(db.prepare('SELECT count(*) n FROM trace_spans').get()!.n, 2)
  })
}
