import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { fixture } from './fixture.ts'
import { addUtterance, archiveMeeting, deleteMeeting, editUtterance, meetings, openMeeting, patchMeeting,
  promoteAction, saveSegment } from '../src/service/meeting.ts'
import { reviewBatch, type Reviewer } from '../src/service/copilot.ts'
import { saveEntity, saveFact, saveEdge } from '../src/service/graph.ts'

const free = { projectId: null }
const recording = { ...free, status: 'recording' as const }
const text = '我今天下班前核对字段，拿三笔退单跑一遍，明早给大家看结果。'
const audio = Buffer.from([1,2,3,4])
const segment = { ...free, track: 'mic' as const, startMs: 45000, endMs: 60000, audioBase64: audio.toString('base64') }
const dueAt = Date.parse('2026-12-26T18:00:00+08:00')
const feedbackAt = Date.parse('2026-12-27T09:00:00+08:00')

test('ready makes zero writes, invalid manual input rolls back, unassigned notes survive new projects and restart', t => {
  const { host, db, projectId, reopen } = fixture(t)
  const total = () => db.prepare('SELECT total_changes() n').get()!.n
  const before = total()
  assert.equal(openMeeting(db, free).meetingId, null)
  assert.equal(openMeeting(db, { projectId, title: '预备会' }).status, 'ready')
  assert.equal(total(), before)
  assert.throws(() => openMeeting(db, { ...free, note: ' ' }))
  assert.throws(() => openMeeting(db, { ...free, utterance: { text: '' } }))
  assert.equal(total(), before)
  assert.deepEqual(meetings(db, null), [])
  const note = openMeeting(db, { ...free, note: '问题' }).meetingId!
  const manual = openMeeting(db, { ...free, utterance: { text } }).meetingId!
  const p = host.createProject('新客户').projectId
  assert.deepEqual(meetings(db, p), [])
  assert.deepEqual(meetings(db, projectId), [])
  const next = reopen().db
  assert.equal((meetings(next, null) as any[]).length, 2)
  assert.equal((meetings(next, null, note) as any).utterances[0].text, '问题')
  assert.throws(() => meetings(next, p, note))
  assert.throws(() => saveSegment(next, note, segment))
  archiveMeeting(next, note, { ...free, targetProjectId: p, summary: '摘要' })
  archiveMeeting(next, manual, { ...free, summary: '未归属' })
  assert.equal((meetings(next, p, note) as any).status, 'archived')
  assert.equal((meetings(next, null, manual) as any).status, 'archived')
})

