import test from 'node:test'
import assert from 'node:assert/strict'
import { listen } from '../src/server.ts'
import { fixture } from './fixture.ts'

test('all stage 5 routes over real loopback, cross-project refusals and immutable archived replay', async t => {
  const { host, projectId, other, itemId } = fixture(t)
  await assert.rejects(listen(host, 0, '0.0.0.0'), { code: 'LOCAL_ONLY' })
  let calls = 0
  const server = await listen(host, 0, '127.0.0.1', batch => {
    calls++
    return [{ kind: 'reply', utteranceId: String(batch.utterances[0].utteranceId), text: '请复核' }]
  })
  t.after(() => new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  assert.equal(address.address, '127.0.0.1')
  const origin = 'http://127.0.0.1:' + address.port
  async function call(path: string, data?: unknown, expected = 200, method = data ? 'POST' : 'GET') {
    const response = await fetch(origin + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    })
    const result = await response.json() as any
    assert.equal(response.status, expected, path + ' ' + JSON.stringify(result))
    return result
  }
  const home = '/home/control-room'
  assert.equal((await fetch(origin + home, { headers: { Origin: 'https://example.invalid' } })).status, 403)
  assert.equal((await call(home)).count, 0)
  await call(home + '?projectId=', undefined, 400)
  const scoped = { projectId }
  const project = '/projects/' + projectId + '/board'
  assert.equal((await call(project)).queued[0].itemId, itemId)
  await call(project + '?projectId=' + other, undefined, 400)
  const manual = await call('/work-items', { projectId, title: '本人', executorMode: 'self' })
  const up = '/work-items/' + manual.itemId
  const dep = '/work-items/' + itemId + '/dependencies'
  const dependency = { projectId, dependsOnItemId: manual.itemId }
  await call(dep, dependency, 409)
  await call(up + '/run', scoped)
  const action = { projectId, actor: 'human', decision: 'submit', detail: '已核对' }
  await call(up + '/decide', { ...action, actor: 'ai' }, 400)
  await call(up + '/decide', { ...action, projectId: other }, 403)
  assert.equal((await call(up + '/decide', action)).column, 'review')
  assert.equal((await call(home + '?projectId=' + projectId)).count, 1)
  assert.equal((await call(home + '?projectId=' + other)).count, 0)
  await call(up + '/decide', { ...action, decision: 'accept' })
  assert.equal((await call(dep, dependency)).itemId, itemId)
  await call(up + '/decide', { ...action, decision: 'reopen' })
  await call('/work-items/' + itemId + '/runs', scoped, 409)
  const free = { projectId: null }
  assert.equal((await call('/meetings', { ...free, status: 'ready' })).meetingId, null)
  assert.deepEqual(await call('/meetings'), [])
  const meeting = await call('/meetings', { ...free, status: 'recording', mode: 'mention_only' })
  const path = '/meetings/' + meeting.meetingId
  assert.equal((await call('/meetings'))[0].meetingId, meeting.meetingId)
  const segment = { ...free, track: 'mic', startMs: 45000, endMs: 60000, audioBase64: 'YWJj' }
  await call(path + '/segments', { ...segment, projectId }, 403)
  const mic = await call(path + '/segments', segment)
  assert.equal(mic.sha256.length, 64)
  assert.equal(mic.audio, undefined)
  const { utteranceId } = await call(path + '/utterances', { ...free, text: '三笔', segmentId: mic.segmentId,
    status: 'interim', speakerLabel: '陈浩', startMs: 58000, endMs: 59000 })
  const line = path + '/utterances/' + utteranceId
  await call(line, { ...free, status: 'final', classification: 'action' }, 200, 'PATCH')
  const batch = { ...free, botId: 'fdeer' }
  assert.deepEqual((await call(path + '/review-batch', batch)).suggestions, [])
  assert.equal(calls, 0)
  const result = await call(path + '/review-batch', { ...batch, mention: '@fdeer' })
  assert.equal(calls, 1)
  assert.equal(result.suggestions[0].utteranceId, utteranceId)
  const promote = { ...free, targetProjectId: projectId, utteranceId, actionIndex: 0,
    ownerId: '陈浩', title: '核对', dueAt: Date.now(), feedbackAt: Date.now() + 86400000 }
  const [first,second] = await Promise.all([call(path + '/actions', promote),call(path + '/actions', promote)])
  assert.equal(first.itemId, second.itemId)
  assert.equal((await call(line, { ...free, text: '五笔' }, 200, 'PATCH')).unsynced, true)
  await call(path + '/archive', { ...free, targetProjectId: projectId, summary: '确认记录' })
  await call(path, { ...scoped, status: 'recording' }, 409, 'PATCH')
  await call(path, { ...scoped, title: '现场复核会' }, 200, 'PATCH')
  const read = '/meetings?meetingId=' + meeting.meetingId + '&projectId='
  assert.equal((await call(read + projectId)).title, '现场复核会')
  await call(read + other, undefined, 403)
  const replay = '&segmentId=' + mic.segmentId
  assert.equal((await call(read + projectId + replay)).audioBase64, segment.audioBase64)
  await call(read + other + replay, undefined, 403)
  await call(path, { ...scoped, confirmed: true }, 200, 'DELETE')
  assert.deepEqual(await call('/meetings?projectId=' + projectId), [])
  const tasks = (await call(project)).queued.filter((w: any) => w.itemId === first.itemId)
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].confirmedSnapshot, '三笔')
  assert.equal(tasks[0].sourceRemoved, 1)
  assert.equal(tasks[0].meetingTitle, null)
})
