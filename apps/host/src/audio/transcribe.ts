import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { transaction, type DB } from '../db/index.ts'
import { check, denied, fields, HostError, required } from '../errors.ts'
import { insertLine, meeting, type Scope } from '../service/meeting.ts'
import { recognize, type AsrOptions } from './asr.ts'
import { speechPolicy } from './policy.ts'

export type SegmentRef = Scope & { segmentId: string }

export async function transcribeSegment(db: DB, id: string, input: SegmentRef, options: AsrOptions = {},
  signal = new AbortController().signal) {
  fields(input, ['projectId','segmentId'])
  const { projectId, segmentId } = input
  meeting(db, id, projectId)
  const segment = db.prepare(`SELECT * FROM audio_segments WHERE meetingId=? AND segmentId=?`)
    .get(id, required(segmentId)) ?? denied()
  const policy = speechPolicy(db, projectId)
  if (segment.transcription_state === 'done' || !policy.liveAsrEnabled) {
    return { segmentId, transcriptionState: segment.transcription_state }
  }

  try {
    const audio = segment.audio as Uint8Array
    check(createHash('sha256').update(audio).digest('hex') === segment.sha256)
    signal.throwIfAborted()
    const dir = mkdtempSync(join(tmpdir(), 'daily-asr-'))
    let text: string
    try {
      const wav = join(dir, 'segment.wav')
      writeFileSync(wav, audio, { mode: 0o600, flag: 'wx' })
      text = await recognize(wav, policy.asrEngine, options, signal)
    } finally {
      rmSync(dir, { recursive: true })
    }
    signal.throwIfAborted()
    return transaction(db, () => {
      meeting(db, id, projectId)
      check(speechPolicy(db, projectId).liveAsrEnabled)
      const changed = db.prepare(`UPDATE audio_segments SET transcription_state='done'
        WHERE meetingId=? AND segmentId=? AND sha256=? AND transcription_state<>'done'`)
        .run(id, segmentId, segment.sha256).changes
      if (!changed) {
        check(db.prepare("SELECT 1 FROM audio_segments WHERE meetingId=? AND segmentId=? AND transcription_state='done'")
          .get(id, segmentId))
        return { segmentId, transcriptionState: 'done' }
      }
      const utterance = insertLine(db, id, projectId, {
        text, segmentId, startMs: Number(segment.startMs), endMs: Number(segment.endMs),
        speakerLabel: segment.track === 'mic' ? '我' : '对方'
      }, false)
      return { segmentId, transcriptionState: 'done', utterance }
    })
  } catch {
    db.prepare(`UPDATE audio_segments SET transcription_state='failed'
      WHERE meetingId=? AND segmentId=? AND transcription_state<>'done'`).run(id, segmentId)
    throw new HostError('ASR_FAILED', '这段录音未能转成文字，原音已保留。', 503)
  }
}
