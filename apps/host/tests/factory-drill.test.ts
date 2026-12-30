import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, Pending } from './fixture.ts'
import { actions, human, manifest, privateText, produce, returned, reviewerId, sign } from './delivery-fixture.ts'
import { createDelivery, deliveries } from '../src/service/delivery-record.ts'
import { portal } from '../src/service/portal.ts'
import { withGitDelivery } from '../src/service/git-delivery.ts'
import { addUtterance, archiveMeeting, meetings, openMeeting, promoteAction, saveSegment } from '../src/service/meeting.ts'
import { board } from '../src/service/board.ts'
import { controlRoom } from '../src/service/home.ts'
import { submitReview } from '../src/service/review.ts'
import { Host } from '../src/service/host.ts'
import { openDatabase } from '../src/db/index.ts'
import { ScriptedAdapter } from '../src/harness/index.ts'

// Real behavior checks against the rules read back in the independent worktree.
function suite(retest: boolean) {
  return (source: string) => {
    const rules = JSON.parse(source)
    const entries = new Map<string, { sent: boolean, attempts: number }>()
    function notify(order: string, event: string, failures: number) {
      const key = rules.byEvent ? JSON.stringify([order,event]) : order
      const existing = entries.get(key)
      if (existing) return existing
      const entry = { sent: false, attempts: 0 }
      while (entry.attempts <= rules.retries && !entry.sent) entry.sent = ++entry.attempts > failures
      entries.set(key, entry)
      return entry
    }
    const first = notify('BX-0681','RET-01',0)
    const exhausted = notify('other','RET-01',4)
    function resend(authorized: boolean) {
      if (!authorized || exhausted.sent) return false
      return exhausted.sent = true
    }
    const checks = [first.sent && first.attempts === 1, notify('BX-0681','RET-01',0) === first,
      notify('recovery','RET-01',2).sent, !exhausted.sent && exhausted.attempts === 3,
      !resend(false), resend(true) && !resend(true)]
    if (retest) checks.push(notify('BX-0681','RET-02',0) !== first)
    return { passed: checks.filter(Boolean).length, total: checks.length }
  }
}

