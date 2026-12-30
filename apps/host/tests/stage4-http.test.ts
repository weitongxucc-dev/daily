import test from 'node:test'
import assert from 'node:assert/strict'
import { listen } from '../src/server.ts'
import { fixture, Pending } from './fixture.ts'
import { commitStep } from '../src/service/scheduler.ts'

test('loopback mail, trace, reviews, economics, watchers, heartbeat and empty tag filter', async t => {
  const adapter = new Pending()
  const { host, botId, projectId, itemId, other } = fixture(t, adapter)
  const reviewerId = 'zhiwei'
  host.patchBot(reviewerId, { active: true })
  host.patchBot(reviewerId, { projectId, member: true })
  const server = await listen(host)
  t.after(() => new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  assert.equal(address.address, '127.0.0.1')
  async function call(path: string, data?: unknown, expected = 200) {
    const response = await fetch('http://127.0.0.1:' + (address as { port: number }).port + path, {
      method: data ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    })
    const result = await response.json() as any
    assert.equal(response.status, expected, path + ' ' + JSON.stringify(result))
    return result
  }
  const project = '/projects/' + projectId
  const start = await call('/work-items/' + itemId + '/runs', { projectId, leaseTtlMs: 100000 }, 202)
  const { runId, fencingToken } = start
  const heartbeat = '/runs/' + runId + '/heartbeat'
  await call(heartbeat, { projectId: other, fencingToken }, 403)
  await call(heartbeat, { projectId, fencingToken: fencingToken + 1 }, 409)
  const now = Date.now()
  assert.ok((await call(heartbeat, { projectId, fencingToken })).leaseExpiresAt >= now + 100000)
  const mail = project + '/messages'
  const ask = { kind: 'ask', fromBotId: botId, toBotId: reviewerId, runId, content: '请核对' }
  await call(mail, { ...ask, projectId: other }, 400)
  const sent = await call(mail, ask)
  const reply = { fromBotId: reviewerId, parentId: sent.messageId, content: '进度' }
  assert.equal((await call(mail, { ...reply, kind: 'status_only' })).wake, false)
  assert.equal((await call(mail, { ...reply, kind: 'reply' })).wake, true)
  assert.equal((await call(mail)).length, 3)
  assert.deepEqual(await call('/projects/' + other + '/messages'), [])
  commitStep(host.db, adapter.calls[0], { role: 'assistant', title: '计算', content: '内容',
    artifact: '结果', costBucket: 'api_actual', costCents: 10 })
  const trace = await call('/traces/' + runId + '?projectId=' + projectId)
  assert.equal(trace.spans[1].id, sent.traceId)
  const review = { reviewerId, artifactId: trace.artifacts[0].artifactId, targetArtifactVersion: 1,
    checks: [{ item: '结果', status: 'verified', evidenceRefs: ['原件'] }] }
  await call(project + '/reviews', { ...review, reviewerId: botId }, 409)
  assert.equal((await call(project + '/reviews', review)).verdict, 'approved')
  assert.equal((await call(project + '/reviews'))[0].checks[0].status, 'verified')
  const summary = await call(project + '/economics')
  assert.equal(summary.byBucket.api_actual.totalCents, 10)
  assert.equal(summary.costPerAcceptedResult, null)
  const watcher = await call(project + '/watchers', { itemId, targetType: 'pr_ci', wakePolicy: 'failure' })
  const evaluate = '/watchers/' + watcher.watcherId + '/evaluate'
  await call(evaluate, { projectId: other, kind: 'failure' }, 403)
  assert.equal((await call(evaluate, { projectId, kind: 'failure' })).triggered, true)
  assert.equal((await call(evaluate, { projectId, kind: 'failure' })).triggered, false)
  assert.equal((await call(project + '/watchers'))[0].status, 'woken')
  await call('/runs/' + runId + '/cancel', { projectId })
  adapter.release()
  await call(heartbeat, { projectId, fencingToken }, 409)

  const growth = '/bots/' + botId + '/growth'
  const draft = { projectId, title: '诊断', abstractDraft: 'cross-project', triggerTags: ['核对'] }
  const p = await call(growth + '/proposals', draft)
  assert.equal(p.sanitization_status, 'passed')
  const asset = await call('/growth/proposals/' + p.proposalId + '/review', { projectId, actor: 'human', decision: 'approve' })
  assert.equal((await call(growth + '/assets?tags='))[0].assetId, asset.assetId)
  const blocked = await call(growth + '/proposals', { ...draft, abstractDraft: 'BX-12' })
  assert.ok(blocked.detected_secrets.includes('order'))
})
