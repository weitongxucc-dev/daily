import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Ledger, temporaryLedger } from './ledger.mjs'
import { advance, approved, calculate, event, evidence, review, start } from './scenario.mjs'
import { benchmark, run, summarize } from './benchmark.mjs'

function fixture(t) {
  const { ledger, path, close } = temporaryLedger()
  const others = []
  t.after(() => {
    for (const other of others) other.db.close()
    close()
  })
  function reopen() {
    const other = new Ledger(path)
    others.push(other)
    return other
  }
  return { db: ledger, reopen }
}

test('BX-0681 | four modes, full vs shared, cost per accepted result', t => {
  const { db } = fixture(t)
  const rows = benchmark(db)
  assert.deepEqual(rows.map(r => r.mode), ['single', 'independent', 'parallel', 'watcher'])
  assert.deepEqual(rows.map(({ shared: s, full, inputSavings }) =>
    [s.calls, s.input, s.output, s.estimated, s.perAccepted, s.interventions, full.input, inputSavings]), [
    [5, 5500, 980, 8440, 4220, 3, 21000, '15500/21000'],
    [8, 8800, 1280, 12640, 6320, 0, 33600, '24800/33600'],
    [13, 11300, 1780, 16640, 8320, 0, 54600, '43300/54600'],
    [5, 5500, 980, 8440, 4220, 3, 21000, '15500/21000']
  ])
  for (const { shared, full, totalSavings } of rows) {
    for (const s of [shared, full]) {
      assert.equal(s.trials, 3)
      assert.equal(s.accepted, 2)
      assert.equal(s.estimated, s.input + 3 * s.output)
      assert.equal(s.losses.failure.calls, 2)
      assert.equal(s.losses.retry.calls, 1)
      assert.ok(s.losses.rework.amount > 0)
    }
    assert.equal(shared.output, full.output)
    assert.equal(shared.calls, full.calls)
    assert.equal(totalSavings, (full.input - shared.input) + '/' + (full.input + full.output))
  }
  assert.deepEqual(rows[3].shared.latencyMs, rows[0].shared.latencyMs.map(n => n + 60000))
  assert.equal(rows[3].shared.waitingCalls, 0)
  assert.equal(rows[3].full.waitingCalls, 0)
  assert.deepEqual(db.rows("SELECT DISTINCT bucket FROM costs WHERE bucket != 'local'").map(r => r.bucket),
    ['estimated'])
})

test('aborted parallel work still costs tokens and cannot count as accepted', t => {
  const { db } = fixture(t)
  const summary = summarize([run(db, 'parallel', 'aborted', true)])
  assert.equal(summary.accepted, 0)
  assert.equal(summary.perAccepted, 'unknown')
  assert.equal(summary.estimated, 1220 + 980)
  assert.equal(summary.calls, 2)
})

test('E4 | parallel branches join after review of corrected version, with exact message anchor', t => {
  const { db, reopen } = fixture(t)
  run(db, 'parallel', 'recovery', true)
  const other = reopen()
  const trace = other.trace('parallel/recovery/shared')
  const [challenge, failed, retry, rejected, corrected, verified, merge, accepted] = trace
  assert.equal(failed.startMs, challenge.startMs)
  assert.equal(failed.status, 'error')
  assert.equal(retry.payload.output.write, 480)
  assert.equal(rejected.startMs, Math.max(challenge.endMs, retry.endMs))
  assert.equal(rejected.payload.output.checks[0].status, 'conflict')
  assert.equal(corrected.bot, retry.bot)
  assert.notEqual(verified.bot, retry.bot)
  assert.ok(verified.payload.raw)
  assert.equal(verified.payload.output.targetVersion, 2)
  assert.equal(merge.startMs, verified.endMs)
  assert.equal(merge.payload.output.reviewedVersion, 2)
  assert.equal(merge.payload.raw, false)
  assert.equal(accepted.payload.accepted, true)
  assert.equal(accepted.payload.result.write, 2)
  assert.equal(accepted.payload.result.notify, 478)
  assert.equal(accepted.messageId, 'parallel/recovery/shared')
  assert.equal(accepted.detail.id, accepted.id)
  assert.ok(accepted.detail.metadata.some(m => m.value.includes(evidence.ref)))
  assert.throws(() => other.trace('missing'), { message: '找不到原消息' })
})

test('review | no self approval, missing evidence and uncovered items fail closed', () => {
  const draft = { ...calculate(evidence), author: 'writer', version: 1 }
  assert.throws(() => review(draft, 'writer', evidence), { message: 'self review' })
  assert.equal(approved(review(draft, 'reviewer', null)), false)
  const verdict = review(draft, 'reviewer', evidence)
  assert.equal(approved(verdict), true)
  verdict.checks[1].status = 'uncovered'
  verdict.comment = 'PASS'
  assert.equal(approved(verdict), false)
  assert.equal(approved({ checks: [] }), false)
})

test('preflight | combined 25+25+15 exceeds 60, no dispatch or partial reservation', t => {
  const { db } = fixture(t)
  assert.deepEqual(start(db, 'blocked', 60, [25, 25, 15]), { blocked: true, required: 65, budget: 60 })
  for (const table of ['tasks', 'messages', 'spans', 'costs']) {
    assert.equal(db.one('SELECT count(*) n FROM ' + table).n, 0)
  }
  assert.equal(start(db, 'ok', 65, [25, 25, 15]).blocked, false)
})

