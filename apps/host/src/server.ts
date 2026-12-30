import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { HostError, check, fields, required } from './errors.ts'
import { probe } from './harness/index.ts'
import { type Host } from './service/host.ts'
import { originalMessage, traces } from './service/traces.ts'

const loopback = '127.0.0.1'

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > 1024 * 1024) throw new HostError('TOO_LARGE', '内容太长，请分次提交。', 413)
    chunks.push(chunk)
  }
  if (!bytes) return {}
  check(req.headers['content-type']?.split(';')[0].trim() === 'application/json')
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString())
    check(value && typeof value === 'object' && !Array.isArray(value))
    return value
  } catch (error) {
    if (error instanceof SyntaxError) throw new HostError('INVALID_JSON', '无法读取提交的内容，请检查后再试。')
    throw error
  }
}

async function route(host: Host, req: IncomingMessage, res: ServerResponse) {
  const authority = loopback + ':' + req.socket.localPort
  if (req.headers.host !== authority || (req.headers.origin && req.headers.origin !== 'http://' + authority)) {
    throw new HostError('LOCAL_ONLY', '仅允许从本机访问。', 403)
  }
  const { pathname, searchParams } = new URL(req.url!, 'http://' + authority)
  const path = pathname.split('/').slice(1)
  const query = Object.fromEntries(searchParams)
  check(searchParams.size === Object.keys(query).length)
  if (req.method !== 'GET') check(!searchParams.size)
  const data = req.method === 'GET' ? {} : await body(req)
  const projectId = query.projectId
  switch (req.method + ' ' + pathname) {
    case 'GET /health': return { ok: true }
    case 'GET /projects': return host.projects()
    case 'POST /projects':
      fields(data, ['name'])
      return host.createProject(required(data.name))
    case 'GET /bots':
      fields(query, ['projectId'])
      return host.bots(projectId)
    case 'POST /bots':
      fields(data, ['name'])
      return host.createBot(required(data.name))
    case 'PATCH /bots': {
      const { botId, ...patch } = data
      return host.patchBot(botId, patch)
    }
    case 'GET /settings': return host.settings(query)
    case 'PATCH /settings': {
      const { target, action, changes } = data
      fields(data, ['target', 'action', 'changes'])
      return host.configure(target, action, changes)
    }
    case 'POST /settings/snapshot': {
      const { action, projectId, snapshot } = data
      fields(data, ['action', 'projectId', 'snapshot'])
      if (action === 'export') return host.snapshot(projectId)
      if (action === 'diff') return host.diff(projectId, snapshot)
      if (action === 'restore') return host.restore(projectId, snapshot)
      throw new HostError('INVALID_ACTION', '请选择备份、比较或恢复设置。')
    }
    case 'GET /work-items':
      fields(query, ['projectId', 'itemId', 'q'])
      if (query.q !== undefined) {
        check(query.itemId === undefined)
        return host.searchItems(projectId, query.q)
      }
      return host.items(projectId, query.itemId)
    case 'POST /work-items': {
      const { projectId, title, executorMode, botId } = data
      fields(data, ['projectId', 'title', 'executorMode', 'botId'])
      return host.createItem(projectId, title, executorMode, botId)
    }
    case 'POST /host/recover':
      fields(data, [])
      return host.recoverOnStartup()
    case 'GET /tool-attempts':
      fields(query, ['projectId', 'status'])
      return host.toolAttempts(required(projectId, '请先选择项目。'), query.status)
    case 'GET /engines/probe': return probe()
  }
  if (req.method === 'POST' && path.length === 3) {
    const [resource, id, action] = path
    const { projectId, ...options } = data
    if (resource === 'work-items' && (action === 'run' || action === 'runs')) {
      fields(data, ['projectId', 'requestId', 'estimates'])
      if (action === 'run') return host.run(projectId, id, options)
      const run = host.startRun(projectId, id, options)
      res.statusCode = 202
      return { runId: run.runId, fencingToken: run.fencingToken }
    }
    if (resource === 'runs') {
      if (action === 'resume') {
        fields(data, ['projectId', 'requestId', 'estimates'])
        const run = host.resumeRun(projectId, id, options)
        res.statusCode = 202
        return { runId: run.runId, fencingToken: run.fencingToken }
      }
      fields(data, ['projectId'])
      if (action === 'pause') return host.pauseRun(projectId, id)
      if (action === 'cancel') return host.cancel(projectId, id)
    }
    if (resource === 'tool-attempts' && action === 'reconcile') {
      fields(data, ['projectId', 'decision', 'reconciledBy', 'note', 'receiptRef'])
      return host.reconcileToolAttempt(projectId, id, options)
    }
  }
  if (req.method === 'GET' && path.length === 2 && path[0] === 'traces') {
    fields(query, ['projectId', 'messageId'])
    if (searchParams.has('messageId')) return originalMessage(host.db, projectId, path[1], query.messageId)
    return traces(host.db, projectId, path[1])
  }
  throw new HostError('NOT_FOUND', '找不到请求的内容。', 404)
}

export async function listen(service: Host, port = 0, host = loopback) {
  if (host !== loopback) throw new HostError('LOCAL_ONLY', '仅允许从本机访问。', 403)
  check(Number.isInteger(port) && port >= 0 && port <= 65535)
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    try {
      const response = await route(service, req, res)
      res.end(JSON.stringify(response))
    } catch (error) {
      const problem = error instanceof HostError ? error :
        new HostError('INTERNAL_ERROR', '操作未能完成，请检查本机存储空间后再试。', 500)
      res.statusCode = problem.status
      res.end(JSON.stringify({ code: problem.code, userMessage: problem.userMessage, details: problem.details }))
    }
  })
  server.listen(port, loopback)
  await once(server, 'listening')
  return server
}
