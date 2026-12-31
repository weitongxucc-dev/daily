import type { DB } from '../db/index.ts'
import { fields, HostError } from '../errors.ts'
import { copySanitizedExcerptToProject, createDocument, documents } from '../service/documents.ts'

export function documentRoute(db: DB, method: string, path: string[], query: Record<string,string>, data: any) {
  if (method === 'GET' && path.length <= 2) {
    fields(query, ['scope','projectId'])
    const { scope, projectId } = query
    if (scope === 'personal' || scope === 'project') return documents(db, { scope, projectId }, path[1])
    throw new HostError('INVALID_INPUT', '请选择项目资料或个人资料库。')
  }
  if (method === 'POST' && path.length === 1) return createDocument(db, data)
  if (method === 'POST' && path.length === 3 && path[2] === 'copy-excerpt') {
    return copySanitizedExcerptToProject(db, path[1], data)
  }
  throw new HostError('NOT_FOUND', '找不到这份资料。', 404)
}
