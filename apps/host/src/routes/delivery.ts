import type { DB } from '../db/index.ts'
import { fields, HostError, required } from '../errors.ts'
import { createDelivery, deliveries } from '../service/delivery-record.ts'
import { updateDelivery } from '../service/delivery.ts'
import { portal } from '../service/portal.ts'
import { ghProbe } from '../service/git-delivery.ts'

export function deliveryRoute(db: DB, method: string, path: string[], query: Record<string,string>, data: any) {
  const [resource, id, action] = path
  if (path.length === 2 && resource === 'engines' && id === 'gh-probe' && method === 'GET') {
    fields(query, [])
    return ghProbe()
  }
  if (path.length === 3 && resource === 'projects' && action === 'deliveries') {
    fields(query, [])
    if (method === 'GET') return deliveries(db, id)
    if (method === 'POST') return createDelivery(db, id, data)
  }
  if (path.length === 3 && resource === 'deliveries') {
    if (method === 'GET' && action === 'portal') {
      fields(query, ['projectId'])
      return portal(db, required(query.projectId), id)
    }
    if (method === 'POST' && ['proofs','clauses','handovers','sign','outcomes','advance'].includes(action)) {
      const { projectId, ...input } = data
      return updateDelivery(db, required(projectId), id, action, input)
    }
  }
  throw new HostError('NOT_FOUND', '找不到请求的内容。', 404)
}
