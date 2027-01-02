import type { DB } from '../db/index.ts'
import { fields, HostError, required } from '../errors.ts'
import { importSkill, loadSkill, proposeSkill, reviewSkill, skillFeedback, skillIndex, skills } from '../service/skills.ts'

export function skillRoute(db: DB, method: string, path: string[], query: Record<string,string>, data: any) {
  const [, id, action] = path
  if (method === 'GET' && path.length === 3 && id === 'load') {
    fields(query, ['projectId'])
    let name: string
    try { name = decodeURIComponent(action) }
    catch { throw new HostError('INVALID_INPUT', '请检查技能名称。') }
    return loadSkill(db, required(query.projectId), name)
  }
  if (method === 'GET' && path.length <= 2) {
    fields(query, ['projectId'])
    if (id === 'index') return skillIndex(db, required(query.projectId))
    return skills(db, query.projectId, id)
  }
  if (method === 'POST') {
    if (path.length === 1) return proposeSkill(db, data)
    if (path.length === 2 && id === 'import') return importSkill(db, data)
    if (path.length === 2 && id === 'feedback') return skillFeedback(db, data)
    if (path.length === 3 && action === 'review') return reviewSkill(db, id, data)
  }
  throw new HostError('NOT_FOUND', '找不到这项技能。', 404)
}
