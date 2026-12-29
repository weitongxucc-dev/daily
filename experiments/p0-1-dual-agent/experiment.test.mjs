import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { seed, draft, question, ref } from './fixture.mjs'
import { Mail } from './mail.mjs'
import { client } from './client.mjs'
import { probe } from './probe.mjs'

function setup(t) {
  const dir = mkdtempSync(join(import.meta.dirname, '.run-'))
  const path = join(dir, 'test.sqlite')
  const db = seed(path)
  t.after(() => {
    db.db.close()
    rmSync(dir, { recursive: true })
  })
  return { dir, db, path, call: (actor, name, args = {}) => db.call(actor, 'daily.' + name, args) }
}

function verdict(messageId, status, evidenceRefs = [ref]) {
  return { messageId, kind: 'verdict', text: 'PASS', checks: [{ item: 'BX-0681', status, evidenceRefs }] }
}

const fact = { rule: 'BX-0681', value: '2', validFrom: 10, recordedAt: 12, evidenceRef: ref }

test('01 WAL · business time 20 shows old at knowledge 24 and new at 25', t => {
  const { db } = setup(t)
  const old = db.confirm('a', fact)
  const next = db.confirm('a', { ...fact, value: '478', validFrom: 20, recordedAt: 25 })
  const at = (effective, known) => db.factAt('A', fact.rule, effective, known)
  assert.equal(db.one('PRAGMA journal_mode').journal_mode, 'wal')
  assert.equal(at(10, 11), undefined)
  assert.equal(at(9, 30), undefined)
  assert.equal(at(20, 24).revision, old)
  assert.equal(at(20, 24).validTo, null)
  assert.equal(at(19, 30).value, '2')
  assert.equal(at(19, 30).supersededBy, next)
  assert.equal(at(19, 30).validTo, 20)
  assert.equal(at(20, 25).value, '478')
  assert.equal(db.factAt('B', fact.rule, 20, 25), undefined)
  assert.throws(() => db.confirm('a', fact), { message: 'non_monotonic' })
})

test('02 two MCP stdio processes · six tools · original → 2 / 478 → independent review', async t => {
  const { path, db } = setup(t)
  const a = await client(t, path, 'a')
  const b = await client(t, path, 'b')
  assert.equal((await a.rpc('tools/call', { name: 'other' })).error.code, -32602)
  for (const name of ['ask_peer', 'read_inbox', 'reply', 'submit_artifact', 'get_evidence', 'request_review'])
    await assert.rejects(a.call(name, { projectId: 'B' }), { message: 'invalid_arguments' })
  const asked = await a.call('ask_peer', question)
  const [incoming] = (await b.call('read_inbox')).messages
  assert.equal(incoming.messageId, asked.messageId)
  const { times: [start, written, notified] } = await b.call('get_evidence', { ref })
  await b.call('reply', { kind: 'answer', messageId: incoming.messageId, evidenceRefs: [ref],
    text: [written - start, notified - written].join(' / ') })
  const [reply] = (await a.call('read_inbox')).messages
  assert.equal(reply.answer, '2 / 478')
  assert.equal(reply.evidenceGrade, 'anchored')
  const v = await a.call('submit_artifact', { ...draft, body: reply.answer, evidenceRefs: reply.evidenceRefs })
  await a.call('request_review', { to: 'b', versionId: v.id })
  const review = (await b.call('read_inbox')).messages.find(m => m.kind === 'Review')
  assert.equal(review.versionId, v.id)
  assert.equal(review.body, '2 / 478')
  await assert.rejects(b.call('reply', verdict(review.messageId, 'verified')), { message: 'original_not_read' })
  const source = await b.call('get_evidence', { ref: review.artifactRefs[0] })
  assert.deepEqual(source.times, [0, 2, 480])
  const decision = await b.call('reply', verdict(review.messageId, 'verified'))
  assert.equal(decision.handoff, 'accepted')
  const receipt = (await a.call('read_inbox')).messages.find(m => m.messageId === review.messageId)
  assert.deepEqual(receipt.checks, verdict(review.messageId, 'verified').checks)
  assert.equal(db.one('SELECT versionId FROM handoffs').versionId, v.id)
  const trace = db.history('A')
  const originalRead = trace.find(s => s.messageId === review.messageId && s.title === 'daily.get_evidence')
  assert.equal(originalRead.detail, ref)
  assert.equal(originalRead.botId, 'bot-b')
  assert.equal(originalRead.origin, 'fde/a')
  assert.deepEqual(JSON.parse(originalRead.capabilitySnapshot), review.capabilitySnapshot)
  assert.ok(trace.some(s => s.title === 'daily.submit_artifact' && s.detail === review.versionId))
  assert.equal(trace.filter(s => s.title === 'resume').length, 2)
  assert.ok(trace.some(s => s.messageId === review.messageId && s.title === 'daily.reply'))
})

