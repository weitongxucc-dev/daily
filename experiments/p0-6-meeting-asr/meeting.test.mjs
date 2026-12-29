import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openMeeting } from './meeting.mjs'
import { mountCopilot } from './copilot.mjs'
import { recognize, sandbox } from './asr.mjs'

function fixture(t) {
  mkdirSync('.build', { recursive: true })
  const root = mkdtempSync(resolve('.build', 'test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const open = () => {
    const meeting = openMeeting(root, 'meeting-A')
    const close = meeting.close
    let closed = false
    meeting.close = () => {
      if (!closed) close()
      closed = true
    }
    t.after(meeting.close)
    return meeting
  }
  return { root, open }
}

const pcm = ms => Buffer.alloc(ms * 32, 1)
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const commitment = '我今天下班前核对字段，拿三笔退单跑一遍，明早给大家看结果。'
const dates = { ownerId: '陈浩', projectId: 'A', dueAt: '2026-12-26', feedbackAt: '2026-12-27' }
const semantic = stance => row => ({ stance, evidence: row.text })

test('1 • native preflight reports two independent tracks without recording', () => {
  const probe = JSON.parse(execFileSync('.build/probe', ['--probe']))
  console.log('preflight', JSON.stringify(probe))
  for (const name of ['mic', 'system']) {
    assert.equal(probe[name].recording, false)
    assert.equal(typeof probe[name].deviceAvailable, 'boolean')
    assert.equal(probe[name].configured, true)
  }
  assert.ok(['authorized', 'denied', 'notDetermined', 'restricted', 'unknown'].includes(probe.mic.permission))
  assert.ok(['authorized', 'notGranted'].includes(probe.system.permission))
})

test('2 • two tracks, 15s boundaries, SHA-256, crash residue and damaged audio', t => {
  const { open, root } = fixture(t)
  const writer = open()
  for (const track of ['mic', 'system']) assert.equal([...writer.persist(track, pcm(31000))].length, 3)
  const before = writer.segments()
  for (const track of ['mic', 'system']) {
    const rows = before.filter(row => row.track === track)
    assert.deepEqual(rows.map(r => [r.startMs, r.endMs]), [[0,15000],[15000,30000],[30000,31000]])
    for (const r of rows) {
      assert.equal(r.transcriptionState, 'pending')
      assert.equal(r.meetingId, 'meeting-A')
      assert.equal(digest(r.path), r.sha256)
      const decoded = execFileSync('/opt/homebrew/bin/ffmpeg', ['-v', 'error', '-i', r.path, '-f', 's16le', '-'])
      assert.deepEqual(decoded, pcm(r.endMs - r.startMs))
    }
  }
  writeFileSync(before[0].path + '.tmp', 'partial')
  writeFileSync(resolve(root, 'orphan.wav.tmp'), 'partial')
  writer.close()
  const reader = open()
  assert.deepEqual(reader.segments(), before)
  assert.equal(digest(before[0].path), before[0].sha256)
  writeFileSync(before[1].path, 'damaged')
  assert.throws(() => reader.transcribe(before[1].segmentId, assert.fail), /校验失败/)
})

test('3 • offline-only policy rejects remote inputs and enforces native network denial', () => {
  const file = resolve('meeting.test.mjs')
  assert.throws(() => recognize(file, 'whisper', { DAILY_OFFLINE_ONLY: '0' }), /离线/)
  assert.throws(() => recognize(file, 'cloud'), /本机/)
  assert.throws(() => recognize(file, 'whisper', { DAILY_WHISPER_MODEL: 'https://invalid.example' }), /本机/)
  assert.throws(() => recognize(file, 'qwen3_asr', { DAILY_QWEN_ASR_MODEL: 'repo/id' }), /本机/)
  assert.throws(() => recognize(file, 'sensevoice', { DAILY_SENSEVOICE_MODEL: 'repo/id' }), /本机/)
  const result = spawnSync('/usr/bin/sandbox-exec', [...sandbox, '/usr/bin/python3', '-B', '-c',
    'import socket; socket.socket().bind(("127.0.0.1", 0))'], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /PermissionError: .*Operation not permitted/)
})

if (process.env.DAILY_WHISPER_MODEL) {
  test('3 • real local Mandarin speech passes through Whisper into a durable utterance', t => {
    const { open, root } = fixture(t)
    const speech = resolve(root, 'test.aiff')
    execFileSync('/usr/bin/say', ['-v', 'Tingting', '-o', speech, '陈浩今天再拿三笔退单跑一遍，明早反馈结果。'])
    const audio = execFileSync('/opt/homebrew/bin/ffmpeg', [
      '-v', 'error', '-i', speech, '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'
    ])
    const m = open()
    const [id] = m.persist('mic', audio)
    const row = m.transcribe(id, recognize)
    assert.ok(row.text.includes('明早') || row.text.includes('退单'))
    m.close()
    assert.deepEqual(open().utterances(), [row])
  })
}

test('4 • interrupted speech is quarantined before semantics and completed in place', t => {
  const m = fixture(t).open()
  const [id] = m.persist('mic', pcm(500), { startMs: 125000, interrupted: true })
  const row = m.transcribe(id, () => ({ text: '我同意先……' }), '李敏')
  assert.equal(row.status, 'pending_review')
  assert.equal(m.assess(row.utteranceId, assert.fail), null)
  assert.throws(() => m.confirm(row.utteranceId, 0, dates), /确认/)
  m.saveMinutes(rows => { assert.deepEqual(rows, []); return '暂无完整发言' })
  assert.equal(m.correct(row.utteranceId, '我同意先核对。').status, 'final')
  assert.equal(m.utterances().length, 1)
})

test('4 • a failed segment alone can be retried by ID after reopening', t => {
  const { open } = fixture(t)
  const m = open()
  const [one, two] = m.persist('system', pcm(20000))
  const first = m.transcribe(one, () => ({ text: '第一段' }))
  assert.throws(() => m.transcribe(two, () => { throw new Error('ASR unavailable') }), /unavailable/)
  m.close()
  const reopened = open()
  assert.deepEqual(reopened.segments().map(r => r.transcriptionState), ['done', 'failed'])
  const segment = reopened.segments()[1]
  assert.equal(digest(segment.path), segment.sha256)
  assert.equal(reopened.transcribe(two, path => {
    assert.equal(path, segment.path)
    return { text: '第二段' }
  }).startMs, 15000)
  assert.deepEqual(reopened.transcribe(one, assert.fail), first)
  assert.equal(reopened.utterances().length, 2)
  assert.equal(reopened.segments()[1].transcriptionState, 'done')
})

test('5 • 00:58 confirmation survives reclassification, retries, edits and reopening', t => {
  const { open } = fixture(t)
  const m = open()
  const [id] = m.persist('mic', pcm(2000), { startMs: 58000 })
  const { utteranceId: u } = m.transcribe(id, () => ({ text: commitment }), '陈浩')
  m.assess(u, semantic('commitment'))
  assert.equal(m.link(u, 0), null)
  assert.throws(() => m.confirm(u, 0, { ...dates, feedbackAt: '明早' }), /确认/)
  assert.throws(() => m.confirm(u, 0, { ...dates, dueAt: '2026-02-30' }), /确认/)
  const first = m.confirm(u, 0, dates)
  assert.equal(first.diff, false)
  assert.equal(first.startMs, 58000)
  assert.equal(first.segmentId, id)
  assert.deepEqual(first.confirmedSnapshot, { version: 1, text: commitment, ownerId: '陈浩',
    dueAt: '2026-12-26', feedbackAt: '2026-12-27' })
  m.assess(u, semantic('verification_required'))
  assert.equal(m.link(u, 0).taskId, first.taskId)
  m.assess(u, semantic('commitment'))
  assert.deepEqual(m.confirm(u, 0, dates), first)
  assert.notEqual(m.confirm(u, 1, dates).taskId, first.taskId)
  assert.equal(m.correct(u, commitment.replace('三笔', '五笔')).editedFrom, commitment)
  m.close()
  const saved = open().link(u, 0)
  assert.equal(saved.taskId, first.taskId)
  assert.equal(saved.diff, true)
  assert.ok(saved.currentText.includes('五笔'))
  assert.deepEqual(saved.confirmedSnapshot, first.confirmedSnapshot)
})

test('6 • read-only scoped query, one anchored follow-up and no repeats', t => {
  const { root } = fixture(t)
  const path = resolve(root, 'graph.sqlite')
  const seed = new DatabaseSync(path)
  seed.exec(`CREATE TABLE Fact(factId,projectId,status,topic,intervalMinutes,anchorMinute,evidenceRef);
    INSERT INTO Fact VALUES (1,'B','confirmed','sync',9,0,'foreign'),
      (2,'A','draft','sync',7,0,'unconfirmed'),(3,'A','confirmed','sync',10,0,'IT/00:42'),
      (4,'A','confirmed','sync',20,0,'IT/01:06');`)
  seed.close()
  const before = digest(path)
  const bot = mountCopilot(path, 'A')
  t.after(bot.close)
  assert.throws(() => bot.read('B', 'confirmed', 'sync'), /权限/)
  assert.throws(() => bot.read('A', 'draft', 'sync'), /权限/)
  assert.deepEqual(bot.read('A', 'confirmed', 'sync').map(f => f.factId), [3, 4])
  const row = { projectId: 'A', meetingId: 'M', utteranceId: 'U', startMs: 8300, status: 'final', text: '10:08 收到' }
  const observation = { topic: 'sync', hour: 10, minute: 8 }
  assert.throws(() => bot.suggest({ ...row, projectId: 'B' }, observation), /权限/)
  assert.equal(bot.suggest({ ...row, status: 'pending_review' }, observation), null)
  assert.equal(bot.suggest(row, { ...observation, topic: 'unknown' }), null)
  assert.equal(bot.suggest(row, { ...observation, minute: 20 }), null)
  const card = bot.suggest(row, observation)
  console.log('card', JSON.stringify(card))
  assert.equal(card.evidenceRef, 'IT/00:42')
  assert.ok(card.question.includes('10:08') && card.question.includes('10 分钟'))
  assert.equal(card.utteranceId, 'U')
  assert.equal(card.startMs, 8300)
  assert.ok(card.latencyMs >= 0)
  assert.equal(bot.suggest(row, observation), null)
  assert.equal(digest(path), before)
})

test('7 • structured evidence keeps dissent, negative decisions and proposals out of consensus', t => {
  const m = fixture(t).open()
  const cases = [
    ['我不同意这个方案', 'rejection', 'dispute'],
    ['还没有同意', 'no_agreement', 'dispute'],
    ['大家决定不实施', 'negative_decision', 'dispute'],
    ['我们按费用承担部门走吧，先查下制度', 'verification_required', 'open_question'],
    ['大家均明确同意实施', 'explicit_agreement', 'consensus']
  ]
  for (const [i, [text, stance, classification]] of cases.entries()) {
    const [id] = m.persist('mic', pcm(1000), { startMs: 1000 * i })
    const { utteranceId: u } = m.transcribe(id, () => ({ text }))
    assert.throws(() => m.assess(u, () => ({ stance: 'explicit_agreement', evidence: '另一句话' })), /依据/)
    assert.throws(() => m.assess(u, semantic('unknown')), /依据/)
    assert.deepEqual(m.assess(u, row => ({ ...semantic(stance)(row), classification: 'consensus' })),
      { state: 'draft', stance, evidence: text, classification })
    assert.throws(() => m.confirm(u, 0, dates), /确认/)
  }
  assert.equal(m.utterances().filter(r => r.classification === 'consensus').length, 1)
})

test('7 • generation and SQLite write failures block receipt, standalone minutes retry preserves evidence', t => {
  const { open, root } = fixture(t)
  const m = open()
  const [id] = m.persist('system', pcm(1000))
  const row = m.transcribe(id, () => ({ text: '原话' }))
  const segments = m.segments()
  const db = new DatabaseSync(resolve(root, 'meeting.sqlite'))
  t.after(() => db.close())
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON Minutes BEGIN SELECT RAISE(ABORT,'disk full'); END")
  let receipt
  assert.throws(() => { receipt = m.saveMinutes(() => { throw new Error('generation failed') }) }, /generation failed/)
  assert.throws(() => { receipt = m.saveMinutes(() => '纪要') }, /disk full/)
  assert.equal(receipt, undefined)
  assert.equal(db.prepare('SELECT * FROM Minutes').get(), undefined)
  db.exec('DROP TRIGGER fail')
  m.close()
  const reopened = open()
  assert.deepEqual(reopened.segments(), segments)
  assert.equal(digest(segments[0].path), segments[0].sha256)
  assert.deepEqual(reopened.utterances(), [row])
  assert.equal(reopened.saveMinutes(rows => rows[0].text + '纪要'), '会议已保存')
  assert.equal(db.prepare('SELECT text FROM Minutes').get().text, '原话纪要')
})