function pause(db) {
  start(db, 'A', 3, [1, 1, 1])
  assert.equal(advance(db, 'A'), 'active')
  assert.equal(advance(db, 'A', { fail: true }), 'active')
  assert.equal(advance(db, 'A'), 'budget_paused')
  assert.equal(db.one("SELECT used FROM tasks WHERE messageId='A'").used, 3)
}

const grant = { actorId: 'fde', budgetDelta: 1 }

test('budget | WAL reopen, B completes while A paused, delta resumes only merge', t => {
  const { db, reopen } = fixture(t)
  pause(db)
  db.db.close()
  const other = reopen()
  db.db.open()
  assert.equal(other.one('PRAGMA journal_mode').journal_mode, 'wal')
  const before = other.trace('A')
  assert.deepEqual(before.map(s => s.payload.output), [{ write: 2 }, null, { notify: 478 }])
  assert.equal(advance(other, 'A'), 'budget_paused')
  start(other, 'B', 3, [1, 1, 1])
  for (const expected of ['active', 'active', 'completed']) assert.equal(advance(other, 'B'), expected)
  assert.deepEqual(other.trace('A'), before)
  assert.throws(() => advance(other, 'A', { grant: { ...grant, budgetDelta: 0 } }))
  assert.throws(() => advance(other, 'A', { grant: { ...grant, actorId: ' ' } }))
  assert.equal(advance(other, 'A', { grant }), 'completed')
  assert.equal(advance(db, 'A'), 'completed')
  assert.throws(() => advance(db, 'A', { grant }), { message: 'task not paused' })
  const after = db.trace('A')
  assert.deepEqual(after.slice(0, -1), before)
  assert.equal(after.at(-1).title, 'merge')
  assert.deepEqual(after.at(-1).payload.inputs, [before[0].id, before[2].id])
  assert.deepEqual(after.at(-1).payload.output, { write: 2, notify: 478 })
  const grants = db.rows("SELECT * FROM grants WHERE messageId='A'")
  assert.equal(grants.length, 1)
  assert.equal(grants[0].actorId, 'fde')
  assert.equal(grants[0].budgetDelta, 1)
  assert.ok(Number.isFinite(Date.parse(grants[0].at)))
  assert.deepEqual({ ...db.one("SELECT used,budget FROM tasks WHERE messageId='A'") }, { used: 4, budget: 4 })
})

test('SQLite | failing cost insert rolls back grant, usage, trace and completion', t => {
  const { db, reopen } = fixture(t)
  pause(db)
  const before = db.trace('A')
  db.db.exec(`CREATE TRIGGER reject_cost BEFORE INSERT ON costs
    BEGIN SELECT RAISE(ABORT,'cost write failed'); END`)
  assert.throws(() => advance(db, 'A', { grant }), { message: 'cost write failed' })
  const reader = reopen()
  assert.deepEqual(reader.trace('A'), before)
  assert.equal(reader.one('SELECT count(*) n FROM spans').n, 3)
  assert.equal(reader.one('SELECT count(*) n FROM costs').n, 3)
  assert.equal(reader.one('SELECT count(*) n FROM grants').n, 0)
  assert.deepEqual({ ...reader.one('SELECT used,budget,status FROM tasks') },
    { used: 3, budget: 3, status: 'budget_paused' })
})

test('billing | four distinct buckets, missing and mixed amounts stay unknown', t => {
  const { db } = fixture(t)
  db.message('billing')
  function add(bucket, amount) {
    db.transaction(() => db.record('billing', { title: 'sample', bot: 'fixture', payload: {}, bucket, amount }))
  }
  for (const bucket of ['subscription', 'api_actual', 'estimated', 'local']) add(bucket)
  add('api_actual', 17)
  assert.equal(db.bills('billing').length, 4)
  for (const bill of db.bills('billing')) {
    assert.equal(bill.unknownCount, 1)
    assert.equal(bill.total, 'unknown')
  }
  assert.equal(db.trace('billing').at(-1).amount, 17)
  assert.throws(() => add('other', 1))
  assert.throws(() => add('estimated', -1))
  assert.equal(db.trace('billing').length, 5)
  assert.equal(summarize([db.trace('billing')]).estimated, 'unknown')
  assert.equal(summarize([db.trace('billing')]).input, 'unknown')
})

test('watcher | zero calls while waiting, one wake across connections, disconnect unknown', t => {
  const { db, reopen } = fixture(t)
  for (const id of ['W', 'offline']) {
    db.message(id)
    db.write("INSERT INTO watchers VALUES(?,0,'watching')", id)
  }
  const wake = t.mock.fn()
  for (let tick = 1; tick <= 60; tick++) event(db, 'W', 'tick', tick, wake)
  const reader = reopen()
  assert.equal(wake.mock.callCount(), 0)
  const waiting = reader.trace('W')
  assert.equal(waiting.length, 60)
  assert.ok(waiting.every(s => s.lane === 'tool' && s.inputTokens + s.outputTokens === 0))
  assert.equal(reader.bills('W')[0].total, 'unknown')
  event(reader, 'W', 'client_reply', 61, wake)
  event(db, 'W', 'client_reply', 62, wake)
  event(db, 'offline', 'disconnect', 1, wake)
  assert.equal(wake.mock.callCount(), 1)
  assert.equal(reader.one("SELECT status FROM watchers WHERE messageId='offline'").status, 'unknown')
})