test('03 checkpoint · a → b → a · status does not wake or grant write', t => {
  const { db, call } = setup(t)
  const saved = call('a', 'submit_artifact', draft)
  const { messageId } = call('a', 'ask_peer', question)
  assert.equal(db.session('a').status, 'waiting_for_peer')
  assert.equal(db.session('b').status, 'running')
  assert.throws(() => call('a', 'submit_artifact', draft), { message: 'no_slot' })
  assert.throws(() => call('b', 'submit_artifact', draft), { message: 'read_only_assignment' })
  call('b', 'reply', { kind: 'status', messageId, text: '收到' })
  assert.equal(db.session('a').status, 'waiting_for_peer')
  call('b', 'reply', { kind: 'answer', messageId, text: '2', evidenceRefs: [ref] })
  assert.equal(db.session('a').status, 'running')
  assert.equal(db.session('a').checkpoint, saved.id)
  assert.equal(db.session('b').status, 'ready')
  assert.throws(() => call('b', 'reply', { kind: 'answer', messageId, text: '2' }), { message: 'no_slot' })
  assert.equal(db.history('A').filter(s => s.title === 'resume').length, 1)
})

test('04 project fence · foreign evidence, peer, inbox and forged anchor denied and audited', t => {
  const foreign = 'BX-0683@1'
  for (const [name, args, reason] of [
    ['get_evidence', { ref: foreign }, 'evidence_out_of_scope'],
    ['ask_peer', { ...question, to: 'x' }, 'peer_out_of_scope'],
    ['read_inbox', { sessionId: 'x' }, 'inbox_out_of_scope'],
    ['submit_artifact', { ...draft, evidenceRefs: [foreign] }, 'evidence_out_of_scope']
  ]) {
    const { db, call } = setup(t)
    assert.throws(() => call('a', name, args), { message: reason })
    assert.equal(db.session('a').status, 'needs_fde')
    assert.equal(db.session('x').status, 'running')
    assert.equal(db.history('A').at(-1).detail, reason)
    assert.equal(db.history('B').length, 0)
    assert.equal(db.rows('SELECT * FROM mail').length, 0)
  }
  const { call, db } = setup(t)
  const { messageId } = call('a', 'ask_peer', question)
  assert.throws(() => call('b', 'reply', { messageId, kind: 'answer', text: '2', evidenceRefs: [foreign] }),
    { message: 'evidence_out_of_scope' })
  assert.equal(db.one('SELECT status FROM mail').status, 'escalated')
})

