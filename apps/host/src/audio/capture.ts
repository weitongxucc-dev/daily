import type { DB } from '../db/index.ts'
import { check, fields, HostError, required } from '../errors.ts'
import { runChild } from '../harness/process.ts'
import { meeting, openMeeting, patchMeeting, saveSegment, type Scope } from '../service/meeting.ts'
import type { AsrOptions } from './asr.ts'
import { requireCapture, speechPolicy } from './policy.ts'
import { localEnv, probeAudio } from './probe.ts'
import { transcribeSegment, type SegmentRef } from './transcribe.ts'

export type AudioOptions = AsrOptions & {
  probeBinary?: string, captureBinary?: string, killGraceMs?: number, startupMs?: number
}

type AudioCaptureSession = Scope & {
  id?: string, target?: string, controller: AbortController, done: Promise<void>, failed?: boolean
}

function stopped() {
  return new HostError('CAPTURE_FAILED', '录音中断，请检查设备、录音权限和剩余空间。', 503)
}

// One device session at a time. Never interleave two customers' microphone data.
export class CaptureManager {
  private db: DB
  readonly options: AudioOptions
  private session?: AudioCaptureSession
  private closing = new AbortController()
  private probes = new Set<ReturnType<typeof probeAudio>>()
  private queue = Promise.resolve()
  private running?: Scope & { controller: AbortController }

  constructor(db: DB, options: AudioOptions = {}) {
    this.db = db
    this.options = options
  }

  async preflight() {
    const probe = probeAudio(this.options.probeBinary, this.closing.signal)
    this.probes.add(probe)
    try {
      return await probe
    } finally {
      this.probes.delete(probe)
    }
  }

  transcribe(id: string, input: SegmentRef) {
    check(!this.closing.signal.aborted)
    meeting(this.db, id, input.projectId)
    const job = this.queue.then(async () => {
      if (this.closing.signal.aborted) throw stopped()
      const controller = new AbortController()
      this.running = { controller, projectId: input.projectId }
      try {
        return await transcribeSegment(this.db, id, input, this.options, controller.signal)
      } finally {
        this.running = undefined
      }
    })
    // The caller receives the original failure. Keep the queue available for later segments.
    this.queue = job.then(() => undefined, () => undefined)
    return job
  }

  async enforcePolicy() {
    const enabled = (scope: Scope) => speechPolicy(this.db, scope.projectId)
    if (this.running && !enabled(this.running).liveAsrEnabled) this.running.controller.abort()
    if (this.session && !enabled(this.session).captureEnabled) await this.stop()
  }

  async start(input: Parameters<typeof openMeeting>[1], existingId?: string) {
    const { db, options } = this
    const { projectId = null } = input
    check(input.status === 'recording' && !this.closing.signal.aborted)
    if (existingId) {
      check(input.projectId !== undefined)
      meeting(db, existingId, projectId)
    }
    if (input.title !== undefined) required(input.title)
    if (input.mode !== undefined) check(input.mode === 'batch' || input.mode === 'mention_only')
    if (input.note !== undefined) required(input.note)
    if (input.utterance !== undefined) required(input.utterance?.text)
    requireCapture(db, projectId)
    if (this.session) throw new HostError('CAPTURE_BUSY', '请先结束当前录音。', 409)
    if (!options.captureBinary) throw stopped()
    const offset = existingId ? Number(db.prepare('SELECT max(endMs) AS last FROM audio_segments WHERE meetingId=?')
      .get(existingId)!.last ?? 0) : 0
    const ready = Promise.withResolvers<Record<string,unknown>>()
    const controller = new AbortController()
    const session: AudioCaptureSession = { projectId, target: existingId, controller, done: Promise.resolve() }
    this.session = session
    const timer = setTimeout(() => controller.abort(), options.startupMs ?? 20000)
    const onLine = (line: string) => {
      const data = JSON.parse(line)
      if (!session.id) {
        check(!controller.signal.aborted)
        requireCapture(db, projectId)
        if (data.ready !== true) required(data.sha256)
        const row = existingId ? patchMeeting(db, existingId, { ...input, status: 'recording' }) : openMeeting(db, input)
        session.id = required(row.meetingId)
        clearTimeout(timer)
        ready.resolve(row)
        if (data.ready === true) return false
      }
      fields(data, ['track','startMs','endMs','audioBase64','sha256'])
      check(typeof data.startMs === 'number' && data.startMs >= 0 && typeof data.endMs === 'number')
      check(data.track === 'mic' || data.track === 'system')
      const policy = speechPolicy(db, projectId)
      if (!policy.captureEnabled) {
        controller.abort()
        return false
      }
      const segment = saveSegment(db, session.id, { projectId, track: data.track,
        audioBase64: required(data.audioBase64), sha256: required(data.sha256),
        startMs: data.startMs + offset, endMs: data.endMs + offset })
      if (policy.liveAsrEnabled && !this.closing.signal.aborted) {
        void this.transcribe(session.id, { projectId, segmentId: String(segment.segmentId) })
          .catch(() => console.error('一段录音未能转成文字，请查看会议记录。'))
      }
      return false
    }
    session.done = runChild(controller.signal, {
      executable: options.captureBinary, args: ['--capture'], env: localEnv, cwd: '/', rpc: false, input: '',
      continuous: true, killGraceMs: options.killGraceMs ?? 1500, onLine
    }).catch(() => {
      session.failed = true
    }).finally(() => {
      clearTimeout(timer)
      this.session = undefined
      ready.reject(stopped())
      if (!session.id) return
      if (!controller.signal.aborted || session.failed) console.error('录音意外中断，请检查会议记录。')
      patchMeeting(db, session.id, { projectId, status: 'disconnected' })
    })
    // Also surface a failed pause when the device disconnects without a waiting HTTP caller.
    void session.done.catch(() => console.error('无法保存录音暂停状态。'))
    return ready.promise
  }

  async stop(id?: string, projectId?: string | null) {
    const session = this.session
    if (!session || (id !== undefined && ((session.id ?? session.target) !== id || projectId !== session.projectId))) return
    session.controller.abort()
    await session.done
    if (session.failed) throw stopped()
  }

  async shutdown() {
    this.closing.abort()
    this.running?.controller.abort()
    try {
      await this.stop()
    } finally {
      await Promise.all([this.queue, ...this.probes])
    }
  }
}
