import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './fixture.ts'
import { actions, clientId, confirm, human, manifest, produce, proofFor, returned, reviewerId, sign } from './delivery-fixture.ts'
import { createDelivery, deliveries, record } from '../src/service/delivery-record.ts'
import { portal } from '../src/service/portal.ts'
import { controlRoom } from '../src/service/home.ts'
import { reconcileGit, withGitDelivery } from '../src/service/git-delivery.ts'
import { openDatabase } from '../src/db/index.ts'

test('no missing role, proof, unresolved clause, skipped gate, stale signature or self-approval', async t => {
  const { host, db, itemId, projectId } = fixture(t)
  const input = manifest(itemId)
  assert.throws(() => createDelivery(db, projectId, input))
  await produce(host, projectId, itemId)
  for (const patch of [{ reviewerId: 'fdeer' }, { items: [] }, { roles: [] }, { clauses: [] },
    { clauses: [...input.clauses, input.clauses[0]] }]) {
    assert.throws(() => createDelivery(db, projectId, { ...input, ...patch }))
  }
  const d = createDelivery(db, projectId, input)
  const { change, read, proofs, pass, handover, advance } = actions(db, d)
  const blocked = () => {
    assert.throws(() => change('advance', confirm('accepted')))
    assert.throws(() => change('sign', sign(read())))
  }
  assert.throws(() => createDelivery(db, projectId, input))
  assert.throws(() => change('outcomes', { baseline: 8, target: 1, observed: 0, evidence: '提前' }))
  assert.throws(() => change('clauses', { clauseId: 'AC1', status: 'pass', actorId: 'fdeer', evidence: '自批' }))
  handover()
  pass()
  blocked()
  proofs()
  for (const status of ['env_blocked','needs_review']) {
    change('clauses', { clauseId: 'AC2', status, actorId: reviewerId, evidence: '环境不可用' })
    blocked()
    assert.equal(host.items(projectId, itemId)[0].status, 'done')
  }
  pass()
  assert.throws(() => change('advance', confirm('effective')))
  assert.throws(() => change('advance', { ...confirm('accepted'), actorId: 'fdeer' }))
  const first = advance()
  assert.throws(() => change('sign', { ...sign(first), signerId: 'fde' }))
  assert.throws(() => change('clauses', { ...returned, sample: '' }))
  change('advance', { ...confirm('effective'), stage: 'rollback' })
  blocked()
  assert.equal(read().items[0].proof, null)
  proofs()
  change('handovers', { role: '业务', recipient: '李总', receipt: '更新' })
  const current = advance()
  host.patchBot(reviewerId, { projectId, member: false })
  assert.equal(portal(db, projectId, d.deliveryId).canSign, false)
  assert.throws(() => change('sign', sign(current)))
  host.patchBot(reviewerId, { projectId, member: true })
  assert.throws(() => change('sign', sign(first)))
  for (const source of ['fde_recorded','internal_acceptance']) {
    change('sign', { ...sign(current), source, signerId: 'fde' })
    assert.equal(read().stage, 'effective')
    assert.equal(portal(db, projectId, d.deliveryId).signature, null)
  }
  change('sign', sign(current))
  assert.equal(portal(db, projectId, d.deliveryId).outcome, 'pending_observation')
  for (const table of ['delivery_packages','delivery_items','delivery_clauses','delivery_handovers','delivery_signatures']) {
    assert.throws(() => db.exec('UPDATE ' + table + ' SET deliveryId=deliveryId'))
    assert.throws(() => db.exec('DELETE FROM ' + table))
    assert.throws(() => db.exec('INSERT OR REPLACE INTO ' + table + ' SELECT * FROM ' + table))
  }
  assert.throws(() => db.exec("INSERT INTO delivery_handovers SELECT deliveryId,'额外',NULL,NULL FROM delivery_packages"))
  assert.throws(() => db.exec(`INSERT OR REPLACE INTO delivery_signatures
    SELECT 'replacement',deliveryId,source,signerId,manifestDigest,receipt,signedAt FROM delivery_signatures
    WHERE source='client_in_person'`))
  human(db, projectId, itemId, 'reopen')
  assert.equal(read().stale, 0)
  assert.equal(read().stage, 'signed')
  assert.equal(deliveries(db, projectId)[0].signatures.length, 3)
})

