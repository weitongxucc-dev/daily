import { HostError } from '../errors.ts'
import type { Host } from '../service/host.ts'
import { addCase, createSuite, evalCases, evalRuns, modelEvaluator, runEvalSuite, suites,
  type Evaluator } from '../service/evals.ts'

export function evalRoute(host: Host, method: string, path: string[], data: any, evaluate?: Evaluator) {
  const { db } = host
  const [, projectId,, resource, id, action] = path
  if (resource === 'suites' && path.length === 4) {
    if (method === 'GET') return suites(db, projectId)
    if (method === 'POST') return createSuite(db, projectId, data)
  }
  if (resource === 'suites' && path.length === 6) {
    switch (method + ' ' + action) {
      case 'GET cases': return evalCases(db, projectId, id)
      case 'POST cases': return addCase(db, projectId, id, data)
      case 'GET runs': return evalRuns(db, projectId, id)
      case 'POST run': return runEvalSuite(db, projectId, id, data,
        evaluate ?? modelEvaluator(() => host.modelAdapter({ projectId })))
    }
  }
  throw new HostError('NOT_FOUND', '找不到这项评测。', 404)
}
