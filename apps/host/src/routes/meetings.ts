import type { DB } from '../db/index.ts'
import { fields, HostError } from '../errors.ts'
import { addUtterance, archiveMeeting, deleteMeeting, editUtterance, meetings, openMeeting,
  patchMeeting, promoteAction, saveSegment } from '../service/meeting.ts'
import { reviewBatch, type Reviewer } from '../service/copilot.ts'

export function meetingRoute(db: DB, method: string, path: string[], query: Record<string,string>,
  data: any, reviewer?: Reviewer) {
  const [, id, action, uid] = path
  if (path.length === 1) {
    if (method === 'GET') {
      fields(query, ['projectId','meetingId','segmentId'])
      return meetings(db, query.projectId ?? null, query.meetingId, query.segmentId)
    }
    if (method === 'POST') return openMeeting(db, data)
  }
  if (path.length === 2) {
    if (method === 'PATCH') return patchMeeting(db, id, data)
    if (method === 'DELETE') return deleteMeeting(db, id, data)
  }
  if (path.length === 3 && method === 'POST') {
    switch (action) {
      case 'segments': return saveSegment(db, id, data)
      case 'utterances': return addUtterance(db, id, data)
      case 'review-batch': return reviewBatch(db, id, data, reviewer)
      case 'actions': return promoteAction(db, id, data)
      case 'archive': return archiveMeeting(db, id, data)
    }
  }
  if (path.length === 4 && method === 'PATCH' && action === 'utterances') {
    return editUtterance(db, id, uid, data)
  }
  throw new HostError('NOT_FOUND', '找不到请求的内容。', 404)
}
