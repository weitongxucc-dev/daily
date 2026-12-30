import test from 'node:test'
import assert from 'node:assert/strict'
import { listen } from '../src/server.ts'
import { ghProbe } from '../src/service/git-delivery.ts'
import { fixture } from './fixture.ts'
import { confirm, manifest, privateText, produce, proofFor, reviewerId, sign } from './delivery-fixture.ts'

test('loopback only, all delivery endpoints, strict project fences, receipts and read-only customer view', async t => {
  const { host, projectId, other, itemId } = fixture(t)
  await produce(host, projectId, itemId)
  await assert.rejects(listen(host, 0, '0.0.0.0'), { code: 'LOCAL_ONLY' })
  const server = await listen(host)
  t.after(() => new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  assert.equal(address.address, '127.0.0.1')
  const origin = 'http://127.0.0.1:' + address.port
  async function call(path: string, data?: unknown, expected = 200) {
    const response = await fetch(origin + path, { method: data ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    const body = await response.json() as any
    assert.equal(response.status, expected, path + ' ' + JSON.stringify(body))
    return body
  }
  const list = '/projects/' + projectId + '/deliveries'
  const foreign = '/projects/' + other + '/deliveries'
  assert.equal((await fetch(origin + list, { headers: { Origin: 'https://example.invalid' } })).status, 403)
  assert.deepEqual(ghProbe(''), { engine: 'gh', available: false })
  assert.deepEqual(await call('/engines/gh-probe'), ghProbe())
  await call('/engines/gh-probe?command=auth', undefined, 400)
  const input = manifest(itemId)
  await call(foreign, input, 403)
  await call(list, { ...input, projectId: other }, 400)
  await call(list, { ...input, sourceItemId: host.createItem(other, '私密', 'self').itemId }, 403)
  const d = await call(list, input)
  const base = '/deliveries/' + d.deliveryId + '/'
  const portal = base + 'portal?projectId='
  await call(base + 'portal', undefined, 400)
  await call(portal + other, undefined, 403)
  await call(portal + projectId + '&projectId=' + other, undefined, 400)
  await call(base + 'portal', { projectId }, 404)
  await call(list + '?projectId=' + other, undefined, 400)
  for (const action of ['proofs','clauses','handovers','sign','advance','outcomes']) {
    await call(base + action, { projectId: other }, 403)
    await call(base + action, {}, 400)
  }
  assert.deepEqual(await call(foreign), [])
  assert.equal((await call(list))[0].stage, 'produced')
  const item = input.items[0]
  await call(base + 'proofs', { projectId, itemId: item.itemId, proof: proofFor(item.kind, item.digest) })
  for (const c of input.clauses) await call(base + 'clauses', {
    projectId, clauseId: c.clauseId, status: 'pass', evidence: privateText, actorId: reviewerId
  })
  for (const role of input.roles) await call(base + 'handovers', { projectId, role, recipient: '甲', receipt: privateText })
  for (const stage of ['accepted','verified','effective']) await call(base + 'advance', { projectId, ...confirm(stage) })
  assert.equal((await call(portal + projectId)).canSign, true)
  const signature = { projectId, ...sign((await call(list))[0]), source: 'external_receipt' }
  await call(base + 'sign', signature)
  await call(base + 'sign', signature, 409)
  const result = await call(base + 'outcomes', { projectId, baseline: 80, target: 95, observed: 91, evidence: privateText })
  assert.equal(result.state, 'improved_below_target')
  const view = await call(portal + projectId)
  assert.equal(view.signature.source, 'external_receipt')
  assert.equal(view.canSign, false)
  assert.equal(view.stage, 'signed')
  assert.ok(!JSON.stringify(view).includes('private'))
  assert.deepEqual(await call(foreign), [])
})
