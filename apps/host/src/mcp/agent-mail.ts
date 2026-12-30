import { DatabaseSync } from 'node:sqlite'
import { LATEST_VERSION, project, transaction, version } from '../db/index.ts'
import { check, fields, HostError, required } from '../errors.ts'
import { auditDenial, messages, sendMessage } from '../service/collab.ts'
import { type Dict, error, serve } from './stdio.ts'

// node --experimental-strip-types src/mcp/agent-mail.ts <db> <projectId> <botId>
const [, , path, projectId, botId] = process.argv
required(botId)
const reader = new DatabaseSync(required(path), { readOnly: true })
try {
  reader.exec('PRAGMA busy_timeout=5000')
  check(version(reader) === LATEST_VERSION)
  project(reader, projectId)
} finally {
  reader.close()
}
const db = new DatabaseSync(path)
db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON')
const text = { type: 'string', minLength: 1 }
function tool(name: string, description: string, properties: Dict, required = Object.keys(properties)) {
  return { name, description, inputSchema: { type: 'object', additionalProperties: false, required, properties } }
}
const tools = [
  tool('daily.ask_peer', '向同项目助手提问。', { runId: text, toBotId: text, content: text }),
  tool('daily.reply', '回复问题或仅同步进度。', { parentId: text, content: text,
    kind: { type: 'string', enum: ['reply','status_only'] }, evidenceRefs: { type: 'array', items: text } },
    ['parentId','content','kind']),
  tool('daily.read_inbox', '读取自己的互问记录。', {})
]

let phase = 'new'
function call(request: Dict) {
  let delegated = false
  try {
    fields(request, ['jsonrpc','method','id','params'])
    check('id' in request && phase === 'ready')
    const { params } = request
    fields(params, ['name','arguments'])
    const spec = tools.find(t => t.name === params.name)
    check(spec)
    const args = params.arguments === undefined ? {} : params.arguments
    fields(args, Object.keys(spec.inputSchema.properties))
    let result
    if (params.name === 'daily.read_inbox') {
      result = { messages: transaction(db, () => messages(db, projectId, botId), 'read') }
    } else {
      if (params.name === 'daily.reply') check(args.kind === 'reply' || args.kind === 'status_only')
      const input = params.name === 'daily.ask_peer'
        ? { kind: 'ask' as const, runId: required(args.runId), toBotId: required(args.toBotId), content: required(args.content) }
        : { kind: args.kind as 'reply' | 'status_only', parentId: required(args.parentId),
          content: required(args.content), evidenceRefs: args.evidenceRefs as string[] | undefined }
      delegated = true
      result = sendMessage(db, projectId, botId, input)
    }
    return { result: { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result } }
  } catch (err) {
    if (!(err instanceof HostError)) throw err
    if (!delegated) auditDenial(db, projectId, botId, err.code)
    return error(-32003, err.userMessage)
  }
}

function dispatch(request: Dict) {
  if (request.method === 'tools/call') return call(request)
  if (request.method === 'ping') return { result: {} }
  if (request.method === 'initialize' && phase === 'new' && 'id' in request) {
    phase = 'starting'
    return { result: { protocolVersion: '2025-06-18', capabilities: { tools: {} },
      serverInfo: { name: 'agent-mail', version: '1.0.0' } } }
  }
  if (request.method === 'notifications/initialized' && phase === 'starting' && !('id' in request)) {
    phase = 'ready'
    return
  }
  if (request.method === 'tools/list' && phase === 'ready') return { result: { tools } }
  return error(-32601, '请求的方法不可用。')
}

try {
  await serve(dispatch)
} finally {
  db.close()
}
