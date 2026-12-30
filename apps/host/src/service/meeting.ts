import { requireCapture } from '../audio/policy.ts'
import { notify } from './events.ts'
import { createHash, randomUUID } from 'node:crypto'
import { type DB, bot, membership, project, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, required } from '../errors.ts'

export type Scope = { projectId: string | null }
type Mode = 'batch' | 'mention_only'
type Entry = { text: string, speakerLabel?: string, speakerId?: string, segmentId?: string,
  startMs?: number, endMs?: number, status?: 'interim' | 'final', classification?: string }
type Open = Scope & { title?: string, mode?: Mode, status?: 'ready' | 'recording', note?: string, utterance?: Entry }
type Patch = Scope & { title?: string, mode?: Mode, status?: 'paused' | 'disconnected' | 'recording' }
type Segment = Scope & { segmentId?: string, track?: 'mic' | 'system', startMs?: number, endMs?: number,
  audioBase64?: string, sha256?: string, transcriptionState?: 'pending' | 'done' | 'failed' }

function mode(value: Mode) {
  check(value === 'batch' || value === 'mention_only')
  return value
}

export function meeting(db: DB, meetingId: string, projectId: string | null, writable = true) {
  if (projectId !== null) required(projectId)
  const row = db.prepare('SELECT * FROM meetings WHERE meetingId=? AND projectId IS ?')
    .get(required(meetingId), projectId) ?? denied()
  if (writable && row.status === 'archived') throw new HostError('ARCHIVED', '会议已归档，只能回看。', 409)
  return row
}

const segments = `SELECT segmentId,meetingId,track,startMs,endMs,sha256,transcription_state transcriptionState
  FROM audio_segments WHERE meetingId=?`
const lines = `SELECT u.*,edited_from editedFrom,EXISTS(SELECT 1 FROM meeting_task_links l
  WHERE l.meetingId=u.meetingId AND l.utteranceId=u.utteranceId AND l.confirmed_snapshot<>u.text) unsynced
  FROM utterances u WHERE u.meetingId=?`

export function meetings(db: DB, projectId: string | null, meetingId?: string, segmentId?: string) {
  return transaction(db, () => {
    if (projectId !== null) project(db, projectId)
    if (segmentId !== undefined) {
      meeting(db, required(meetingId), projectId, false)
      const data = db.prepare('SELECT audio,sha256 FROM audio_segments WHERE meetingId=? AND segmentId=?')
        .get(required(meetingId), required(segmentId)) ?? denied()
      const audio = Buffer.from(data.audio as Uint8Array)
      check(createHash('sha256').update(audio).digest('hex') === data.sha256, '录音不完整，无法播放。')
      return { meetingId, segmentId, audioBase64: audio.toString('base64'), sha256: data.sha256 }
    }
    if (meetingId === undefined) return db.prepare(`SELECT meetingId,projectId,title,status,mode,createdAt,archivedAt
      FROM meetings WHERE projectId IS ? ORDER BY rowid DESC`).all(projectId)
    const row = meeting(db, meetingId, projectId, false)
    return { ...row, segments: db.prepare(segments + ' ORDER BY startMs').all(meetingId),
      utterances: db.prepare(lines + ' ORDER BY startMs,u.rowid').all(meetingId),
      actions: db.prepare('SELECT * FROM meeting_task_links WHERE meetingId=?').all(meetingId) }
  }, 'read')
}

export function openMeeting(db: DB, input: Open) {
  fields(input, ['projectId','title','mode','status','note','utterance'])
  const { projectId = null, title = '快捷会议', status = 'ready', note, utterance } = input
  check(status === 'ready' || status === 'recording')
  if (status === 'recording') requireCapture(db, projectId)
  const cadence = mode(input.mode === undefined ? 'batch' : input.mode)
  if (note !== undefined) required(note)
  if (utterance !== undefined) required(utterance?.text)
  if (projectId !== null) project(db, projectId)
  if (status === 'ready' && note === undefined && utterance === undefined) {
    return { meetingId: null, status, projectId, title: required(title), mode: cadence }
  }
  return transaction(db, () => {
    const id = randomUUID()
    check(db.prepare('INSERT INTO meetings VALUES(?,?,?,?,?,?,NULL,NULL)')
      .run(id, projectId, required(title), status === 'recording' ? status : 'paused', cadence, Date.now()).changes === 1)
    if (note !== undefined) insertLine(db, id, projectId, { text: required(note), speakerLabel: '我的手记' }, false)
    if (utterance !== undefined) insertLine(db, id, projectId, utterance, false)
    return { ...meeting(db, id, projectId), meetingId: id }
  })
}

function interrupt(db: DB, id: string) {
  db.prepare("UPDATE utterances SET status='pending_review' WHERE meetingId=? AND status='interim'").run(id)
}