test('05 inherited grants and origin · third hop blocked → FDE', t => {
  const { db, call } = setup(t)
  const work = { ...question, kind: 'Work' }
  for (const spoof of [{ origin: 'fde/b' }, { hopCount: 0 }, { capabilitySnapshot: {} }])
    assert.throws(() => call('a', 'ask_peer', { ...work, ...spoof }), { message: 'invalid_arguments' })
  const first = call('a', 'ask_peer', work)
  const second = call('b', 'ask_peer', { ...work, to: 'c' })
  const [received] = call('c', 'read_inbox').messages
  assert.equal(received.threadId, first.messageId)
  assert.equal(received.origin, 'fde/a')
  assert.equal(second.hopCount, 2)
  for (const [who, message] of [['b', first], ['c', received]]) {
    assert.deepEqual(message.capabilitySnapshot, db.session(who).capabilitySnapshot)
    const caps = message.capabilitySnapshot
    assert.ok(caps.memoryRefs.length && caps.skillRefs.length && caps.mcpGrants.length && caps.repoGrant)
  }
  call('c', 'submit_artifact', draft)
  assert.equal(db.one('SELECT origin FROM artifacts').origin, 'fde/a')
  assert.throws(() => call('c', 'ask_peer', { ...work, to: 'd' }), { message: 'hop_limit' })
  assert.equal(db.session('c').status, 'needs_fde')
  assert.equal(db.session('d').status, 'ready')
  assert.equal(db.rows("SELECT * FROM mail WHERE status='escalated'").length, 2)
})

test('05 reduced authority survives two hops · privileged peer cannot restore removed tool', t => {
  const { db, call } = setup(t)
  const grants = db.session('a').capabilitySnapshot
  grants.mcpGrants = grants.mcpGrants.filter(g => g !== 'daily.get_evidence')
  db.write('UPDATE sessions SET capabilitySnapshot=? WHERE sessionId=?', JSON.stringify(grants), 'a')
  call('a', 'ask_peer', question)
  call('b', 'ask_peer', { ...question, to: 'c' })
  const [delegation] = call('c', 'read_inbox').messages
  assert.equal(delegation.origin, 'fde/a')
  assert.deepEqual(delegation.capabilitySnapshot.mcpGrants, grants.mcpGrants)
  assert.throws(() => call('c', 'get_evidence', { ref }), { message: 'access_denied' })
  assert.throws(() => call('c', 'reply', { messageId: delegation.messageId, text: '2',
    kind: 'answer', evidenceRefs: [ref] }), { message: 'access_denied' })
})

test('06 a → b → a deadlock · no dangling waiter', t => {
  const { call, db } = setup(t)
  call('a', 'ask_peer', question)
  assert.throws(() => call('b', 'ask_peer', { ...question, to: 'a' }), { message: 'deadlock' })
  assert.deepEqual(['a', 'b'].map(id => db.session(id).status), ['needs_fde', 'needs_fde'])
  assert.equal(db.one('SELECT status FROM mail').status, 'escalated')
  assert.ok(db.history('A').some(s => s.title === 'fde_inbox' && s.detail === 'deadlock'))
})

test('07 unverified_peer_note cannot become a fact even with a substituted reference', t => {
  const { call, db } = setup(t)
  const { messageId } = call('a', 'ask_peer', question)
  const reply = call('b', 'reply', { kind: 'answer', messageId, text: '2' })
  assert.equal(reply.evidenceGrade, 'unverified_peer_note')
  assert.throws(() => db.confirm('a', { ...fact, messageId }), { message: 'unverified_peer_note' })
  assert.equal(db.rows('SELECT * FROM facts').length, 0)
})

test('08 orphan git worktree · independent review accepted v1 → stale on v2', t => {
  const { call, dir, db } = setup(t)
  const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' })
  git('init', '-q', 'sandbox')
  git('-C', 'sandbox', 'worktree', 'add', '-q', '--orphan', '-b', 'bx', '../edit')
  const file = join(dir, 'edit', 'delay.mjs')
  writeFileSync(file, 'export default ([start, written, notified]) => notified - start\n')
  git('-C', 'edit', 'add', 'delay.mjs')
  writeFileSync(file, 'export default ([start, written]) => written - start\n')
  const patch = git('-C', 'edit', 'diff', '--', 'delay.mjs')
  assert.ok(patch.includes('+export default ([start, written]) => written - start'))
  assert.equal(git('-C', 'sandbox', 'status', '--short'), '')
  const v1 = call('a', 'submit_artifact', { ...draft, body: patch })
  assert.throws(() => call('a', 'request_review', { to: 'a', versionId: v1.id }), { message: 'self_review' })
  const { messageId } = call('a', 'request_review', { to: 'b', versionId: v1.id })
  assert.throws(() => call('a', 'reply', verdict(messageId, 'verified')), { message: 'no_slot' })
  const [review] = call('b', 'read_inbox').messages
  assert.equal(review.body, patch)
  const { times } = call('b', 'get_evidence', { ref: review.artifactRefs[0] })
  const actual = execFileSync(process.execPath,
    ['--input-type=module', '-e', 'import delay from "./delay.mjs"; console.log(delay(' + JSON.stringify(times) + '))'],
    { cwd: join(dir, 'edit'), env, encoding: 'utf8' })
  assert.equal(Number(actual), 2)
  assert.equal(call('b', 'reply', verdict(messageId, 'verified')).handoff, 'accepted')
  const v2 = call('a', 'submit_artifact', draft)
  assert.equal(v2.version, 2)
  assert.equal(db.one('SELECT body FROM artifacts WHERE id=?', v1.id).body, patch)
  assert.equal(db.one('SELECT status FROM handoffs WHERE versionId=?', v1.id).status, 'stale')
  assert.throws(() => call('a', 'request_review', { to: 'b', versionId: v1.id }), { message: 'stale_version' })
})

