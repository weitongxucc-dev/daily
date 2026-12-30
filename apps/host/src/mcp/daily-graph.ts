import { DatabaseSync } from 'node:sqlite'
import { createInterface } from 'node:readline'
import { LATEST_VERSION, project, transaction, version } from '../db/index.ts'
import { check, required } from '../errors.ts'
import { snapshotGraph } from '../service/graph.ts'

// Host-owned binding: node --experimental-strip-types src/mcp/daily-graph.ts <db> <projectId> <botId>
const [, , path, projectId, botId] = process.argv
required(botId)
const reader = new DatabaseSync(required(path), { readOnly: true })
check(version(reader) === LATEST_VERSION)
project(reader, projectId)
const audit = new DatabaseSync(path)
const record = audit.prepare(`INSERT INTO graph_audit_log(projectId,botId,recorded_at,entityId,query,outcome,reason,hits)
  VALUES(?,?,?,?,?,?,?,?)`)
const grant = reader.prepare(`SELECT 1 FROM project_memberships m JOIN bots b USING(botId)
  WHERE projectId=? AND botId=? AND m.active=1 AND b.active=1`)

const field = { type: 'string', minLength: 1, maxLength: 256 }
const tool = {
  name: 'daily_graph', description: '读取当前项目已确认的企业图谱，可按节点或关键词查询。',
  annotations: { readOnlyHint: true },
  inputSchema: { type: 'object', properties: { entityId: field, query: field },
    additionalProperties: false, maxProperties: 1 }
}

type Dict = Record<string, unknown>
function object(value: unknown): value is Dict {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function only(value: unknown, keys: string[]): value is Dict {
  return object(value) && Object.keys(value).every(key => keys.includes(key))
}

function error(code: number, message: string) {
  return { error: { code, message } }
}

function probe(request: Dict) {
  const stack = [request]
  let injected = false
  let entityId: string | null = null, query: string | null = null
  while (stack.length) {
    const current = stack.pop()!
    for (const [key, value] of Object.entries(current)) {
      if (key === 'projectId') injected = true
      if (key === 'entityId' && typeof value === 'string') entityId = value
      if (key === 'query' && typeof value === 'string') query = value
      if (object(value) || Array.isArray(value)) stack.push(value as Dict)
    }
  }
  return { injected, entityId, query }
}

let phase = 'new'
function call(request: Dict, attempt: ReturnType<typeof probe>) {
  const { params } = request
  const { entityId, query } = attempt
  function deny(reason: string) {
    record.run(projectId, botId, Date.now(), entityId, query, 'denied', reason, '[]')
    return error(-32003, '无权执行此查询。')
  }
  if (attempt.injected) return deny('project_override')
  if (phase !== 'ready' || !Object.hasOwn(request, 'id')) return deny('not_ready')
  if (!only(request, ['jsonrpc','id','method','params']) || !only(params, ['name','arguments'])
      || params.name !== tool.name) return deny('invalid_request')
  const args = params.arguments === undefined ? {} : params.arguments
  if (!only(args, ['entityId', 'query']) || Object.keys(args).length > 1 ||
      Object.values(args).some(v => typeof v !== 'string' || !v.trim() || v.includes('\0') || v.length > 256)) {
    return deny('invalid_arguments')
  }
  if (!grant.get(projectId, botId)) return deny('unauthorized')
  const { entities, edges } = snapshotGraph(reader, projectId, {}, true)
  const nodes = entities.filter(row => (!entityId || row.entityId === entityId) &&
    (!query || String(row.name).includes(query) || String(row.description).includes(query)))
    .map(({ entityId, name, kind, description, status, evidence_refs }) => ({
      entityId, name, kind, description, status, evidenceRefs: evidence_refs,
      links: edges.filter(e => e.toEntityId && (e.fromEntityId === entityId || e.toEntityId === entityId))
        .map(({ edgeId, fromEntityId, toEntityId, relation, status, evidence_refs }) =>
          ({ edgeId, fromEntityId, toEntityId, relation, status, evidenceRefs: evidence_refs }))
    }))
  if (entityId && !nodes.length) return deny('inaccessible_id')
  const hits = nodes.map(({ entityId, evidenceRefs }) => ({ entityId, evidenceRefs }))
  record.run(projectId, botId, Date.now(), entityId, query, 'allowed', null, JSON.stringify(hits))
  return { result: { content: [{ type: 'text', text: JSON.stringify(nodes) }], structuredContent: { nodes } } }
}

function dispatch(request: Dict) {
  const attempt = probe(request)
  if (request.method === 'tools/call' || attempt.injected) {
    // Serialize membership checks with revocations. No successful response before durable audit.
    return transaction(audit, () => call(request, attempt))
  }
  if (request.method === 'ping') return { result: {} }
  if (request.method === 'initialize' && phase === 'new' && 'id' in request) {
    phase = 'starting'
    return { result: { protocolVersion: '2025-06-18', capabilities: { tools: {} },
      serverInfo: { name: tool.name, version: '1.0.0' } } }
  }
  if (request.method === 'notifications/initialized' && phase === 'starting' && !('id' in request)) {
    phase = 'ready'
    return
  }
  if (request.method === 'tools/list' && phase === 'ready') return { result: { tools: [tool] } }
  return error(-32601, '请求的方法不可用。')
}

function send(id: unknown, body: unknown) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...(body as Dict) }) + '\n')
}

try {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let request: unknown
    try {
      request = JSON.parse(line)
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err
      send(null, error(-32700, '消息格式有误。'))
      continue
    }
    if (!object(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string' ||
        ('id' in request && !Number.isSafeInteger(request.id) && typeof request.id !== 'string')) {
      send(null, error(-32600, '请求格式有误。'))
      continue
    }
    try {
      const response = dispatch(request)
      if ('id' in request) send(request.id, response)
    } catch (err) {
      console.error('Graph or audit unavailable', err instanceof Error ? err.name : 'unknown')
      if ('id' in request) send(request.id, error(-32603, '暂时无法完成查询。'))
    }
  }
} finally {
  reader.close()
  audit.close()
}
