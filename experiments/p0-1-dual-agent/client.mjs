import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'

export async function client(t, path, session) {
  const child = spawn(process.execPath, ['server.mjs', path, session],
    { cwd: import.meta.dirname, stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const exited = once(child, 'exit')
  t.after(async () => {
    child.stdin.end()
    assert.deepEqual(await exited, [0, null])
  })
  let seq = 0
  const send = frame => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...frame }) + '\n')
  async function rpc(method, params = {}) {
    send({ id: ++seq, method, params })
    const frame = JSON.parse((await lines.next()).value)
    assert.equal(frame.jsonrpc, '2.0')
    assert.equal(frame.id, seq)
    return frame
  }
  assert.equal((await rpc('tools/list')).error.code, -32002)
  const hello = await rpc('initialize', {
    protocolVersion: '2025-06-18', clientInfo: { name: 'daily-test', version: '1' }, capabilities: {}
  })
  assert.equal(hello.result.protocolVersion, '2025-06-18')
  send({ method: 'notifications/initialized' })
  const { tools } = (await rpc('tools/list')).result
  assert.deepEqual(tools.map(t => t.name), ['daily.ask_peer', 'daily.read_inbox', 'daily.reply',
    'daily.get_evidence', 'daily.submit_artifact', 'daily.request_review'])
  assert.ok(tools.every(t => t.inputSchema.type === 'object' && !t.inputSchema.additionalProperties))
  async function call(tool, args = {}) {
    const { result, error } = await rpc('tools/call', { name: 'daily.' + tool, arguments: args })
    if (error) throw Error(error.message)
    const text = result.content[0].text
    if (result.isError) throw Error(text)
    return JSON.parse(text)
  }
  return { rpc, call }
}