for (const mode of ['reopen','revision']) test('invalidate #44 and ACs automatically on ' + mode, async t => {
  const { host, db, itemId, projectId } = fixture(t)
  await produce(host, projectId, itemId)
  const d = createDelivery(db, projectId, manifest(itemId))
  const { read, complete, change } = actions(db, d)
  const old = complete()
  assert.equal(host.items(projectId, d.reviewItemId)[0].delivery_review, 'pass')
  if (mode === 'reopen') human(db, projectId, itemId, 'reopen')
  else db.prepare('UPDATE artifacts SET version=version+1 WHERE artifactId=?').run(d.artifactId)
  assert.equal(read().stale, 1)
  assert.ok(read().clauses.every(c => c.status === 'needs_review'))
  assert.equal(host.items(projectId, d.reviewItemId)[0].delivery_review, 'needs_review')
  assert.equal(portal(db, projectId, d.deliveryId).canSign, false)
  assert.throws(() => change('sign', sign(old)))
  assert.throws(() => change('clauses', { actorId: reviewerId, clauseId: 'AC1', status: 'pass', evidence: '旧版本' }))
  await assert.rejects(host.run(projectId, d.reviewItemId))
  assert.throws(() => human(db, projectId, d.reviewItemId, 'replan'))
})

test('domain evidence must match each artifact, software merge and tested revision', async t => {
  const { host, db, itemId, projectId } = fixture(t)
  await produce(host, projectId, itemId)
  const d = createDelivery(db, projectId, manifest(itemId, '软件', true))
  const { change, pass, proofs, advance } = actions(db, d)
  const sha = 'a'.repeat(40)
  for (const i of d.items) {
    const proof = proofFor(i.kind, i.digest, sha)
    for (const key of Object.keys(proof)) {
      assert.throws(() => change('proofs', { itemId: i.itemId, proof: { ...proof, [key]: '' } }))
    }
    if (i.kind === 'online_software') {
      for (const patch of [{ smoke: 'fail' }, { testSha: 'b'.repeat(40) }, { tests: 'fail' }]) {
        assert.throws(() => change('proofs', { itemId: i.itemId, proof: { ...proof, ...patch } }))
      }
    }
  }
  proofs(sha)
  pass()
  assert.throws(advance)
  change('handovers', { role: '业务', recipient: clientId, receipt: '确认' })
  assert.throws(advance)
})

test('lost Git integration reply is durable before execution, never replayed, manually reconciled across restart', async t => {
  const { db, host, itemId, projectId, other, path, reopen } = fixture(t)
  await produce(host, projectId, itemId)
  const d = createDelivery(db, projectId, manifest(itemId, '软件', true))
  const id = d.deliveryId
  const peer = openDatabase(path)
  t.after(() => peer.close())
  let calls = 0
  await withGitDelivery(db, projectId, itemId, 'online_software', git => {
    db.exec(`CREATE TRIGGER fail_intent BEFORE INSERT ON delivery_git_attempts BEGIN SELECT RAISE(ABORT,'disk'); END`)
    assert.throws(() => git.submit(id, d.authorId, '软件'), /disk/)
    db.exec('DROP TRIGGER fail_intent')
    assert.deepEqual(record(peer, projectId, id).attempts, [])
  })
  await withGitDelivery(db, projectId, itemId, 'online_software', git => {
    git.submit(id, d.authorId, '软件')
    let during: unknown
    const verify = () => {
      if (++calls === 2) {
        const row = record(peer, projectId, id).attempts[1]
        during = row.status
        throw new Error('lost reply')
      }
      return { passed: 1, total: 1 }
    }
    assert.throws(() => git.integrate(id, reviewerId, verify), { code: 'GIT_UNKNOWN' })
    assert.equal(during, 'unknown')
    assert.throws(() => git.integrate(id, reviewerId, verify), { code: 'DELIVERY_BLOCKED' })
    assert.equal(calls, 2)
  })
  const next = reopen()
  next.recoverOnStartup()
  const pending = record(next.db, projectId, id).attempts[1]
  assert.equal(pending.status, 'unknown')
  assert.throws(() => actions(next.db, d).complete())
  assert.equal(controlRoom(next.db).groups[0].items[0].id, pending.attemptId)
  const reconcile = (p: string) => reconcileGit(next.db, p, String(pending.attemptId), '人', '已回读', true)
  assert.throws(() => reconcile(other))
  assert.equal(reconcile(projectId), 'succeeded')
  assert.throws(() => reconcile(projectId))
  assert.equal(controlRoom(next.db).count, 0)
  assert.equal(calls, 2)
})
