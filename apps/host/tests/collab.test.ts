import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { messages, sendMessage } from '../src/service/collab.ts'
import { saveFact } from '../src/service/graph.ts'
import { traces } from '../src/service/traces.ts'
import { fixture, Pending } from './fixture.ts'

function setup(t: TestContext) {
  const adapter = new Pending()
  const f = fixture(t, adapter)
  const { db, host, projectId, itemId } = f
  for (const id of ['zhiwei','xingzhi','ziyan']) {
    host.patchBot(id, { active: true })
    host.patchBot(id, { projectId, member: true })
  }
  const { runId, assignmentId } = host.startRun(projectId, itemId)
  const ask = (from: string, toBotId: string) =>
    sendMessage(db, projectId, from, { kind: 'ask', runId, toBotId, content: '请核实' })
  return { ...f, ask, runId, assignmentId, adapter }
}

test('two hop round trip inherits assignment, status is silent, unanchored response stays unverified in E4', t => {
  const { db, botId, projectId, ask, runId, assignmentId, other, host, adapter } = setup(t)
  const first = ask(botId, 'zhiwei')
  const second = ask('zhiwei', 'xingzhi')
  const parentId = String(second.messageId)
  const reply = { kind: 'reply' as const, parentId, content: '已查' }
  assert.equal(second.hopCount, 2)
  assert.equal(second.parentId, first.messageId)
  assert.throws(() => sendMessage(db, projectId, 'ziyan', reply))
  assert.throws(() => sendMessage(db, other, 'xingzhi', reply))
  const silent = sendMessage(db, projectId, 'xingzhi', { ...reply, kind: 'status_only' })
  assert.equal(silent.wake, false)
  assert.equal(messages(db, projectId)[1].status, 'sent')
  assert.throws(() => sendMessage(db, projectId, 'xingzhi', { ...reply, evidenceRefs: ['未知'] }))
  const note = sendMessage(db, projectId, 'xingzhi', { ...reply, evidenceRefs: [] })
  assert.equal(note.wake, true)
  assert.equal(note.evidenceGrade, 'unverified_peer_note')
  assert.throws(() => sendMessage(db, projectId, 'xingzhi', reply))
  saveFact(db, projectId, { section: 'basics', actor: 'human', confirmationTier: 'raw_record',
    content: '原文', provenanceRefs: ['依据'] })
  const last = sendMessage(db, projectId, 'zhiwei', { ...reply, parentId: String(first.messageId), evidenceRefs: ['依据'] })
  assert.equal(last.evidenceGrade, 'anchored')
  assert.equal(last.toBotId, botId)
  const history = messages(db, projectId)
  const spans = traces(db, projectId, runId).spans.filter(s => s.role === 'peer')
  assert.equal(spans.length, 5)
  assert.deepEqual(history.map(m => m.traceId), spans.map(s => s.id))
  assert.ok(history.every(m => m.originRef === assignmentId && m.threadId === first.messageId))
  assert.equal(db.prepare('SELECT 1 FROM graph_entities').get(), undefined)
  assert.equal(db.prepare('SELECT 1 FROM tool_attempts').get(), undefined)
  assert.deepEqual(messages(db, projectId, 'ziyan'), [])
  host.cancel(projectId, runId)
  adapter.release()
})

for (const [to, code] of [['ziyan','HOP_LIMIT'],['fdeer','DEADLOCK']]) {
  test('long chain stops, escalates the whole thread and cannot restart ' + code, t => {
    const { db, projectId, ask, host, runId, adapter } = setup(t)
    ask('fdeer','zhiwei')
    ask('zhiwei','xingzhi')
    assert.throws(() => ask('xingzhi', to), { code })
    assert.deepEqual(messages(db, projectId).map(m => m.status), ['escalated','escalated'])
    assert.throws(() => ask('xingzhi','ziyan'))
    assert.throws(() => ask('fdeer','zhiwei'))
    assert.equal(db.prepare('SELECT reason FROM mail_audit_log ORDER BY auditId').get()!.reason, code)
    host.cancel(projectId, runId)
    adapter.release()
  })
}

test('reverse wait blocked across runs, refusal audit survives, trace write failure rolls back', t => {
  const { db, host, projectId, ask, runId, adapter } = setup(t)
  const item = host.createItem(projectId, '并行', 'single_bot', 'zhiwei')
  const second = host.startRun(projectId, item.itemId)
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON trace_spans BEGIN SELECT RAISE(ABORT,'disk'); END")
  assert.throws(() => ask('fdeer','zhiwei'), /disk/)
  db.exec('DROP TRIGGER stop')
  assert.equal(db.prepare('SELECT count(*) n FROM work_steps').get()!.n, 2)
  ask('fdeer','zhiwei')
  assert.throws(() => sendMessage(db, projectId, 'zhiwei',
    { kind: 'ask', toBotId: 'fdeer', runId: second.runId, content: '请等我' }), { code: 'DEADLOCK' })
  assert.throws(() => sendMessage(db, projectId, 'zhiwei',
    { kind: 'ask', toBotId: 'ziyan', runId: second.runId, content: '换个委托继续' }), { code: 'PROJECT_SCOPE' })
  assert.throws(() => ask('zhiwei','fdeer'), { code: 'DEADLOCK' })
  assert.equal(messages(db, projectId)[0].status, 'escalated')
  host.cancel(projectId, runId)
  host.cancel(projectId, second.runId)
  adapter.release()
})

