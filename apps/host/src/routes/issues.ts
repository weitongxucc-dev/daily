import type { DB } from '../db/index.ts'
import { HostError } from '../errors.ts'
import { confirmProblem, createProblem, createScope, problem, problems, scopes } from '../service/issues.ts'

export function issueRoute(db: DB, method: string, path: string[], data: any) {
  const [, projectId,, id, action] = path
  if (path.length === 3) {
    if (method === 'GET') return problems(db, projectId)
    if (method === 'POST') return createProblem(db, projectId, data)
  }
  if (path.length === 4 && method === 'GET') return problem(db, projectId, id)
  if (path.length === 5) {
    switch (method + ' ' + action) {
      case 'POST confirm': return confirmProblem(db, projectId, id, data)
      case 'POST scopes': return createScope(db, projectId, id, data)
      case 'GET scopes': return scopes(db, projectId, id)
    }
  }
  throw new HostError('NOT_FOUND', '找不到这个问题。', 404)
}
