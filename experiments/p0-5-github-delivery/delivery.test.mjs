import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { LocalGit, digest } from './git.mjs'
import { Delivery } from './delivery.mjs'

const rc1 = readFileSync(new URL('./reminder.mjs', import.meta.url), 'utf8')
const rc2 = rc1.replace('const key = order', 'const key = JSON.stringify([order, event])')
const online = { id: 'app', kind: 'online_software', content: rc1 }
const policy = { id: 'policy', kind: 'policy_process', content: '流程 v1' }
const offline = { id: 'offline', kind: 'offline_artifact', content: '离线包 v1' }
const config = { id: 'config', kind: 'controlled_config', content: '配置 v1' }
const ac = { AC1: 'pass', AC2: 'pass', AC3: 'pass', AC4: 'pass' }
const observation = { before: 480, after: 45, target: 60, ref: 'observed-latency' }
const defect = { ac: 'AC2', sample: 'RET-02' }

function fixture(t, software = true) {
  const root = mkdtempSync(join(import.meta.dirname, '.delivery-'))
  let db
  t.after(() => {
    db?.close()
    rmSync(root, { recursive: true })
  })
  const git = software ? new LocalGit(root) : undefined
  const path = join(root, 'delivery.sqlite')
  const open = () => new Delivery(path, git)
  db = open()
  return { db, git, open }
}

function reports(s) {
  return Object.fromEntries(s.items.map(i =>
    [i.id, { digest: i.digest, verdict: 'pass', ref: 'review-' + i.id }]))
}

function proofs(s) {
  const types = {
    online_software: { sha: s.mergeSha, deployment: 'D2', runtime: 'running', smoke: 'pass', state: 'deployed' },
    existing_repo: { sha: s.mergeSha, environment: 'staging', integration: 'pass' },
    policy_process: { approvedVersion: '1', basis: '公告', businessConfirmation: '业务签认' },
    offline_artifact: { handover: '交接单', install: 'pass' },
    controlled_config: { activeConfig: '生效快照', approval: '审批单', rollbackPlan: '回退方案' }
  }
  return Object.fromEntries(s.items.map(i =>
    [i.id, { ref: 'proof-' + i.id, digest: i.digest, ...types[i.kind] }]))
}

function sign(db, source = 'client_in_person', actor = 'client', hash = db.state.manifestDigest) {
  return db.sign(actor, source, hash, 'receipt')
}

function blocked(db) {
  assert.throws(() => db.publish('fde', {}), /wrong stage|needs_review|unresolved AC/)
  assert.throws(() => sign(db), /wrong stage|needs_review|unresolved AC/)
}

function submit(db, items) {
  db.produce('dev', items, db.claim('dev'))
  db.transfer('submit')
  return db.check('reviewer').branch
}

function merge(db, items) {
  const branch = submit(db, items)
  db.approve('reviewer', branch.sha)
  db.transfer('merge')
  return db.check('reviewer')
}