export function patchMeeting(db: DB, id: string, input: Patch) {
  fields(input, ['projectId','title','status','mode'])
  const { projectId, status, title } = input
  return transaction(db, () => {
    const row = meeting(db, id, projectId, status !== undefined || input.mode !== undefined)
    check(status !== undefined || title !== undefined || input.mode !== undefined)
    if (status !== undefined) {
      check(['paused','disconnected','recording'].includes(status))
      if (status === 'recording') requireCapture(db, projectId)
      else interrupt(db, id)
    }
    check(db.prepare('UPDATE meetings SET title=?,status=?,mode=? WHERE meetingId=?')
      .run(title === undefined ? row.title : required(title), status === 'disconnected' ? 'paused' : status ?? row.status,
        input.mode === undefined ? row.mode : mode(input.mode), id).changes === 1)
    return meeting(db, id, projectId, false)
  })
}

function times(start: number, end: number) {
  check(Number.isSafeInteger(start) && start >= 0 && Number.isSafeInteger(end) && end >= start)
}

export function saveSegment(db: DB, id: string, input: Segment) {
  return transaction(db, () => {
    const { projectId, track, startMs, endMs, transcriptionState = 'pending' } = input
    const row = meeting(db, id, projectId)
    check(['pending','done','failed'].includes(transcriptionState))
    const segmentId = input.segmentId === undefined ? randomUUID() : required(input.segmentId)
    if (input.segmentId !== undefined) {
      fields(input, ['projectId','segmentId','transcriptionState'])
      check(input.transcriptionState !== undefined)
      if (!db.prepare('UPDATE audio_segments SET transcription_state=? WHERE meetingId=? AND segmentId=?')
        .run(transcriptionState, id, segmentId).changes) denied()
    } else {
      fields(input, ['projectId','track','startMs','endMs','audioBase64','sha256','transcriptionState'])
      requireCapture(db, projectId)
      check(row.status === 'recording' && (track === 'mic' || track === 'system'))
      times(startMs!, endMs!)
      check(endMs! > startMs!)
      const audio = Buffer.from(required(input.audioBase64), 'base64')
      check(audio.length && audio.toString('base64') === input.audioBase64)
      const hash = createHash('sha256').update(audio).digest('hex')
      check(input.sha256 === undefined || hash === input.sha256, '这段录音不完整，请重新保存。')
      check(db.prepare(`INSERT INTO audio_segments VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(meetingId,track,startMs) DO NOTHING`)
        .run(segmentId, id, track, startMs!, endMs!, audio, hash, transcriptionState).changes === 1, '这段录音已经保存。')
    }
    return db.prepare(segments + ' AND segmentId=?').get(id, segmentId)!
  })
}

function classification(value: string) {
  check(['consensus','dispute','open_question','action','discussion'].includes(value))
  return value
}

function withinSegment(db: DB, id: string, segmentId: string, start: number, end: number) {
  if (!db.prepare('SELECT 1 FROM audio_segments WHERE meetingId=? AND segmentId=? AND startMs<=? AND endMs>=?')
    .get(id, required(segmentId), start, end)) denied()
}

export function insertLine(db: DB, id: string, projectId: string | null, input: Entry, recording: boolean) {
  fields(input, ['text','speakerLabel','speakerId','segmentId','startMs','endMs','status','classification'])
  const { text, segmentId, speakerId, speakerLabel = '发言人', startMs = 0, endMs = startMs,
    status = 'final', classification: kind = 'discussion' } = input
  times(startMs, endMs)
  check(status === 'final' || (recording && status === 'interim' && kind === 'discussion'))
  if (segmentId !== undefined) withinSegment(db, id, segmentId, startMs, endMs)
  if (speakerId !== undefined) required(speakerId)
  const uid = randomUUID()
  check(db.prepare(`INSERT INTO utterances(utteranceId,meetingId,segmentId,startMs,endMs,speakerId,speakerLabel,
    text,status,classification) VALUES(?,?,?,?,?,?,?,?,?,?)`).run(uid, id, segmentId ?? null, startMs, endMs,
      speakerId ?? null, required(speakerLabel), required(text), status, classification(kind)).changes === 1)
  notify(db, { type: 'meeting.utterance', projectId, meetingId: id, utteranceId: uid })
  return db.prepare(lines + ' AND utteranceId=?').get(id, uid)!
}

export function addUtterance(db: DB, id: string, input: Scope & Entry) {
  return transaction(db, () => {
    const { projectId, ...entry } = input
    return insertLine(db, id, projectId, entry, meeting(db, id, projectId).status === 'recording')
  })
}

