import type { Host } from '../service/host.ts'
import { check, fields, HostError, required } from '../errors.ts'
import { addUtterance, archiveMeeting, deleteMeeting, editUtterance, meetings, openMeeting,
  patchMeeting, promoteAction, saveSegment } from '../service/meeting.ts'
import { createModelReviewer, reviewBatch, type Reviewer } from '../service/copilot.ts'

export async function meetingRoute(host: Host, method: string, path: string[], query: Record<string,string>,
  data: any, reviewer?: Reviewer) {
  const { audio, db } = host
  const [, id, action, uid] = path
  // A configured recorder owns starts and resumes. External audio producers retain the segment API.
  if (data.status === 'recording' && (audio.options.captureBinary || data.capture === true)) {
    const { capture, ...input } = data
    check(capture === undefined || capture === true)
    if (path.length === 1 && method === 'POST') {
      fields(input, ['projectId','title','mode','status','note','utterance'])
      return audio.start(input)
    }
    if (path.length === 2 && method === 'PATCH') {
      fields(input, ['projectId','title','mode','status'])
      return audio.start(input, required(id))
    }
  }
  if (path.length === 1) {
    if (method === 'GET') {
      fields(query, ['projectId','meetingId','segmentId'])
      return meetings(db, query.projectId ?? null, query.meetingId, query.segmentId)
    }
    if (method === 'POST') return openMeeting(db, data)
  }
  if (path.length === 2) {
    if (method === 'PATCH') {
      if (data.status === 'paused' || data.status === 'disconnected') {
        fields(data, ['projectId','title','mode','status'])
        await audio.stop(required(id), data.projectId)
      }
      return patchMeeting(db, id, data)
    }
    if (method === 'DELETE') {
      fields(data, ['projectId','confirmed'])
      if (data.confirmed === true) await audio.stop(required(id), data.projectId)
      return deleteMeeting(db, id, data)
    }
  }
  if (path.length === 3 && method === 'POST') {
    switch (action) {
      case 'transcribe': return audio.transcribe(id, data)
      case 'segments': return saveSegment(db, id, data)
      case 'utterances': return addUtterance(db, id, data)
      case 'review-batch': {
        const target = data.projectId === null ? {} : { projectId: data.projectId, botId: data.botId }
        return reviewBatch(db, id, data, reviewer ?? createModelReviewer(host.modelAdapter(target)))
      }
      case 'actions': return promoteAction(db, id, data)
      case 'archive':
        fields(data, ['projectId','targetProjectId','summary'])
        required(data.summary, '请填写会议纪要。')
        await audio.stop(required(id), data.projectId)
        return archiveMeeting(db, id, data)
    }
  }
  if (path.length === 4 && method === 'PATCH' && action === 'utterances') {
    return editUtterance(db, id, uid, data)
  }
  throw new HostError('NOT_FOUND', '找不到请求的内容。', 404)
}