test('RC1 → RET-02 → #42 repairs, #44 independently verifies RC2 → six gates', t => {
  const { db, git, open } = fixture(t)
  assert.equal(git.git(git.origin, 'rev-parse', '--is-bare-repository'), 'true')
  assert.equal(git.git(git.dev, 'branch', '--show-current'), 'dev-42')
  assert.equal(git.git(git.review, 'branch', '--show-current'), 'review-44')
  assert.throws(() => git.git(git.repo, 'worktree', 'add', join(git.repo, 'collision'), 'dev-42'),
    /already (checked out|used by worktree)/)
  const first = merge(db, [online])
  assert.equal(first.integrated.passed.length, 6)
  assert.equal(first.integrated.sha, first.mergeSha)
  assert.notEqual(first.mergeSha, first.change.head)
  assert.equal(git.head(git.origin, 'main^2'), first.change.head)
  db.accept('reviewer', 1, ac)
  const frozen = db.verify('reviewer', reports(first))
  assert.throws(() => db.reopen('client', '漏发', { ac: 'AC2' }), /sample/)
  const next = db.reopen('client', '漏发', defect, frozen.packageId)
  assert.equal(next.version, 2)
  assert.equal(next.rework.issue, 42)
  assert.equal(next.rework.owner, 'dev')
  assert.equal(next.ac.AC2, 'rejected')
  assert.deepEqual(next.review, { issue: 44, owner: 'reviewer', bound: 1, stale: true, status: 'needs_review' })
  blocked(db)
  assert.throws(() => db.reopen('client', '漏发', defect, frozen.packageId), /prior acceptance/)
  assert.throws(() => db.claim('reviewer'), /branch unavailable/)
  assert.throws(() => db.produce('reviewer', [online]), /original developer/)
  assert.throws(() => db.produce('dev', [policy]), /missing rework item/)
  const red = db.reproduce('reviewer').reproduction
  assert.equal(red.sha, first.mergeSha)
  assert.equal(red.passed.length, 6)
  assert.deepEqual(red.failed, ['AC2 RET-02'])
  const second = merge(db, [{ ...online, content: rc2 }])
  assert.equal(second.change.base, first.mergeSha)
  assert.equal(second.review.status, 'needs_review')
  assert.equal(second.integrated.passed.length, 7)
  assert.equal(second.integrated.digest, digest(rc2))
  assert.equal(git.head(git.review), second.mergeSha)
  assert.equal(git.head(git.origin, 'main^2'), second.change.head)
  assert.throws(() => db.accept('reviewer', 1, ac), /unresolved AC/)
  blocked(db)
  db.accept('reviewer', 2, ac)
  assert.throws(() => db.verify('reviewer', reports(first)), /missing verification/)
  db.verify('reviewer', reports(second))
  assert.throws(() => db.reopen('client', '漏发', defect, frozen.packageId), /superseded package/)
  assert.throws(() => db.publish('fde', proofs(first)), /ineffective/)
  for (const change of [{ smoke: 'failed' }, { state: 'rolling_back' }, { sha: first.mergeSha },
    { digest: first.integrated.digest }]) {
    const proof = proofs(second)
    Object.assign(proof.app, change)
    assert.throws(() => db.publish('fde', proof), /ineffective/)
    assert.throws(() => sign(db), /wrong stage/)
  }
  db.publish('fde', proofs(second))
  db.rollback('smoke failed')
  assert.throws(() => sign(db), /wrong stage/)
  db.publish('fde', proofs(second))
  assert.throws(() => sign(db, 'client_in_person', 'client', frozen.manifestDigest), /confirmation/)
  assert.equal(db.proxy('fde', 'note').stage, 4)
  for (const source of ['fde_recorded_proxy', 'internal_delivery_check', 'other']) {
    assert.throws(() => sign(db, source), /confirmation/)
  }
  assert.throws(() => sign(db, 'client_in_person', 'fde'), /confirmation/)
  assert.throws(() => db.observe(observation), /wrong stage/)
  const signed = sign(db)
  assert.equal(signed.stage, 5)
  assert.equal(signed.outcome, '待观察')
  assert.throws(() => sign(db), /wrong stage/)
  assert.throws(() => db.observe({}), /measurement/)
  assert.equal(db.observe({ ...observation, after: 480 }).stage, 5)
  assert.equal(db.observe({ ...observation, after: 90 }).outcome, '已改善未达标')
  assert.equal(db.observe(observation).stage, 6)
  const reader = open()
  try {
    assert.deepEqual(reader.state.signature, signed.signature)
    const events = reader.history()
    assert.deepEqual(events.find(e => e.action === 'reopen #42').snapshot.rework.defect, defect)
    assert.deepEqual(events.find(e => e.action === '制品核验').snapshot, frozen)
    assert.deepEqual([...new Set(events.filter(e => e.version === 2).map(e => e.stage))], [0,1,2,3,4,5,6])
  } finally { reader.close() }
  for (const s of [first, second]) console.log('RC' + s.version, s.change.head, s.mergeSha, s.integrated.digest)
})

test('exclusive lease, no self-review, no skipped gates or unmerged/unchecked acceptance', t => {
  const { db, open } = fixture(t)
  assert.throws(() => db.accept('reviewer', 1, ac), /wrong stage/)
  assert.throws(() => db.verify('reviewer', {}), /wrong stage/)
  blocked(db)
  const lease = db.claim('dev')
  const other = open()
  try {
    assert.throws(() => other.claim('dev'), /branch unavailable/)
    assert.throws(() => other.produce('dev', [online], 'wrong'), /branch unavailable/)
  } finally { other.close() }
  const s = db.produce('dev', [online], lease)
  db.transfer('submit')
  assert.throws(() => db.transfer('submit'), /already sent/)
  assert.throws(() => db.transfer('merge'), /approval missing/)
  assert.throws(() => db.approve('reviewer', s.change.head), /not green/)
  assert.throws(() => db.check('dev'), /independent/)
  db.check('reviewer')
  assert.throws(() => db.transfer('merge'), /approval missing/)
  assert.throws(() => db.approve('dev', s.change.head), /independent/)
  assert.throws(() => db.approve('reviewer', s.change.base), /not green/)
  db.approve('reviewer', s.change.head)
  assert.throws(() => db.accept('reviewer', 1, ac), /merged regression/)
  blocked(db)
  db.transfer('merge')
  assert.throws(() => db.accept('reviewer', 1, ac), /merged regression/)
  blocked(db)
  db.check('reviewer')
  assert.throws(() => db.accept('dev', 1, ac), /independent/)
  for (const AC2 of ['rejected', 'pending', 'needs_recheck', 'env_blocked', undefined]) {
    assert.throws(() => db.accept('reviewer', 1, { ...ac, AC2 }), /unresolved AC/)
    blocked(db)
  }
  db.accept('reviewer', 1, ac)
  blocked(db)
})

test('a failing branch cannot merge, publish or sign', t => {
  const { db } = fixture(t)
  const branch = submit(db, [{ ...online, content: rc1.replace('attempt < 3', 'attempt < 2') }])
  assert.ok(branch.failed.includes('AC3 recovery'))
  assert.throws(() => db.approve('reviewer', branch.sha), /not green/)
  assert.throws(() => db.transfer('merge'), /approval missing/)
  assert.throws(() => db.accept('reviewer', 1, ac), /merged regression/)
  blocked(db)
})