test('dual tracks, retryable ASR, interruption, dual-time promotion, edit diff, archive rollback and deletion', async t => {
  const { db, projectId, other, reopen } = fixture(t)
  const id = openMeeting(db, recording).meetingId!
  const mic = saveSegment(db, id, segment)
  assert.equal(mic.sha256, createHash('sha256').update(audio).digest('hex'))
  assert.equal(mic.transcriptionState, 'pending')
  const segmentId = String(mic.segmentId)
  assert.throws(() => saveSegment(db, id, { ...segment, track: 'system', sha256: 'bad' }))
  saveSegment(db, id, { ...segment, track: 'system' })
  assert.equal(saveSegment(db, id, { ...free, segmentId, transcriptionState: 'failed' }).transcriptionState, 'failed')
  assert.deepEqual(Buffer.from(db.prepare('SELECT audio FROM audio_segments WHERE segmentId=?').get(segmentId)!.audio as Uint8Array), audio)
  saveSegment(db, id, { ...free, segmentId, transcriptionState: 'done' })
  const entry = { ...free, text, speakerLabel: '陈浩', segmentId, startMs: 58000, endMs: 59000 }
  const another = openMeeting(db, recording).meetingId!
  assert.throws(() => addUtterance(db, another, entry))
  const uid = String(addUtterance(db, id, { ...entry, status: 'interim' }).utteranceId)
  editUtterance(db, id, uid, { ...free, status: 'final', endMs: 59900, classification: 'action' })
  const half = String(addUtterance(db, id, { ...free, startMs: 125000, text: '我同意先……', status: 'interim' }).utteranceId)
  patchMeeting(db, id, { ...free, status: 'disconnected' })
  const read = () => meetings(db, null, id) as any
  assert.equal(read().utterances[1].status, 'pending_review')
  assert.throws(() => editUtterance(db, id, half, { ...free, classification: 'consensus' }))
  await reviewBatch(db, id, { ...free, botId: 'fdeer', mention: '@fdeer' }, batch => {
    assert.deepEqual(batch.utterances.map(u => u.utteranceId), [uid])
    assert.deepEqual(batch.facts, [])
    return []
  })
  const action = { ...free, targetProjectId: projectId, utteranceId: uid, actionIndex: 0,
    title: '核对字段', ownerId: '陈浩', dueAt, feedbackAt }
  assert.throws(() => promoteAction(db, id, { ...action, utteranceId: half }))
  assert.throws(() => promoteAction(db, id, { ...action, dueAt: '今天' as never }))
  assert.throws(() => promoteAction(db, id, { ...action, targetProjectId: undefined }))
  editUtterance(db, id, half, { ...free, text: '我同意先核对', status: 'final' })
  assert.equal(read().utterances.length, 2)
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON meeting_task_links BEGIN SELECT RAISE(ABORT,'disk'); END")
  assert.throws(() => promoteAction(db, id, action), /disk/)
  assert.equal(db.prepare('SELECT * FROM work_items WHERE owner_id IS NOT NULL').get(), undefined)
  db.exec('DROP TRIGGER stop')
  const first = promoteAction(db, id, action)
  for (const classification of ['open_question','action']) {
    editUtterance(db, id, uid, { ...free, classification })
    assert.deepEqual(promoteAction(db, id, { ...action, dueAt: dueAt + 1 }), first)
  }
  assert.throws(() => promoteAction(db, id, { ...action, targetProjectId: other }))
  const task = db.prepare('SELECT * FROM work_items WHERE owner_id IS NOT NULL').all()
  assert.equal(task.length, 1)
  assert.deepEqual([task[0].itemId,task[0].due_at,task[0].feedback_at], [first.itemId,dueAt,feedbackAt])
  const edited = editUtterance(db, id, uid, { ...free, text: text.replace('三笔','五笔') })
  assert.equal(edited.editedFrom, text)
  assert.equal(edited.unsynced, true)
  for (const key of ['confirmed_snapshot','snapshot_due_at','snapshot_feedback_at']) {
    assert.throws(() => db.exec('UPDATE meeting_task_links SET ' + key + '=' + key), /immutable/)
  }
  assert.throws(() => db.exec('INSERT OR REPLACE INTO meeting_task_links SELECT * FROM meeting_task_links'))
  assert.throws(() => db.exec('DELETE FROM meeting_task_links'))
  patchMeeting(db, id, recording)
  const archive = { ...free, targetProjectId: projectId, summary: '核对事项' }
  for (const targetProjectId of [undefined, other]) {
    assert.throws(() => archiveMeeting(db, id, { ...archive, targetProjectId }), { status: 409 })
  }
  db.exec("CREATE TRIGGER disk BEFORE UPDATE OF summary ON meetings BEGIN SELECT RAISE(ABORT,'disk'); END")
  assert.throws(() => archiveMeeting(db, id, archive), /disk/)
  assert.equal(read().segments.length, 2)
  assert.equal(read().utterances.length, 2)
  assert.equal(read().status, 'recording')
  db.exec('DROP TRIGGER disk')
  archiveMeeting(db, id, archive)
  const next = reopen().db
  const scope = { projectId }
  const archived = { code: 'ARCHIVED' }
  assert.throws(() => patchMeeting(next, id, { ...scope, status: 'recording' }), archived)
  assert.throws(() => editUtterance(next, id, uid, { ...scope, text }), archived)
  assert.throws(() => saveSegment(next, id, { ...segment, projectId }), archived)
  assert.throws(() => promoteAction(next, id, { ...action, projectId }), archived)
  assert.throws(() => archiveMeeting(next, id, { ...archive, projectId }), archived)
  await assert.rejects(reviewBatch(next, id, { ...scope, botId: 'fdeer' }), archived)
  patchMeeting(next, id, { ...scope, title: '现场复核会' })
  const history = meetings(next, projectId, id) as any
  assert.equal(history.title, '现场复核会')
  assert.equal(history.utterances[0].unsynced, 1)
  assert.equal(history.utterances[0].startMs, 58000)
  assert.equal(history.actions[0].confirmed_snapshot, text)
  assert.throws(() => deleteMeeting(next, id, { ...scope, confirmed: false }))
  deleteMeeting(next, id, { ...scope, confirmed: true })
  assert.throws(() => meetings(next, projectId, id))
  assert.equal(next.prepare('SELECT * FROM audio_segments').get(), undefined)
  assert.equal(next.prepare('SELECT * FROM utterances').get(), undefined)
  const link = next.prepare('SELECT * FROM meeting_task_links JOIN work_items USING(projectId,itemId)').get()!
  assert.deepEqual([link.confirmed_snapshot,link.source_removed,link.snapshot_due_at,link.snapshot_feedback_at],
    [text,1,dueAt,feedbackAt])
  assert.deepEqual(next.prepare('PRAGMA foreign_key_check').all(), [])
})

