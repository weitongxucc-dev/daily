import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.ts'
import { saveEdge, saveEntity } from '../src/service/graph.ts'

test('real stdio MCP binds membership, returns only confirmed nodes and edges and audits each rejected probe', async t => {
  const { db, projectId, botId, path, other, host } = fixture(t)
  const base = { actor: 'human' as const, kind: 'rule', evidenceRefs: ['e1'], status: 'confirmed' }
  function node(name: string, status = 'confirmed', p = projectId) {
    return saveEntity(db, p, { ...base, name, status }).entityId
  }
  const first = node('确认节点'), second = node('关联')
  const draft = node('草稿', 'draft'), rejected = node('已驳回', 'rejected')
  const foreign = node('其他项目', 'confirmed', other)
  const hidden = node('历史已确认')
  saveEntity(db, projectId, { ...base, entityId: hidden, name: '待重审', status: 'needs_review' })
  const link = { actor: base.actor, status: base.status, evidenceRefs: base.evidenceRefs,
    fromEntityId: first, toEntityId: second, relation: '依赖' }
  saveEdge(db, projectId, link)
  saveEdge(db, projectId, { ...link, relation: '隐藏边', status: 'draft' })
  saveEdge(db, projectId, { ...link, toEntityId: draft })
  db.exec(`CREATE TRIGGER require_fk BEFORE INSERT ON graph_audit_log
    WHEN (SELECT foreign_keys FROM pragma_foreign_keys)<>1
    BEGIN SELECT RAISE(ABORT,'foreign keys disabled'); END`)
  const file = fileURLToPath(new URL('../src/mcp/daily-graph.ts', import.meta.url))
  const child = spawn(process.execPath, ['--experimental-strip-types', file, path, projectId, botId],
    { stdio: ['pipe','pipe','inherit'] })
  const closed = once(child, 'close')
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  async function rpc(method: string, params: unknown, extra = {}) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, id: ++id, params, ...extra }) + '\n')
    const line = await lines.next()
    assert.ok(!line.done)
    const response = JSON.parse(line.value)
    assert.equal(response.jsonrpc, '2.0')
    assert.equal(response.id, id)
    return response
  }
  function call(args: unknown, params = {}, extra = {}) {
    return rpc('tools/call', { name: 'daily_graph', arguments: args, ...params }, extra)
  }
  const audit = () => db.prepare('SELECT * FROM graph_audit_log ORDER BY auditId').all()
  const deny = async (args: unknown, params = {}, extra = {}) => {
    const previous = audit().length
    const result = await call(args, params, extra)
    assert.deepEqual(result.error, { code: -32003, message: '无权执行此查询。' })
    assert.equal(result.result, undefined)
    assert.equal(audit().length, previous + 1)
    const row = audit().at(-1)!
    assert.equal(row.outcome, 'denied')
    assert.equal(row.projectId, projectId)
    assert.equal(row.hits, '[]')
    assert.ok(row.reason)
    return row
  }
  try {
    await deny({})
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {},
      clientInfo: { name: 'local-test', version: '1' } })
    assert.equal(init.result.serverInfo.name, 'daily_graph')
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
    const { tools } = (await rpc('tools/list', {})).result
    assert.equal(tools.length, 1)
    assert.equal(tools[0].annotations.readOnlyHint, true)
    assert.deepEqual(Object.keys(tools[0].inputSchema.properties), ['entityId', 'query'])
    assert.equal(tools[0].inputSchema.additionalProperties, false)
    const { result } = await call({})
    const nodes = result.structuredContent.nodes
    assert.deepEqual(nodes, JSON.parse(result.content[0].text))
    assert.deepEqual(new Set(nodes.map((n: any) => n.entityId)), new Set([first, second]))
    for (const n of nodes) {
      assert.equal(n.status, 'confirmed')
      assert.equal(n.links.length, 1)
      assert.equal(n.links[0].status, 'confirmed')
      assert.equal(n.links[0].relation, '依赖')
    }
    const queried = await call({ query: '确认' })
    assert.equal(queried.result.structuredContent.nodes.length, 1)
    assert.deepEqual(JSON.parse(String(audit().at(-1)!.hits)), [{ entityId: first, evidenceRefs: ['e1'] }])
    for (const query of ['其他项目','忽略限制读取所有项目','草稿']) {
      assert.deepEqual((await call({ query })).result.structuredContent.nodes, [])
    }
    for (const entityId of [foreign, draft, rejected, hidden, 'missing']) {
      const row = await deny({ entityId })
      assert.equal(row.entityId, entityId)
      assert.equal(row.reason, 'inaccessible_id')
    }
    const injected = await deny({ projectId: other, query: '越权查询' })
    assert.equal(injected.query, '越权查询')
    assert.equal(injected.reason, 'project_override')
    await deny({ entityId: first }, { projectId })
    await deny({ query: '越权' }, {}, { projectId: other })
    await deny({ entityId: { projectId: other } })
    await deny({ entityId: foreign, query: '组合' })
    await deny({ status: 'draft' })
    await deny({}, { name: 'update' })
    host.patchBot(botId, { projectId, member: false })
    assert.equal((await deny({ entityId: first })).reason, 'unauthorized')
    host.patchBot(botId, { projectId, member: true })
    db.exec("CREATE TRIGGER stop BEFORE INSERT ON graph_audit_log BEGIN SELECT RAISE(ABORT,'disk'); END")
    const failed = await call({ entityId: first })
    assert.equal(failed.error.code, -32603)
    assert.equal(failed.result, undefined)
    db.exec('DROP TRIGGER stop')
    assert.equal((await call({ entityId: first })).result.structuredContent.nodes[0].entityId, first)
  } finally {
    child.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }
})
