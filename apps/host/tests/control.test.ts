import test from 'node:test'
import assert from 'node:assert/strict'
import { listen } from '../src/server.ts'
import { fixture, Pending } from './fixture.ts'
import { type Context, type Step, ScriptedAdapter } from '../src/harness/index.ts'

test('real loopback asynchronous control, recovery, scope, field hints and manual receipt', async t => {
  const adapter = new Pending()
  const { host, projectId, itemId, other, db } = fixture(t, adapter)
  const server = await listen(host)
  t.after(() => new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  assert.equal(address.address, '127.0.0.1')
  const base = 'http://127.0.0.1:' + address.port
  async function call(path: string, data?: unknown, expected = 200) {
    const response = await fetch(base + path, { method: data ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    const result = await response.json() as any
    assert.equal(response.status, expected, JSON.stringify(result))
    return result
  }
  const url = '/work-items/' + itemId + '/runs'
  const first = await call(url, { projectId, requestId: 'request' }, 202)
  assert.ok(first.runId && first.fencingToken > 0)
  assert.deepEqual(await call(url, { projectId, requestId: 'request' }, 202), first)
  assert.equal(adapter.calls.length, 1)
  await call(url, { projectId }, 409)
  const path = '/runs/' + first.runId
  await call(path + '/pause', { projectId: other }, 403)
  assert.equal((await call(path + '/pause', { projectId })).status, 'paused')
  await call(path + '/resume', { projectId: other }, 403)
  const second = await call(path + '/resume', { projectId }, 202)
  assert.ok(second.fencingToken > first.fencingToken && second.runId !== first.runId)
  assert.equal((await call('/traces/' + second.runId + '?projectId=' + projectId)).run.resumed_from_run_id, first.runId)
  await call('/runs/' + second.runId + '/cancel', { projectId: other }, 403)
  assert.equal((await call('/runs/' + second.runId + '/cancel', { projectId })).status, 'cancelled')
  const current = await call(url, { projectId }, 202)
  const response = Promise.withResolvers<string>()
  const writing = host.executeExternalAction({ ...current, projectId, actionKind: 'send', targetSystem: 'offline',
    idempotencyKey: 'one', payloadDigest: 'digest' }, () => response.promise)
  db.prepare('UPDATE runs SET lease_expires_at=0 WHERE runId=?').run(current.runId)
  assert.deepEqual(await call('/host/recover', {}), { paused: 1, unknown: 1 })
  response.resolve('late')
  assert.equal((await writing).status, 'unknown')
  assert.deepEqual(await call('/host/recover', {}), { paused: 0, unknown: 0 })
  const missing = await call('/tool-attempts?status=unknown', undefined, 400)
  assert.equal(missing.code, 'INVALID_INPUT')
  assert.equal(missing.userMessage, '请先选择项目。')
  const list = '/tool-attempts?status=unknown&projectId='
  assert.deepEqual(await call(list + other), [])
  const [unknown] = await call(list + projectId)
  assert.equal(unknown.runId, current.runId)
  const reconcile = '/tool-attempts/' + unknown.attemptId + '/reconcile'
  const input = { projectId, decision: 'confirmed_applied', reconciledBy: '甲', note: '已核对', receiptRef: '编号一' }
  await call(reconcile, { ...input, projectId: other }, 403)
  assert.equal((await call(reconcile, { ...input, note: '' }, 400)).userMessage, '请填写核对说明。')
  const settled = await call(reconcile, input)
  assert.equal(settled.status, 'succeeded')
  assert.equal(settled.receiptRef, '编号一')
  assert.deepEqual(await call(list + projectId), [])
  await call(reconcile, input, 409)
  host.createItem(projectId, '核对样例数据', 'self')
  assert.equal((await call('/work-items?projectId=' + projectId + '&q=核对')).length, 2)
  adapter.release()
})

test('synchronous HTTP receipt stays 200 when uncooperative adapter emits after pause', async t => {
  const started = Promise.withResolvers<Context>(), release = Promise.withResolvers<void>()
  class Late extends ScriptedAdapter {
    async execute(ctx: Context, emit: (step: Step) => void) {
      started.resolve(ctx)
      await release.promise
      emit({ role: 'assistant', title: '迟到', content: '迟到' })
      return '迟到'
    }
  }
  const { host, projectId, itemId, db } = fixture(t, new Late())
  const server = await listen(host)
  t.after(() => new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const post = (path: string) => fetch('http://127.0.0.1:' + address.port + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId })
  })
  const result = post('/work-items/' + itemId + '/run')
  const { runId } = await started.promise
  assert.equal((await post('/runs/' + runId + '/pause')).status, 200)
  release.resolve()
  const receipt = await result
  assert.equal(receipt.status, 200)
  assert.equal((await receipt.json() as { status: string }).status, 'paused')
  assert.equal(db.prepare("SELECT 1 FROM work_steps WHERE title='迟到'").get(), undefined)
})