test('incremental copilot batches read only confirmed local context, reject fabricated anchors and stay quiet', async t => {
  const { db, host, projectId, other, botId } = fixture(t)
  const scope = { projectId }
  const id = openMeeting(db, { ...recording, ...scope }).meetingId!
  const base = { actor: 'human' as const, section: 'basics', provenanceRefs: ['证据'] }
  const fact = saveFact(db, projectId, { ...base, confirmationTier: 'confirmed_fact', content: '制度' })
  saveFact(db, projectId, { ...base, confirmationTier: 'hypothesis', content: '假设' })
  saveFact(db, other, { ...base, confirmationTier: 'confirmed_fact', content: '外部' })
  const entity = { actor: 'human' as const, kind: 'rule', status: 'confirmed', evidenceRefs: ['原文'] }
  const from = saveEntity(db, projectId, { ...entity, name: '一' })
  const to = saveEntity(db, projectId, { ...entity, name: '二' })
  saveEntity(db, projectId, { ...entity, name: '草稿', status: 'draft' })
  saveEntity(db, other, { ...entity, name: '外部' })
  saveEdge(db, projectId, { actor: 'human', status: 'confirmed', evidenceRefs: ['原文'], fromEntityId: from.entityId,
    toEntityId: to.entityId, relation: '关联' })
  const review = { ...scope, botId }
  let calls = 0
  const quiet: Reviewer = () => { calls++; return [] }
  const line = { ...scope, speakerLabel: '李敏', text: '我不同意这个方案', startMs: 84000 }
  const uid = String(addUtterance(db, id, line).utteranceId)
  await reviewBatch(db, id, review, quiet)
  assert.equal(calls, 0)
  addUtterance(db, id, { ...line, speakerLabel: '陈浩', startMs: 100000, text: '先查制度' })
  await assert.rejects(reviewBatch(db, id, { ...review, projectId: other }, quiet))
  await assert.rejects(reviewBatch(db, id, review, () => [{ utteranceId: uid, kind: 'risk', evidenceId: '假', text: '问题' }]))
  const result = await reviewBatch(db, id, review, batch => {
    calls++
    assert.equal(batch.utterances.length, 2)
    assert.deepEqual(batch.facts.map(f => f.content), ['制度'])
    assert.deepEqual(batch.entities.map(e => e.name).sort(), ['一','二'])
    assert.equal(batch.edges.length, 1)
    return [{ utteranceId: uid, kind: 'risk', text: '请确认当前制度', evidenceId: String(fact.blockId) }]
  })
  assert.equal(result.suggestions[0].startMs, 84000)
  assert.equal(result.suggestions[0].status, 'draft')
  await reviewBatch(db, id, review, quiet)
  assert.equal(calls, 1)
  patchMeeting(db, id, { ...scope, mode: 'mention_only' })
  addUtterance(db, id, { ...line, startMs: 110000, endMs: 155000 })
  await reviewBatch(db, id, review, quiet)
  assert.equal(calls, 1)
  await assert.rejects(reviewBatch(db, id, { ...review, mention: '@ziyan' }, quiet))
  assert.deepEqual(await reviewBatch(db, id, { ...review, mention: '@fdeer' }, quiet), { suggestions: [] })
  assert.equal(calls, 2)
  patchMeeting(db, id, { ...scope, mode: 'batch' })
  await assert.rejects(reviewBatch(db, id, review, () => { throw Error('offline') }), /offline/)
  await assert.rejects(reviewBatch(db, id, review, batch => {
    assert.equal(batch.utterances.length, 1)
    host.patchBot(botId, { projectId, member: false })
    return []
  }), { code: 'NOT_MEMBER' })
  assert.equal(host.items(projectId).length, 1)
})

