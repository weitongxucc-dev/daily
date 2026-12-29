import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const bytesPerMs = 32 // mono 16 kHz, signed 16-bit little endian
const chunkBytes = 15000 * bytesPerMs

export function openMeeting(directory, meetingId) {
  if (!meetingId) throw new Error('缺少会议')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(resolve(directory, 'meeting.sqlite'))
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS AudioSegment (
      segmentId TEXT PRIMARY KEY, meetingId TEXT NOT NULL, track TEXT CHECK(track IN ('mic','system')),
      startMs INTEGER, endMs INTEGER, path TEXT UNIQUE, sha256 TEXT,
      transcriptionState TEXT DEFAULT 'pending' CHECK(transcriptionState IN ('pending','done','failed')),
      interrupted INTEGER NOT NULL, UNIQUE(meetingId,track,startMs)
    );
    CREATE TABLE IF NOT EXISTS Utterance (
      utteranceId TEXT PRIMARY KEY, meetingId TEXT, segmentId TEXT UNIQUE REFERENCES AudioSegment,
      startMs INTEGER, endMs INTEGER, speakerId TEXT, text TEXT NOT NULL, status TEXT,
      editedFrom TEXT, classification TEXT, stance TEXT
    );
    CREATE TABLE IF NOT EXISTS MeetingTaskLink (
      meetingId TEXT, utteranceId TEXT REFERENCES Utterance, actionIndex INTEGER,
      projectId TEXT, taskId TEXT UNIQUE, confirmedSnapshot TEXT, createdAt TEXT,
      PRIMARY KEY(meetingId,utteranceId,actionIndex)
    );
    CREATE TABLE IF NOT EXISTS Minutes (meetingId TEXT PRIMARY KEY, text TEXT NOT NULL);
  `)
  const segments = () => db.prepare('SELECT * FROM AudioSegment WHERE meetingId=? ORDER BY startMs,track').all(meetingId)
  const utterances = () => db.prepare('SELECT * FROM Utterance WHERE meetingId=? ORDER BY startMs').all(meetingId)
  const utterance = id => db.prepare('SELECT * FROM Utterance WHERE meetingId=? AND utteranceId=?').get(meetingId, id)

  // Each input is a completed PCM buffer. The last short chunk is retained on pause/stop.
  function* persist(track, pcm, { startMs = 0, interrupted = false } = {}) {
    if (!['mic', 'system'].includes(track) || !Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 ||
        !Number.isSafeInteger(startMs) || startMs < 0) throw new Error('音频或起点无效')
    for (let offset = 0; offset < pcm.length; offset += chunkBytes) {
      const slice = pcm.subarray(offset, offset + chunkBytes)
      const endMs = startMs + Math.ceil(slice.length / bytesPerMs)
      const segmentId = randomUUID()
      const path = resolve(directory, segmentId + '.wav')
      const wav = execFileSync('/opt/homebrew/bin/ffmpeg', [
        '-v', 'error', '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', 'pipe:0', '-f', 'wav', 'pipe:1'
      ], { input: slice })
      writeFileSync(path + '.tmp', wav, { flag: 'wx', mode: 0o600, flush: true })
      renameSync(path + '.tmp', path)
      // Only the DB insert publishes the file. A crash before it can leave an unindexed orphan.
      db.prepare(`INSERT INTO AudioSegment
        (segmentId,meetingId,track,startMs,endMs,path,sha256,interrupted) VALUES(?,?,?,?,?,?,?,?)`)
        .run(segmentId, meetingId, track, startMs, endMs, path, hash(wav),
          Number(interrupted && offset + slice.length === pcm.length))
      yield segmentId
      startMs = endMs
    }
  }

  function transcribe(segmentId, recognize, speakerId = null) {
    const segment = db.prepare('SELECT * FROM AudioSegment WHERE meetingId=? AND segmentId=?').get(meetingId, segmentId)
    if (!segment) throw new Error('找不到这段录音')
    const { path, sha256, startMs, endMs, interrupted } = segment
    if (hash(readFileSync(path)) !== sha256) throw new Error('录音校验失败')
    if (segment.transcriptionState === 'done')
      return db.prepare('SELECT * FROM Utterance WHERE meetingId=? AND segmentId=?').get(meetingId, segmentId)
    const state = db.prepare('UPDATE AudioSegment SET transcriptionState=? WHERE segmentId=?')
    let text
    try {
      text = recognize(path).text
      if (typeof text !== 'string' || !text.trim()) throw new Error('此段待重试转写')
    } catch (error) {
      state.run('failed', segmentId)
      throw error
    }
    const id = randomUUID()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(`INSERT INTO Utterance
        (utteranceId,meetingId,segmentId,startMs,endMs,speakerId,text,status) VALUES(?,?,?,?,?,?,?,?)`)
        .run(id, meetingId, segmentId, startMs, endMs, speakerId, text, interrupted ? 'pending_review' : 'final')
      state.run('done', segmentId)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return utterance(id)
  }

  function correct(id, text) {
    if (!text.trim() || !utterance(id)) throw new Error('请核对原话')
    db.prepare(`UPDATE Utterance SET editedFrom=text,text=?,status='final',classification=NULL,stance=NULL
      WHERE meetingId=? AND utteranceId=?`).run(text, meetingId, id)
    return utterance(id)
  }

  // The semantic adapter supplies a structured stance and verbatim evidence.
  // Classification is a draft. No model result is allowed to create a task.
  function assess(id, adapter) {
    const row = utterance(id)
    if (row?.status !== 'final') return null
    const { stance, evidence } = adapter(Object.freeze(row))
    const categories = {
      rejection: 'dispute', no_agreement: 'dispute', negative_decision: 'dispute',
      verification_required: 'open_question', commitment: 'action',
      explicit_agreement: 'consensus', neutral: 'discussion'
    }
    if (typeof stance !== 'string' || !Object.hasOwn(categories, stance) || evidence !== row.text)
      throw new Error('请人工核对判断依据')
    const classification = categories[stance]
    db.prepare('UPDATE Utterance SET classification=?,stance=? WHERE meetingId=? AND utteranceId=?')
      .run(classification, stance, meetingId, id)
    return { state: 'draft', classification, stance, evidence }
  }

  function link(id, actionIndex) {
    const row = db.prepare(`SELECT l.*,u.text AS currentText,u.startMs,u.segmentId FROM MeetingTaskLink l
      JOIN Utterance u USING(meetingId,utteranceId) WHERE meetingId=? AND utteranceId=? AND actionIndex=?`)
      .get(meetingId, id, actionIndex)
    if (!row) return null
    const confirmedSnapshot = JSON.parse(row.confirmedSnapshot)
    return { ...row, confirmedSnapshot, diff: row.currentText !== confirmedSnapshot.text }
  }

  function confirm(id, actionIndex, { projectId, ownerId, dueAt, feedbackAt }) {
    const existing = link(id, actionIndex)
    if (existing) return existing
    const row = utterance(id)
    const absoluteDay = day => typeof day === 'string' && day.length === 10 && Number.isFinite(Date.parse(day))
      && new Date(day).toISOString().slice(0, 10) === day
    if (row?.status !== 'final' || row.classification !== 'action' || !projectId || !ownerId ||
        !Number.isSafeInteger(actionIndex) || actionIndex < 0 || !absoluteDay(dueAt) || !absoluteDay(feedbackAt))
      throw new Error('请确认完整行动、项目、负责人和两个日期')
    const snapshot = { version: 1, text: row.text, ownerId, dueAt, feedbackAt }
    db.prepare(`INSERT INTO MeetingTaskLink VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(meetingId,utteranceId,actionIndex) DO NOTHING`)
      .run(meetingId, id, actionIndex, projectId, randomUUID(), JSON.stringify(snapshot), new Date().toISOString())
    return link(id, actionIndex)
  }

  function saveMinutes(generate) {
    const text = generate(utterances().filter(row => row.status === 'final'))
    if (typeof text !== 'string' || !text.trim()) throw new Error('纪要尚未生成')
    db.prepare('INSERT INTO Minutes VALUES (?,?) ON CONFLICT(meetingId) DO UPDATE SET text=excluded.text')
      .run(meetingId, text)
    return '会议已保存'
  }
  return { segments, persist, transcribe, utterances, correct, assess, link, confirm, saveMinutes, close: () => db.close() }
}
