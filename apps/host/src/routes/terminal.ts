import { fields, HostError } from '../errors.ts'
import type { Host } from '../service/host.ts'

export function terminalRoute(host: Host, method: string, path: string[], data: any) {
  const [, projectId,, id, action] = path
  if (method === 'POST' && path.length === 3) return host.terminals.start(projectId, data)
  if (method === 'GET' && path.length === 4) return host.terminals.read(projectId, id)
  if (method === 'POST' && path.length === 5 && action === 'stop') {
    fields(data, [])
    return host.terminals.stop(projectId, id)
  }
  throw new HostError('NOT_FOUND', '找不到这次运行。', 404)
}