test('08 structured review · PASS text cannot override conflict, insufficient or uncovered', t => {
  for (const status of ['conflict', 'insufficient', 'uncovered']) {
    const { call, db } = setup(t)
    const { id } = call('a', 'submit_artifact', { ...draft, body: '480 / 0' })
    const { messageId } = call('a', 'request_review', { versionId: id, to: 'b' })
    assert.throws(() => call('b', 'reply', verdict(messageId, 'PASS')), { message: 'invalid_arguments' })
    assert.throws(() => call('b', 'reply', verdict(messageId, 'verified', [])), { message: 'missing_original' })
    assert.throws(() => call('b', 'reply', verdict(messageId, 'verified', ['BX-0682@1'])),
      { message: 'missing_original' })
    const reply = call('b', 'reply', verdict(messageId, status, status === 'uncovered' ? [] : [ref]))
    assert.equal(reply.handoff, 'needs_review')
    assert.equal(JSON.parse(db.one('SELECT checks FROM handoffs').checks)[0].status, status)
  }
})

test('09 real SIGKILL · restart preserves one draft, one reply, one resume and unknown intent',
  { timeout: 5000 }, async t => {
    const { path, db } = setup(t)
    function launch() {
      const child = fork(new URL('worker.mjs', import.meta.url), [path],
        { stdio: ['pipe', 'inherit', 'inherit', 'ipc'] })
      t.after(() => {
        if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
      })
      return { child, exit: once(child, 'exit'), message: once(child, 'message') }
    }
    const first = launch()
    const [saved] = await first.message
    assert.equal(db.session('a').status, 'waiting_for_peer')
    assert.equal(db.one('SELECT status FROM tool_attempts').status, 'pending')
    assert.ok(first.child.kill('SIGKILL'))
    assert.deepEqual(await first.exit, [null, 'SIGKILL'])
    const second = launch()
    const [resumed] = await second.message
    assert.deepEqual(await second.exit, [0, null])
    assert.equal(resumed.checkpoint, saved.id)
    assert.equal(resumed.status, 'running')
    assert.equal(resumed.messages.length, 1)
    assert.equal(resumed.messages[0].messageId, saved.messageId)
    assert.equal(resumed.messages[0].answer, draft.body)
    assert.deepEqual(db.rows('SELECT body FROM artifacts').map(row => row.body), [draft.body])
    assert.equal(db.history('A').filter(s => s.title === 'daily.submit_artifact').length, 1)
    assert.equal(db.history('A').filter(s => s.title === 'resume').length, 1)
    let calls = 0
    const result = await db.externalWrite('b', ref, () => ++calls)
    assert.equal(result.status, 'unknown')
    assert.equal(calls, 0)
  })