test('escalation prevents an adapter from returning a successful result without resolution', async t => {
  const { db, projectId, ask, adapter, runId } = setup(t)
  ask('fdeer','zhiwei')
  assert.throws(() => ask('zhiwei','fdeer'), { code: 'DEADLOCK' })
  adapter.release()
  await new Promise<void>(resolve => setImmediate(resolve))
  assert.equal(traces(db, projectId, runId).run.status, 'paused')
  assert.deepEqual(traces(db, projectId, runId).artifacts, [])
})

function client(path: string, projectId: string, botId: string) {
  const file = fileURLToPath(new URL('../src/mcp/agent-mail.ts', import.meta.url))
  const child = spawn(process.execPath, ['--experimental-strip-types', file, path, projectId, botId],
    { stdio: ['pipe','pipe','inherit'] })
  const closed = once(child, 'close')
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  async function rpc(method: string, params = {}, extra = {}) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params, ...extra }) + '\n')
    const line = await lines.next()
    assert.ok(!line.done)
    const response = JSON.parse(line.value)
    assert.equal(response.id, id)
    assert.equal(response.jsonrpc, '2.0')
    return response
  }
  return {
    async ready() {
      assert.equal((await rpc('initialize')).result.serverInfo.name, 'agent-mail')
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
      return (await rpc('tools/list')).result.tools
    },
    call: (name: string, args = {}, params = {}, extra = {}) =>
      rpc('tools/call', { name: 'daily.' + name, arguments: args, ...params }, extra),
    async close() {
      child.stdin.end()
      assert.deepEqual(await closed, [0,null])
    }
  }
}

test('two real MCP processes enforce identity, inbox scope, revocation and project isolation', async t => {
  const { db, path, projectId, other, botId, host, runId, adapter } = setup(t)
  host.patchBot('mingyuan', { active: true })
  host.patchBot('mingyuan', { projectId: other, member: true })
  host.patchBot(botId, { projectId: other, member: true })
  const foreign = host.startRun(other, host.createItem(other, '乙方', 'single_bot', botId).itemId)
  const a = client(path, projectId, botId), b = client(path, projectId, 'zhiwei')
  const ask = { runId, toBotId: 'zhiwei', content: '互问' }
  try {
    assert.ok((await a.call('ask_peer', ask)).error)
    for (const tool of [...await a.ready(), ...await b.ready()]) {
      assert.equal(tool.inputSchema.additionalProperties, false)
      for (const key of ['projectId','fromBotId','originRef','hopCount']) assert.ok(!(key in tool.inputSchema.properties))
    }
    const attacks = [
      [{ ...ask, projectId: other }], [{ ...ask, fromBotId: 'ziyan' }], [ask, { fromBotId: botId }],
      [ask, {}, { projectId: other }], [{ ...ask, toBotId: { projectId: other } }],
      [{ ...ask, runId: foreign.runId }], [{ ...ask, toBotId: 'mingyuan' }], [{ ...ask, originRef: '伪造' }]
    ]
    for (const [args, params, extra] of attacks) assert.equal((await a.call('ask_peer', args, params, extra)).error.code, -32003)
    assert.equal(db.prepare('SELECT count(*) n FROM mail_audit_log WHERE projectId=?').get(projectId)!.n, attacks.length + 1)
    assert.deepEqual(messages(db, projectId), [])
    assert.deepEqual(messages(db, other), [])
    const sent = (await a.call('ask_peer', ask)).result.structuredContent
    const inbox = async () => (await b.call('read_inbox')).result.structuredContent.messages
    db.exec('BEGIN IMMEDIATE')
    try {
      // A second writer would block on the reservation. A WAL reader sees committed mail.
      assert.deepEqual(await inbox(), [sent])
    } finally {
      db.exec('ROLLBACK')
    }
    const reply = { parentId: sent.messageId, kind: 'reply', content: '回复' }
    assert.ok((await a.call('reply', reply)).error)
    assert.equal((await b.call('reply', reply)).result.structuredContent.evidenceGrade, 'unverified_peer_note')
    assert.equal((await a.call('read_inbox')).result.structuredContent.messages[1].content, '回复')
    host.patchBot('zhiwei', { projectId, member: false })
    assert.ok((await b.call('read_inbox')).error)
    db.exec("CREATE TRIGGER stop BEFORE INSERT ON mail_audit_log BEGIN SELECT RAISE(ABORT,'disk'); END")
    assert.equal((await b.call('read_inbox')).error.code, -32603)
  } finally {
    await Promise.all([a.close(), b.close()])
    host.cancel(projectId, runId)
    host.cancel(other, foreign.runId)
    adapter.release()
  }
})