type Edit = Scope & { text?: string, classification?: string, status?: 'final', endMs?: number }
export function editUtterance(db: DB, id: string, uid: string, input: Edit) {
  fields(input, ['projectId','text','classification','status','endMs'])
  return transaction(db, () => {
    meeting(db, id, input.projectId)
    const read = db.prepare(lines + ' AND utteranceId=?')
    const old = read.get(id, required(uid)) ?? denied()
    const { text, status, endMs, classification: kind } = input
    check(text !== undefined || kind !== undefined || status === 'final')
    check(status === undefined || status === 'final')
    if (old.status === 'pending_review') check(status === 'final' && text !== undefined && text !== old.text)
    if (kind !== undefined) check(old.status === 'final' || status === 'final')
    if (endMs !== undefined) {
      times(Number(old.startMs), endMs)
      if (old.segmentId) withinSegment(db, id, String(old.segmentId), Number(old.startMs), endMs)
    }
    const changed = text !== undefined && required(text) !== old.text
    check(db.prepare(`UPDATE utterances SET text=?,edited_from=?,classification=?,status=?,endMs=?,reviewed_by=?
      WHERE meetingId=? AND utteranceId=?`).run(text ?? old.text, changed ? old.text : old.edited_from,
      kind === undefined ? (changed ? 'discussion' : old.classification) : classification(kind),
      status ?? old.status, endMs ?? old.endMs, changed ? '[]' : old.reviewed_by, id, uid).changes === 1)
    notify(db, { type: 'meeting.utterance', projectId: input.projectId, meetingId: id, utteranceId: uid })
    const row = read.get(id, uid)!
    return { ...row, editedFrom: row.edited_from, unsynced: Boolean(row.unsynced) }
  })
}

type Action = Scope & { targetProjectId?: string, utteranceId: string, actionIndex: number,
  title: string, ownerId: string, botId?: string, dueAt: number, feedbackAt: number }

function destination(db: DB, id: string, input: Scope & { targetProjectId?: string }) {
  meeting(db, id, input.projectId)
  const target = input.targetProjectId === undefined ? input.projectId : project(db, input.targetProjectId)
  if (target !== null && (input.projectId !== null && target !== input.projectId ||
    db.prepare('SELECT 1 FROM meeting_task_links WHERE meetingId=? AND projectId<>?').get(id, target))) denied()
  return target
}

export function promoteAction(db: DB, id: string, input: Action) {
  fields(input, ['projectId','targetProjectId','utteranceId','actionIndex','title','ownerId','botId','dueAt','feedbackAt'])
  return transaction(db, () => {
    const projectId = required(destination(db, id, input), '请先选择目标项目。')
    const { utteranceId, actionIndex, title, ownerId, botId, dueAt, feedbackAt } = input
    check(Number.isSafeInteger(actionIndex) && actionIndex >= 0)
    const read = db.prepare(`SELECT *,confirmed_snapshot confirmedSnapshot,snapshot_due_at dueAt,
      snapshot_feedback_at feedbackAt FROM meeting_task_links WHERE meetingId=? AND utteranceId=? AND actionIndex=?`)
    const existing = read.get(id, required(utteranceId), actionIndex)
    if (existing) return existing
    const line = db.prepare('SELECT text,status FROM utterances WHERE meetingId=? AND utteranceId=?')
      .get(id, utteranceId) ?? denied()
    check(line.status === 'final', '请先补全原话。')
    for (const when of [dueAt, feedbackAt]) {
      check(Number.isSafeInteger(when) && when > 0 && Number.isFinite(new Date(when).getTime()), '请指定明确日期和时间。')
    }
    if (botId !== undefined) {
      check(botId === ownerId)
      bot(db, botId)
      membership(db, projectId, botId)
    }
    const itemId = randomUUID()
    check(db.prepare(`INSERT INTO work_items(itemId,projectId,title,executorMode,botId,owner_id,due_at,feedback_at)
      VALUES(?,?,?,?,?,?,?,?)`).run(itemId, projectId, required(title), botId ? 'single_bot' : 'self',
        botId ?? null, required(ownerId), dueAt, feedbackAt).changes === 1)
    check(db.prepare(`INSERT INTO meeting_task_links VALUES(?,?,?,?,?,?,?,?,?,?,0)`)
      .run(id, utteranceId, actionIndex, projectId, itemId, line.text, ownerId, dueAt, feedbackAt, Date.now()).changes === 1)
    notify(db, { type: 'home.updated', projectId })
    return read.get(id, utteranceId, actionIndex)!
  })
}

export function archiveMeeting(db: DB, id: string, input: Scope & { targetProjectId?: string, summary: string }) {
  fields(input, ['projectId','targetProjectId','summary'])
  return transaction(db, () => {
    if (input.projectId === null) {
      meeting(db, id, null)
      const linked = db.prepare('SELECT projectId FROM meeting_task_links WHERE meetingId=?').get(id)
      if (linked && linked.projectId !== input.targetProjectId) {
        throw new HostError('LINKED_PROJECT', '请将会议归档到已派发任务的项目。', 409)
      }
    }
    const projectId = destination(db, id, input)
    interrupt(db, id)
    check(db.prepare(`UPDATE meetings SET projectId=?,status='archived',summary=?,archivedAt=? WHERE meetingId=?`)
      .run(projectId, required(input.summary, '请填写会议纪要。'), Date.now(), id).changes === 1)
    return meeting(db, id, projectId, false)
  })
}

export function deleteMeeting(db: DB, id: string, input: Scope & { confirmed: boolean }) {
  fields(input, ['projectId','confirmed'])
  check(input.confirmed === true, '删除后无法回看原话，已关联的任务会保留。请确认删除。')
  return transaction(db, () => {
    meeting(db, id, input.projectId, false)
    check(db.prepare('DELETE FROM meetings WHERE meetingId=?').run(id).changes === 1)
    return { meetingId: id, deleted: true }
  })
}
