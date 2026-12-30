import { fields, HostError } from '../errors.ts'
import { audioModels } from '../audio/asr.ts'
import { putPolicy, speechPolicy } from '../audio/policy.ts'
import type { Host } from '../service/host.ts'

export async function audioRoute(host: Host, action: string, query: Record<string,string>, data: any) {
  fields(query, action === 'GET /audio/policy' ? ['projectId'] : [])
  switch (action) {
    case 'GET /audio/preflight': return host.audio.preflight()
    case 'GET /audio/models': return audioModels(host.audio.options)
    case 'GET /audio/policy': return speechPolicy(host.db, query.projectId)
    case 'PUT /audio/policy': {
      const policy = putPolicy(host.db, data)
      await host.audio.enforcePolicy()
      return policy
    }
  }
  throw new HostError('NOT_FOUND', '找不到请求的内容。', 404)
}
