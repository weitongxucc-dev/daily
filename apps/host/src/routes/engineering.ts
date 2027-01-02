import { fields, HostError } from '../errors.ts'
import { inspectDiff, prAction, records, sync } from '../service/engineering.ts'
import type { Host } from '../service/host.ts'

export function engineeringRoute(host: Host, projectId: string, action: string, data: any) {
  switch (action) {
    case 'GET repo/diff': return inspectDiff(host.db, projectId)
    case 'GET issues': return records(host.db, projectId, 'issues')
    case 'GET prs': return records(host.db, projectId, 'prs')
    case 'POST issues/sync':
    case 'POST prs/sync':
      fields(data, [])
      return sync(host, projectId, action === 'POST prs/sync' ? 'prs' : 'issues')
    case 'POST prs/action': return prAction(host, projectId, data)
    default: throw new HostError('NOT_FOUND', '找不到项目记录。', 404)
  }
}