test('BX-0681 continuous factory drill: return, independent retest, sign, observe, sleep and second FDE', async t => {
  const { db, host, projectId: a, other: b, path, reopen } = fixture(t)
  const quote = '报销退单提醒延迟八分钟，二次退回还会漏发。'
  const m = openMeeting(db, { projectId: a, status: 'recording' })
  const meetingId = String(m.meetingId)
  const clip = saveSegment(db, meetingId, { projectId: a, track: 'mic', startMs: 57000, endMs: 60000,
    audioBase64: 'YWJj' })
  const line = addUtterance(db, meetingId, { projectId: a, segmentId: String(clip.segmentId), startMs: 58000,
    endMs: 59500, text: quote, classification: 'action' })
  const up = String(promoteAction(db, meetingId, { projectId: a, utteranceId: String(line.utteranceId), actionIndex: 0,
    title: '#42 修复提醒', ownerId: 'fdeer', botId: 'fdeer', dueAt: Date.now() + 86400000,
    feedbackAt: Date.now() + 86400000 }).itemId)
  archiveMeeting(db, meetingId, { projectId: a, summary: '确认 H-07' })
  const v1 = JSON.stringify({ byEvent: false, retries: 2 })
  const v2 = JSON.stringify({ byEvent: true, retries: 2 })
  await produce(host, a, up)
  const first = createDelivery(db, a, manifest(up, v1, true))
  const old = actions(db, first)
  const signed = await withGitDelivery(db, a, up, 'online_software', async git => {
    assert.throws(() => git.submit(first.deliveryId, reviewerId, v1))
    const one = git.submit(first.deliveryId, first.authorId, v1)
    assert.throws(() => git.integrate(first.deliveryId, first.authorId, suite(false)))
    assert.deepEqual(git.inspect(first.deliveryId, reviewerId, suite(false)), { passed: 6, total: 6 })
    assert.equal(git.integrate(first.deliveryId, reviewerId, suite(false)), one)
    const rejected = old.complete(one)
    old.change('clauses', { ...returned, itemId: 'online_software' })
    assert.equal(old.read().clauses.find(c => c.clauseId === 'AC2')!.status, 'return')
    assert.throws(() => old.change('sign', sign(rejected)))
    assert.equal(host.items(a, up)[0].decision_reason, 'rejected')
    assert.equal(host.items(a, up)[0].botId, first.authorId)
    human(db, a, up, 'replan')
    assert.throws(() => old.change('clauses', { ...returned, actorId: reviewerId, result: 'red', evidence: '伪报失败' }))
    const red = git.inspect(first.deliveryId, reviewerId, suite(true))
    assert.deepEqual(red, { passed: 6, total: 7 })
    assert.throws(() => old.change('clauses', { ...returned, actorId: first.authorId, result: 'red', evidence: '6/7' }))
    old.change('clauses', { ...returned, actorId: reviewerId, result: 'red', evidence: '6/7' })
    await produce(host, a, up)
    assert.throws(() => createDelivery(db, a, manifest(up, v1, true)))
    const unrelated = manifest(up, v1, true)
    unrelated.items[1].digest = 'f'.repeat(64)
    assert.throws(() => createDelivery(db, a, unrelated))
    const second = createDelivery(db, a, manifest(up, v2, true))
    assert.equal(second.version, 2)
    assert.equal(first.reviewItemId, second.reviewItemId)
    assert.notEqual(first.artifactId, second.artifactId)
    const next = actions(db, second)
    const two = git.submit(second.deliveryId, second.authorId, v2)
    assert.notEqual(two, one)
    assert.throws(() => git.integrate(second.deliveryId, reviewerId, () => red))
    assert.deepEqual(git.inspect(second.deliveryId, reviewerId, suite(true)), { passed: 7, total: 7 })
    assert.equal(git.integrate(second.deliveryId, reviewerId, suite(true)), two)
    assert.throws(() => next.change('clauses', { clauseId: 'AC2', actorId: reviewerId, status: 'pass', evidence: '6/7' }))
    assert.throws(() => next.proofs(one))
    const beforeFailure = next.complete(two)
    git.inspect(second.deliveryId, reviewerId, () => red)
    assert.throws(() => next.change('sign', sign(beforeFailure)))
    assert.throws(() => next.proofs(two))
    git.inspect(second.deliveryId, reviewerId, suite(true))
    const current = next.complete(two)
    assert.equal(current.items.length, 5)
    next.change('sign', sign(current))
    assert.throws(() => next.proofs(two))
    assert.throws(() => next.pass())
    assert.throws(() => next.handover())
    assert.equal(deliveries(db, a)[1].outcomes.length, 0)
    const frozen = next.read()
    const cases = [
      [{},'pending_observation'], [{ observed: 40 },'insufficient_evidence'],
      [{ observed: 490, evidence: '监测一' },'worsened'], [{ observed: 480, evidence: '监测二' },'unchanged'],
      [{ observed: 80, evidence: '监测三' },'improved_below_target'],
      [{ observed: 60, evidence: '监测四' },'improved_on_target']
    ] as const
    for (const [measurement, outcome] of cases) {
      next.change('outcomes', { baseline: 480, target: 60, ...measurement })
      assert.equal(portal(db, a, second.deliveryId).outcome, outcome)
      assert.deepEqual(next.read(), frozen)
    }
    const view = portal(db, a, second.deliveryId)
    assert.equal(view.stage, 'improved')
    assert.equal(view.signature?.source, 'client_in_person')
    assert.equal(view.items.length, 5)
    for (const token of [...privateText.split(' '),quote,up,reviewerId,one,two,'RET-02','H-07','周总']) {
      assert.ok(!JSON.stringify(view).includes(token), token)
    }
    assert.throws(() => portal(db, b, second.deliveryId))
    return second.deliveryId
  })

  // Keep the signed history in place while three customer projects accumulate five live decisions.
  const c = host.createProject('丙').projectId
  const projects = [a,b,c]
  const pending = new Pending()
  const peers = projects.map(() => new Host(openDatabase(path), pending))
  for (const peer of peers) t.after(() => peer.db.close())
  for (const p of projects) {
    for (const bot of ['fdeer',reviewerId]) host.patchBot(bot, { projectId: p, member: true })
  }
  const task = (p: string, bot = 'fdeer') => host.createItem(p, '客户私密材料' + p, 'single_bot', bot).itemId
  const changed = task(a), failed = task(b), rejected = task(b), disputed = task(c), lost = task(c, reviewerId)
  await produce(host, b, rejected)
  const draft = createDelivery(db, b, { ...manifest(rejected), issue: '乙独有问题' })
  const returnedWork = actions(db, draft)
  returnedWork.complete()
  const runs = [peers[0].run(a, changed), peers[1].run(b, task(b, reviewerId)), peers[2].run(c, lost)]
  assert.equal(board(db, projects).active.length, 3)
  assert.deepEqual(new Set(pending.calls.map(x => x.botId)), new Set(['fdeer',reviewerId]))
  human(db, a, changed, 'changed')
  await assert.rejects(new Host(db, new ScriptedAdapter('fail')).run(b, failed), { code: 'EXECUTION_FAILED' })
  returnedWork.change('clauses', returned)
  await host.run(c, disputed)
  const artifact = db.prepare('SELECT a.* FROM artifacts a JOIN runs r USING(projectId,runId) WHERE r.itemId=?').get(disputed)!
  const verdict = submitReview(db, c, { reviewerId, artifactId: String(artifact.artifactId), targetArtifactVersion: 1,
    checks: [{ item: '凭证', status: 'conflict', evidenceRefs: ['证据冲突'] }] })
  assert.equal(verdict.verdict, 'needs_review')
  const lease = pending.calls.find(x => x.itemId === lost)!
  let writes = 0, reply!: (receipt: string) => void
  const receipt = new Promise<string>(resolve => { reply = resolve })
  const effect = peers[2].executeExternalAction({ ...lease, actionKind: '登记', targetSystem: '本地演练',
    idempotencyKey: 'once', payloadDigest: 'sample' }, async () => { writes++; return receipt })
  assert.equal(host.toolAttempts(c, 'pending').length, 1)
  assert.deepEqual(host.recoverOnStartup(), { paused: 1, unknown: 1 })
  reply('迟到回执')
  assert.equal((await effect).status, 'unknown')
  pending.release()
  await Promise.all(runs)
  const secondFde = reopen()
  assert.deepEqual(secondFde.recoverOnStartup(), { paused: 0, unknown: 0 })
  assert.throws(() => secondFde.resumeRun(c, lease.runId), { code: 'RECONCILE_REQUIRED' })
  const expected = [[a,changed,'changed'],[b,failed,'failed'],[b,rejected,'rejected'],
    [c,disputed,'disputed'],[c,lost,'unknown']]
  const calls = pending.calls.length
  for (const p of [undefined,...projects]) {
    const room = controlRoom(secondFde.db, p)
    const actual = room.groups.flatMap(g => g.items.map(i => [i.projectId, i.itemId, i.reason]))
    assert.deepEqual(actual.sort(), expected.filter(row => !p || row[0] === p).sort())
    assert.ok(!JSON.stringify(room).includes('私密材料'))
  }
  assert.equal(pending.calls.length, calls)
  assert.equal(writes, 1)
  assert.equal(secondFde.toolAttempts(b).length, 0)
  const history = deliveries(secondFde.db, a)
  assert.ok(!JSON.stringify(history).includes('乙独有问题'))
  assert.ok(!JSON.stringify(deliveries(secondFde.db, b)).includes(quote))
  assert.deepEqual(deliveries(secondFde.db, c), [])
  const final = history.find(d => d.deliveryId === signed)!
  const prior = history.find(d => d.deliveryId === final.previousId)!
  assert.equal(final.signatures[0].manifestDigest, final.manifestDigest)
  assert.equal(final.signatures[0].signerId, '周总')
  assert.equal(final.attempts[1].base, prior.attempts[1].head)
  assert.ok(final.attempts.every(g => g.status === 'succeeded'))
  assert.ok(prior.events.some(e => e.action === 'test' && e.detail.reproduction && e.detail.passed === 6 && e.detail.total === 7))
  assert.ok(final.events.some(e => e.action === 'test' && e.detail.passed === 7 && e.detail.total === 7))
  assert.equal(final.items.find(i => i.kind === 'online_software')!.proof.testSha, final.attempts[1].head)
  assert.ok(final.handovers.every(h => h.receipt && h.recipient))
  assert.equal(final.outcomes.length, 6)
  assert.equal(final.issue, 'H-07 · BX-0681 提醒延迟')
  assert.equal(final.scope, 'S-01')
  assert.ok(prior.events.some(e => e.detail.sample === 'RET-02' && e.detail.actorId === '周总'))
  assert.ok(final.transitions.some(x => x.decision === 'rejected'))
  const ac = final.clauses.find(c => c.clauseId === 'AC2')!
  assert.deepEqual([ac.defect,ac.redRef,ac.greenRef], ['RET-02','6/7','7/7'])
  const source = final.source!
  assert.equal(source.confirmed_snapshot, quote)
  const original = meetings(secondFde.db, a, String(source.meetingId)) as any
  const utterance = original.utterances.find((u: any) => u.utteranceId === source.utteranceId)
  assert.equal(utterance.startMs, 58000)
  const segment = meetings(secondFde.db, a, String(source.meetingId), utterance.segmentId) as any
  assert.equal(segment.audioBase64, 'YWJj')
  assert.throws(() => meetings(secondFde.db, b, String(source.meetingId), utterance.segmentId))
  assert.deepEqual(secondFde.db.prepare('PRAGMA foreign_key_check').all(), [])
})
