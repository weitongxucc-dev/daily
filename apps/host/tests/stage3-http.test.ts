import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, Pending } from './fixture.ts'
import { listen } from '../src/server.ts'
import { saveEdge } from '../src/service/graph.ts'

test('real loopback: identity, queue, proposals, assets, facts, snapshots, impacts and stale pause', async t => {
  const adapter = new Pending()
  const { host, db, botId, projectId, itemId, other } = fixture(t, adapter)
  const server = await listen(host)
  t.after(() => new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  assert.equal(address.address, '127.0.0.1')
  const base = 'http://127.0.0.1:' + address.port
  async function call(path: string, data?: unknown, expected = 200, method = data ? 'POST' : 'GET') {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data) })
    const result = await response.json() as any
    assert.equal(response.status, expected, path + ' ' + JSON.stringify(result))
    return result
  }
  const bot = '/bots/' + botId
  const project = '/projects/' + projectId
  const scope = '?projectId=' + projectId
  assert.equal((await call('/bots', { botId, name: '成员', role: '诊断' }, 200, 'PATCH')).roleRev, 2)
  const soul = bot + '/soul'
  assert.deepEqual(await call(soul), [])
  for (const content of ['内容一','内容二']) await call(soul, { content, updatedBy: '本人' })
  assert.equal((await call(soul + '/rollback', { version: 1, updatedBy: '本人' })).content, '内容一')
  assert.equal((await call(soul)).length, 3)
  await call(soul + '/rollback', { content: '新内容', updatedBy: '本人' }, 400)
  await call(bot + '/queue', undefined, 400)
  await call(bot + '/queue?projectId=' + other, undefined, 403)
  const start = await call('/work-items/' + itemId + '/runs', { projectId }, 202)
  const path = '/runs/' + start.runId
  await call(path + '/pause', { projectId })
  const next = await call(path + '/resume', { projectId }, 202)
  assert.equal((await call(path + '/pause', { projectId }, 409)).code, 'STALE_LEASE')
  const [queued] = await call(bot + '/queue' + scope)
  assert.equal(queued.runId, next.runId)
  assert.equal(queued.runStatus, 'running')
  await call('/runs/' + next.runId + '/cancel', { projectId })
  adapter.release()

  const proposals = bot + '/growth/proposals'
  const p = await call(proposals, { projectId, title: '诊断', abstractDraft: '先核实', triggerTags: ['核对'] })
  assert.equal((await call(proposals + scope))[0].proposalId, p.proposalId)
  await call(proposals, undefined, 400)
  const review = '/growth/proposals/' + p.proposalId + '/review'
  await call(review, { actor: 'human', decision: 'approve', projectId: other }, 403)
  const asset = await call(review, { actor: 'human', decision: 'approve', projectId })
  const assets = bot + '/growth/assets'
  assert.equal((await call(assets + '?tags=核对&topK=1'))[0].assetId, asset.assetId)
  assert.equal((await call(assets, { assetId: asset.assetId, actor: 'human', action: 'pause' }, 200, 'PATCH')).status, 'paused')
  assert.deepEqual(await call(assets), [])

  const facts = project + '/facts'
  const fact = { section: 'basics', confirmationTier: 'confirmed_fact', content: '内容', provenanceRefs: ['证据'] }
  await call(facts, { ...fact, actor: 'ai', botId }, 403)
  const { blockId } = await call(facts, { ...fact, actor: 'human', humanLocked: true })
  await call(facts, { ...fact, blockId, actor: 'ai', botId, content: '不同' }, 409)
  assert.equal((await call(facts))[0].conflict_pending, 1)
  assert.deepEqual(await call('/projects/' + other + '/facts'), [])
  const graph = project + '/graph'
  const node = { kind: 'rule', name: '规则', actor: 'human', status: 'confirmed', evidenceRefs: ['e'] }
  await call(graph + '/entities', { ...node, projectId: other }, 400)
  const { entityId } = await call(graph + '/entities', node)
  saveEdge(db, projectId, { actor: 'human', fromEntityId: entityId, itemId, relation: '依据',
    status: 'confirmed', evidenceRefs: ['e'] })
  assert.equal((await call(graph + '/entities'))[0].entityId, entityId)
  assert.equal((await call(graph + '/snapshot')).edges[0].itemId, itemId)
  assert.deepEqual(await call(graph + '/snapshot?validAt=0&recordedAt=0'), { entities: [], edges: [] })
  await call(graph + '/snapshot?recordedAt=abc', undefined, 400)
  await call(graph + '/entities', { ...node, entityId, name: '新规则' })
  const [impact] = await call(graph + '/impacts')
  assert.equal(impact.status, 'pending_review')
  assert.equal(impact.itemId, itemId)
  assert.deepEqual(await call('/projects/' + other + '/graph/impacts'), [])
})