test('one sentence may yield distinct actions, repeated delivery after restart preserves each identity', t => {
  const { db, projectId, host, reopen } = fixture(t)
  const id = openMeeting(db, { projectId, status: 'recording' }).meetingId!
  const utteranceId = String(addUtterance(db, id, { projectId, text }).utteranceId)
  host.patchBot('ziyan', { projectId, member: true })
  const action = { projectId, utteranceId, title: '核对', ownerId: 'ziyan', botId: 'ziyan', dueAt, feedbackAt }
  const first = promoteAction(db, id, { ...action, actionIndex: 0 })
  const second = promoteAction(db, id, { ...action, actionIndex: 1, title: '反馈' })
  assert.notEqual(first.itemId, second.itemId)
  const next = reopen()
  assert.equal(promoteAction(next.db, id, { ...action, actionIndex: 0 }).itemId, first.itemId)
  assert.equal(promoteAction(next.db, id, { ...action, actionIndex: 1 }).itemId, second.itemId)
  const queue = next.getBotQueue('ziyan', projectId)
  assert.equal(queue.length, 2)
  assert.ok(queue.every(w => w.column === 'queued'))
  assert.equal(next.bots().find(b => b.botId === 'ziyan')!.active, 0)
  assert.equal(next.db.prepare('SELECT * FROM runs').get(), undefined)
})

test('speech during review goes to a later batch, independent listeners and stale edits are fenced', async t => {
  const { db, host, projectId, botId } = fixture(t)
  host.patchBot('ziyan', { active: true })
  host.patchBot('ziyan', { projectId, member: true })
  const id = openMeeting(db, { projectId, status: 'recording' }).meetingId!
  const input = { projectId, botId }
  const first = addUtterance(db, id, { projectId, text: '第一句', startMs: 0, endMs: 45000 })
  const seen: string[][] = []
  await reviewBatch(db, id, input, async batch => {
    seen.push(batch.utterances.map(u => String(u.text)))
    addUtterance(db, id, { projectId, text: '第二句', startMs: 46000, endMs: 92000 })
    return []
  })
  await reviewBatch(db, id, input, batch => {
    seen.push(batch.utterances.map(u => String(u.text)))
    return []
  })
  assert.deepEqual(seen, [['第一句'],['第二句']])
  await assert.rejects(reviewBatch(db, id, { projectId, botId: 'ziyan' }, batch => {
    assert.equal(batch.utterances.length, 2)
    editUtterance(db, id, String(first.utteranceId), { projectId, text: '订正' })
    return []
  }), { code: 'INVALID_INPUT' })
  assert.deepEqual(await reviewBatch(db, id, input), { suggestions: [], unavailable: true })
})
