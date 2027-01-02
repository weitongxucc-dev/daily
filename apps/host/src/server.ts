import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { HostError, check, fields, required } from './errors.ts'
import { approvals, decideApproval, requestApproval } from './service/approvals.ts'
import { confirmPlan, draftPlan, plans, rejectPlan } from './service/fdeer.ts'
import { bindRepo, repoStatus } from './harness/worktree.ts'
import { probe } from './harness/index.ts'
import { type Host } from './service/host.ts'
import { originalMessage, traces } from './service/traces.ts'
import { appendSoul, soulHistory } from './service/identity.ts'
import { growthAssets, patchGrowth, proposals, proposeGrowth, reviewGrowth } from './service/growth.ts'
import { facts, impacts, saveEntity, saveFact, snapshotGraph } from './service/graph.ts'
import { messages, sendMessage } from './service/collab.ts'
import { reviews, submitReview } from './service/review.ts'
import { summarizeEconomics } from './service/economics.ts'
import { createWatcher, evaluateWatcher, watchers } from './service/watcher.ts'
import { renewLease } from './service/scheduler.ts'
import { controlRoom } from './service/home.ts'
import { board, decide } from './service/board.ts'
import { planDependency } from './service/dependencies.ts'
import { EventStreams } from './routes/events.ts'
import { audioRoute } from './routes/audio.ts'
import { meetingRoute } from './routes/meetings.ts'
import { discussionRoute } from './routes/discussions.ts'
import { skillRoute } from './routes/skills.ts'
import { connectorRoute } from './routes/connectors.ts'
import { terminalRoute } from './routes/terminal.ts'
import { engineeringRoute } from './routes/engineering.ts'
import { documentRoute } from './routes/documents.ts'
import { backup } from './service/backup.ts'
import { search } from './service/search.ts'
import { issueRoute } from './routes/issues.ts'
import { evalRoute } from './routes/evals.ts'
import { exportRoute } from './routes/export.ts'
import type { Evaluator } from './service/evals.ts'
import { deliveryRoute } from './routes/delivery.ts'
import type { Reviewer } from './service/copilot.ts'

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

