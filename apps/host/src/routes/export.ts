import type { DB } from '../db/index.ts'
import { fields, HostError } from '../errors.ts'
import { createExport, listExports, verifyExport } from '../service/export.ts'

export function exportRoute(db: DB, method: string, path: string[], data: any) {
  const [, projectId,, id,, exportId, action] = path
  if (path.length === 5) {
    if (method === 'GET') return listExports(db, projectId, id)
    if (method === 'POST') return createExport(db, projectId, id, data)
  }
  if (method === 'POST' && path.length === 7 && action === 'verify') {
    fields(data, [])
    return verifyExport(db, projectId, id, exportId)
  }
  throw new HostError('NOT_FOUND', '找不到这次导出。', 404)
}