test('10 external timeout / disconnect / success · concurrent and reopened keys send once', async t => {
  for (const kind of ['timeout', 'disconnect', 'success']) {
    const { db, path } = setup(t)
    let sends = 0
    const send = async () => {
      sends++
      if (kind === 'timeout') return new Promise(() => {})
      if (kind === 'disconnect') throw new Error('disconnect')
      return ref
    }
    const first = db.externalWrite('a', ref, send, 10)
    const duplicate = await db.externalWrite('a', ref, send)
    assert.equal(duplicate.status, 'pending')
    const result = await first
    assert.equal(result.status, kind === 'success' ? 'succeeded' : 'unknown')
    if (kind !== 'success') assert.equal(db.history('A').at(-1).title, 'manual_reconciliation')
    const restart = new Mail(path)
    try {
      assert.deepEqual(await restart.externalWrite('a', ref, send), result)
      assert.equal(sends, 1)
    } finally {
      restart.db.close()
    }
  }
})

test('10 failed SQLite writes · no partial artifact, no false MCP receipt, no redispatch', async t => {
  const { db, path } = setup(t)
  const a = await client(t, path, 'a')
  db.db.exec(`CREATE TRIGGER reject_trace BEFORE INSERT ON spans
    BEGIN SELECT RAISE(ABORT, 'injected failure'); END`)
  await assert.rejects(a.call('submit_artifact', draft), { message: 'AgentMail operation failed' })
  assert.equal(db.rows('SELECT * FROM artifacts').length, 0)
  assert.equal(db.session('a').checkpoint, 'start')
  let sends = 0
  const send = () => { sends++; return ref }
  await assert.rejects(db.externalWrite('a', ref, send), { code: 'ERR_SQLITE_ERROR' })
  assert.equal(sends, 0)
  db.db.exec(`DROP TRIGGER reject_trace;
    CREATE TRIGGER reject_receipt BEFORE UPDATE ON tool_attempts
    BEGIN SELECT RAISE(ABORT, 'receipt failure'); END`)
  await assert.rejects(db.externalWrite('a', ref, send), { code: 'ERR_SQLITE_ERROR' })
  assert.equal((await db.externalWrite('a', ref, send)).status, 'pending')
  assert.equal(sends, 1)
})

test('11 live isolated CLI probe · versions, help, Codex initialize and Pi get_state', async () => {
  const result = await probe()
  console.log(JSON.stringify(result))
  for (const cli of Object.values(result)) assert.ok(cli.version && cli.flags.length)
  assert.equal(result.codex.initialized, true)
  assert.equal(result.pi.getState, true)
})

test('12 E4 · four separate buckets · missing amounts stay unknown', t => {
  const { db, call } = setup(t)
  const actor = db.session('a')
  const { messageId } = call('a', 'ask_peer', question)
  call('b', 'reply', { messageId, kind: 'answer', text: '2', evidenceRefs: [ref] })
  db.transaction(() => {
    for (const [bucket, amount] of [['subscription', null], ['api_actual', 0.02], ['estimated', 0.03]])
      db.trace(actor, 'synthetic_cost', bucket, messageId, 'done', Date.now(), bucket, amount)
  })
  const spans = db.history('A')
  assert.deepEqual(spans.map(s => s.bucket), ['local', 'local', 'local', 'local',
    'subscription', 'api_actual', 'estimated'])
  assert.deepEqual(spans.map(s => s.amount), ['unknown', 'unknown', 'unknown', 'unknown', 'unknown', 0.02, 0.03])
  assert.ok(spans.every(s => s.messageId === messageId && s.startMs <= s.endMs))
  assert.deepEqual(spans.slice(0, 4).map(s => s.title), ['suspend', 'daily.ask_peer', 'resume', 'daily.reply'])
  assert.deepEqual(spans.slice(0, 4).map(s => s.stepIndex), [1, 2, 3, 4])
  assert.throws(() => db.trace(actor, 'synthetic_cost', ref, 'missing'), { message: 'message_not_found' })
  assert.throws(() => db.transaction(() => db.trace(actor, 'synthetic_cost', ref, messageId,
    'done', Date.now(), 'invalid', 0)), { code: 'ERR_SQLITE_ERROR' })
  assert.equal(db.rows('SELECT * FROM spans').length, spans.length)
})
