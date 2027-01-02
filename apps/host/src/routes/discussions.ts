import type { Host } from '../service/host.ts'
import { fields, HostError, required } from '../errors.ts'
import { blindPacket, conversations, freezeDiscussion, openConversation, postMessage, promoteDiscussion,
  promoteTask, resolveDissent, submitBlindReview, updateDiscussion, updateDraftBlock } from '../service/discussions.ts'

export function discussionRoute(host: Host, method: string, path: string[], query: Record<string,string>, data: any) {
  const { db } = host
  const [, id, action] = path
  if (method === 'GET' && path.length <= 2) {
    fields(query, ['projectId'])
    return conversations(db, query.projectId ?? null, id)
  }
  if (method === 'POST' && path.length === 1) return openConversation(db, data)
  if (method === 'PATCH' && path.length === 2) return updateDiscussion(db, id, data)
  if (method === 'POST' && path.length === 5 && action === 'dissents' && path[4] === 'resolve') {
    return resolveDissent(db, id, path[3], data)
  }
  if (path.length === 3) {
    switch (method + ' ' + action) {
      case 'POST messages': return postMessage(db, id, data)
      case 'POST promote-discussion': return promoteDiscussion(db, id, data)
      case 'POST promote-task': return promoteTask(host, id, data)
      case 'PATCH draft': return updateDraftBlock(db, id, data)
      case 'GET blind-review':
        fields(query, ['projectId','reviewerBotId'])
        return blindPacket(db, id, required(query.projectId), required(query.reviewerBotId))
      case 'POST blind-review': return submitBlindReview(db, id, data)
      case 'POST freeze': return freezeDiscussion(db, id, data)
    }
  }
  throw new HostError('NOT_FOUND', '找不到这段会话。', 404)
}