test('a green branch cannot mask a failing expanded regression on the merge SHA', t => {
  const { db, git } = fixture(t)
  const branch = submit(db, [online])
  assert.equal(branch.passed.length, 6)
  db.approve('reviewer', branch.sha)
  const { mergeSha } = db.transfer('merge')
  // Activate RET-02 early, at integration time. Run the actual suite on the merged tree.
  const run = git.check.bind(git)
  git.check = sha => run(sha, 2)
  const result = db.check('reviewer').integrated
  assert.equal(result.sha, mergeSha)
  assert.deepEqual(result.failed, ['AC2 RET-02'])
  assert.throws(() => db.accept('reviewer', 1, ac), /merged regression/)
  blocked(db)
})

test('runner interruption invalidates the previous green result before retry', t => {
  const { db, git } = fixture(t)
  const s = merge(db, [online])
  assert.equal(s.integrated.passed.length, 6)
  git.check = () => { throw Error('runner disconnected') }
  assert.throws(() => db.check('reviewer'), /runner disconnected/)
  assert.equal(db.state.integrated, undefined)
  assert.throws(() => db.accept('reviewer', 1, ac), /merged regression/)
  blocked(db)
})

test('a new upstream SHA invalidates prior checks at publish and sign-off', t => {
  const { db, git } = fixture(t)
  const s = merge(db, [online])
  db.accept('reviewer', 1, ac)
  db.verify('reviewer', reports(s))
  db.publish('fde', proofs(s))
  const change = git.update(rc2, 2)
  git.transfer('submit', change.head)
  assert.throws(() => sign(db), /remote SHA changed/)
  db.rollback('revision changed')
  assert.throws(() => db.publish('fde', proofs(s)), /remote SHA changed/)
})

test('upstream reopen after activation invalidates #44 and prior sign-off eligibility', t => {
  const { db, open } = fixture(t)
  const s = merge(db, [online])
  db.accept('reviewer', 1, ac)
  db.verify('reviewer', reports(s))
  db.publish('fde', proofs(s))
  db.reopen('fde', '上游变更')
  const reader = open()
  try {
    assert.equal(reader.state.version, 2)
    assert.equal(reader.state.review.stale, true)
    assert.equal(reader.state.review.status, 'needs_review')
    assert.throws(() => sign(reader), /needs_review/)
    blocked(reader)
  } finally { reader.close() }
})

test('non-software delivery requires no repository and preserves written sign-off across reopen', t => {
  const { db } = fixture(t, false)
  const s = db.produce('dev', [policy, offline, config])
  assert.equal(s.change, undefined)
  db.accept('reviewer', 1, ac)
  db.verify('reviewer', reports(s))
  db.publish('fde', proofs(s))
  const signed = sign(db, 'external_written_receipt')
  db.reopen('fde', '新版本')
  assert.deepEqual(db.history().find(e => e.action === '客户签收').snapshot, signed)
  assert.equal(db.state.signature, undefined)
})

test('mixed package checks every item, including repeated kinds and existing repository', t => {
  const { db } = fixture(t)
  const repo = { ...online, id: 'repo', kind: 'existing_repo' }
  const secondPolicy = { ...policy, id: 'rules', content: '流程 v2' }
  const s = merge(db, [online, repo, policy, secondPolicy, offline, config])
  db.accept('reviewer', 1, ac)
  for (const { id } of s.items) {
    const partial = reports(s)
    delete partial[id]
    assert.throws(() => db.verify('reviewer', partial), /missing verification/)
  }
  db.verify('reviewer', reports(s))
  for (const [id, proof] of Object.entries(proofs(s))) {
    for (const key of Object.keys(proof)) {
      const partial = proofs(s)
      delete partial[id][key]
      assert.throws(() => db.publish('fde', partial), /ineffective/)
      assert.throws(() => sign(db), /wrong stage/)
    }
  }
  db.publish('fde', proofs(s))
  assert.equal(sign(db).stage, 5)
})

for (const [action, code] of [['submit', 'ETIMEDOUT'], ['merge', 'ECONNRESET']]) {
  test(action + ' lost receipt → durable unknown, zero replay', t => {
    const { db, git, open } = fixture(t)
    if (action === 'merge') db.approve('reviewer', submit(db, [online]).sha)
    else db.produce('dev', [online], db.claim('dev'))
    let calls = 0
    const send = git.transfer.bind(git)
    git.transfer = (op, sha) => {
      calls++
      send(op, sha)
      throw Object.assign(Error('lost reply'), { code })
    }
    assert.throws(() => db.transfer(action), { code })
    const attempt = db.attempts().at(-1)
    assert.equal(attempt.status, 'unknown')
    git.assertRemote(action, attempt.sha)
    db.close()
    const reader = open()
    try {
      assert.throws(() => reader.transfer(action), /manual reconciliation/)
      assert.throws(() => reader.check('reviewer'), /manual reconciliation/)
      assert.throws(() => sign(reader), /manual reconciliation/)
      assert.equal(calls, 1)
    } finally { reader.close() }
  })
}