async function route(host: Host, req: IncomingMessage, res: ServerResponse, streams: EventStreams, reviewer?: Reviewer, evaluate?: Evaluator) {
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
  if (path[0] === 'projects' && path[2] === 'deliveries' && path[4] === 'exports') {
    fields(query, [])
    return exportRoute(host.db, req.method!, path, data)
  }
  if (path[0] === 'deliveries' || (path[0] === 'projects' && path[2] === 'deliveries') || pathname === '/engines/gh-probe') {
    return deliveryRoute(host.db, req.method!, path, query, data)
  }
  if (path[0] === 'audio') return audioRoute(host, req.method + ' ' + pathname, query, data)
  if (path[0] === 'meetings') return meetingRoute(host, req.method!, path, query, data, reviewer)
  if (path[0] === 'conversations') return discussionRoute(host, req.method!, path, query, data)
  if (path[0] === 'skills') return skillRoute(host.db, req.method!, path, query, data)
  if (path[0] === 'documents') return documentRoute(host.db, req.method!, path, query, data)
  switch (req.method + ' ' + pathname) {
    case 'GET /search': return search(host.db, { ...query, q: required(query.q) })
    case 'POST /backup/export': return backup(host.db, 'export', data)
    case 'POST /backup/verify': return backup(host.db, 'verify', data)
    case 'GET /events': return streams.open(host, req, res, query)
    case 'GET /health': return { ok: true }
    case 'GET /home/control-room':
      fields(query, ['projectId'])
      return controlRoom(host.db, projectId)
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
  const { db } = host
  if (path[0] === 'bots' && path.length >= 3) {
    const [, id, ...rest] = path
    switch (req.method + ' ' + rest.join('/')) {
      case 'GET soul':
        fields(query, [])
        return soulHistory(db, id)
      case 'POST soul':
        fields(data, ['content', 'updatedBy'])
        return appendSoul(db, id, { content: required(data.content), updatedBy: required(data.updatedBy) })
      case 'POST soul/rollback':
        fields(data, ['version', 'updatedBy'])
        check(typeof data.version === 'number')
        return appendSoul(db, id, { version: data.version, updatedBy: required(data.updatedBy) })
      case 'GET queue':
        fields(query, ['projectId'])
        return host.getBotQueue(id, required(projectId))
      case 'GET growth/proposals':
        fields(query, ['projectId'])
        return proposals(db, id, required(projectId))
      case 'POST growth/proposals': return proposeGrowth(db, id, data)
      case 'GET growth/assets':
        fields(query, ['tags', 'topK'])
        return growthAssets(db, id, query.tags ? query.tags.split(',') : undefined, query.topK === undefined ? undefined : Number(query.topK))
      case 'PATCH growth/assets': return patchGrowth(db, id, data)
    }
  }
  if (req.method === 'POST' && path.length === 4 && path[0] === 'growth' && path[1] === 'proposals'
      && path[3] === 'review') return reviewGrowth(db, path[2], data)
  if (path[0] === 'projects' && path.length >= 3) {
    const [, id, ...rest] = path
    const action = req.method + ' ' + rest.join('/')
    if (action === 'GET graph/snapshot') {
      fields(query, ['validAt', 'recordedAt'])
      const timestamp = (s?: string) => s === undefined ? undefined : Number(required(s))
      return snapshotGraph(db, id, { validAt: timestamp(query.validAt), recordedAt: timestamp(query.recordedAt) })
    }
    fields(query, [])
    if (path[2] === 'problems') return issueRoute(db, req.method!, path, data)
    if (path[2] === 'evals') return evalRoute(host, req.method!, path, data, evaluate)
    if (path[2] === 'connectors') return connectorRoute(db, req.method!, path, data)
    if (path[2] === 'terminals') return terminalRoute(host, req.method!, path, data)
    if (path[2] === 'issues' || path[2] === 'prs' || action === 'GET repo/diff') {
      return engineeringRoute(host, id, action, data)
    }
    switch (action) {
      case 'GET repo': return repoStatus(db, id)
      case 'POST repo': {
        const result = bindRepo(db, id, data)
        host.terminals.recheck()
        return result
      }
      case 'GET approvals': return approvals(db, id)
      case 'POST approvals': return requestApproval(db, id, data)
      case 'GET fdeer/plans': return plans(db, id)
      case 'POST fdeer/plans': {
        const member = db.prepare("SELECT active FROM project_memberships WHERE projectId=? AND botId='fdeer'").get(id)
        const target = member?.active ? { projectId: id, botId: 'fdeer' } : { projectId: id }
        return draftPlan(db, id, data, host.modelAdapter(target))
      }
      case 'GET board': return board(db, id)
      case 'GET messages': return messages(db, id)
      case 'POST messages': {
        const { fromBotId, ...input } = data
        return sendMessage(db, id, fromBotId, input)
      }
      case 'GET reviews': return reviews(db, id)
      case 'POST reviews': return submitReview(db, id, data)
      case 'GET economics': return summarizeEconomics(db, id)
      case 'GET watchers': return watchers(db, id)
      case 'POST watchers': return createWatcher(db, id, data)
      case 'GET facts': return facts(db, id)
      case 'POST facts': return saveFact(db, id, data)
      case 'GET graph/entities': return snapshotGraph(db, id).entities
      case 'POST graph/entities': return saveEntity(db, id, data)
      case 'GET graph/impacts': return impacts(db, id)
    }
  }
  if (req.method === 'POST' && path.length === 4 && path[0] === 'fdeer' && path[1] === 'plans') {
    if (path[3] === 'confirm') return confirmPlan(db, path[2], data)
    if (path[3] === 'reject') return rejectPlan(db, path[2], data)
  }
  if (req.method === 'POST' && path.length === 3) {
    const [resource, id, action] = path
    if (resource === 'approvals' && action === 'decide') return decideApproval(db, id, data)
    if (resource === 'work-items' && action === 'dependencies') return planDependency(db, id, data)
    if (resource === 'work-items' && action === 'decide') return decide(db, id, data)
    const { projectId, ...options } = data
    if (resource === 'work-items' && (action === 'run' || action === 'runs')) {
      fields(data, ['projectId', 'requestId', 'estimates', 'leaseTtlMs', 'workMode', 'approvalId'])
      if (action === 'run') return host.run(projectId, id, options)
      const run = host.startRun(projectId, id, options)
      res.statusCode = 202
      return { runId: run.runId, fencingToken: run.fencingToken }
    }
    if (resource === 'watchers' && action === 'evaluate') return evaluateWatcher(db, projectId, id, options)
    if (resource === 'runs') {
      if (action === 'heartbeat') {
        fields(data, ['projectId','fencingToken','ttlMs'])
        return renewLease(db, id, data.fencingToken, data.ttlMs, required(projectId))
      }
      if (action === 'resume') {
        fields(data, ['projectId', 'requestId', 'estimates', 'leaseTtlMs', 'workMode', 'approvalId'])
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

export async function listen(service: Host, port = 0, host = loopback, reviewer?: Reviewer, evaluate?: Evaluator) {
  if (host !== loopback) throw new HostError('LOCAL_ONLY', '仅允许从本机访问。', 403)
  check(Number.isInteger(port) && port >= 0 && port <= 65535)
  const streams = new EventStreams()
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    try {
      const response = await route(service, req, res, streams, reviewer, evaluate)
      if (!res.headersSent) res.end(JSON.stringify(response))
    } catch (error) {
      if (res.headersSent) return res.destroy()
      const problem = error instanceof HostError ? error :
        new HostError('INTERNAL_ERROR', '操作未能完成，请检查本机存储空间后再试。', 500)
      res.statusCode = problem.status
      res.end(JSON.stringify({ code: problem.code, userMessage: problem.userMessage, details: problem.details }))
    }
  })
  server.listen(port, loopback)
  await once(server, 'listening')
  return Object.assign(server, { closeStreams: () => streams.close() })
}
