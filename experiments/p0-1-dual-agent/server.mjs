import { createInterface } from 'node:readline'
import { Mail } from './mail.mjs'
import { Refusal } from './ledger.mjs'
import { tools } from './tools.mjs'

const [, , path, sessionId] = process.argv
if (!path || !sessionId) throw Error('Expected database path and host-bound session')
const mail = new Mail(path)
mail.session(sessionId)
let phase = 'new'
const error = (code, message) => ({ error: { code, message } })

function dispatch({ method, params, id }) {
  if (method === 'ping') return { result: {} }
  if (method === 'initialize' && phase === 'new' && id !== undefined) {
    if (!params?.protocolVersion || !params.capabilities || !params.clientInfo?.name)
      return error(-32602, 'Invalid initialization')
    phase = 'negotiated'
    return { result: { protocolVersion: '2025-06-18', capabilities: { tools: {} },
      serverInfo: { name: 'daily-mail', version: '1.0.0' } } }
  }
  if (method === 'notifications/initialized' && id === undefined && phase === 'negotiated') {
    phase = 'ready'
    return
  }
  if (id === undefined) return
  if (phase !== 'ready') return error(-32002, 'Initialize first')
  if (method === 'tools/list') return { result: { tools } }
  if (method !== 'tools/call') return error(-32601, 'Unknown method')
  if (!tools.some(t => t.name === params?.name)) return error(-32602, 'Unknown tool')
  try {
    const data = mail.call(sessionId, params.name, params.arguments === undefined ? {} : params.arguments)
    return { result: { content: [{ type: 'text', text: JSON.stringify(data) }] } }
  } catch (failure) {
    if (failure instanceof Refusal)
      return { result: { isError: true, content: [{ type: 'text', text: failure.message }] } }
    console.error('AgentMail failed:', failure.code ?? failure.name)
    return error(-32603, 'AgentMail operation failed')
  }
}

function respond(line) {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return { id: null, ...error(-32700, 'Parse error') }
  }
  const id = request?.id
  if (request?.jsonrpc !== '2.0' || typeof request.method !== 'string' ||
      !(id === undefined || typeof id === 'string' || Number.isSafeInteger(id)))
    return { id: null, ...error(-32600, 'Invalid request') }
  const response = dispatch(request)
  if (id !== undefined) return { id, ...response }
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const reply = respond(line)
  if (reply) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...reply }) + '\n')
}
mail.db.close()
