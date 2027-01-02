import type { DB } from '../db/index.ts'
import { HostError } from '../errors.ts'
import { connectors, proposeConnector, reviewConnector } from '../service/connectors.ts'

export function connectorRoute(db: DB, method: string, path: string[], data: any) {
  const [, projectId,, id, action] = path
  if (path.length === 3) {
    if (method === 'GET') return connectors(db, projectId)
    if (method === 'POST') return proposeConnector(db, projectId, data)
  }
  if (method === 'POST' && path.length === 5 && action === 'review') {
    return reviewConnector(db, projectId, id, data)
  }
  throw new HostError('NOT_FOUND', '找不到这个连接器。', 404)
}
