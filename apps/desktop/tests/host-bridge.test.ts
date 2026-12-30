import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { HostSupervisor } from '../electron/host-supervisor.ts'
import { events, requestHost, type Method } from '../electron/transport.ts'

test('real daemon: board, scoped traces, meeting lifecycle, SSE and shutdown', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-host-'))
  const host = new HostSupervisor(dir)
  const controller = new AbortController()
  t.after(async () => {
    controller.abort()
    await host.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const url = await host.start()
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
  const pid = host.pid!
  const call = <T>(path: string, method?: Method, body?: object) => requestHost(url, path, method, body) as Promise<T>
  assert.deepEqual(await call('/health'), { ok: true })
  assert.equal((await fetch(url + '/health', { headers: { Origin: 'http://127.0.0.1:1' } })).status, 403)
  const home = await call<{count: number}>('/home/control-room')
  assert.equal(home.count, 0)
  assert.deepEqual(await call('/projects'), [])
  const stream = events(url, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]))
  assert.equal((await stream.next()).value, 'connected')
  async function until(expected: string) {
    for (;;) {
      const next = await stream.next()
      assert.equal(next.done, false)
      if (next.value === expected) return
    }
  }
  const { projectId } = await call<{projectId:string}>('/projects', 'POST', { name: '甲' })
  const { botId } = await call<{botId:string}>('/bots', 'POST', { name: '协作者' })
  await call('/bots', 'PATCH', { botId, projectId, member: true })
  assert.equal((await call<{engine:string}>('/settings')).engine, 'scripted')
  const { itemId } = await call<{itemId:string}>('/work-items', 'POST', {
    projectId, title: '梳理事项', executorMode: 'single_bot', botId
  })
  const { runId } = await call<{runId:string}>('/work-items/' + itemId + '/runs', 'POST', { projectId })
  assert.ok(runId)
  await until('run.started')
  await until('run.completed')
  const trace = await call<{spans:unknown[]}>('/traces/' + runId + '?projectId=' + projectId)
  assert.ok(trace.spans.length >= 2)
  assert.ok(!JSON.stringify(trace).includes('settings'))
  assert.equal((await call<{ count: number }>('/home/control-room')).count, 1)
  assert.equal((await call<{meetingId:null}>('/meetings', 'POST', { status: 'ready' })).meetingId, null)
  const db = new DatabaseSync(join(dir, 'daily.sqlite'), { readOnly: true })
  try { assert.equal(db.prepare('SELECT count(*) n FROM meetings').get()!.n, 0) }
  finally { db.close() }
  const { meetingId } = await call<{meetingId:string}>('/meetings', 'POST', { note: '开始讨论' })
  const meeting = '/meetings/' + meetingId
  await until('meeting.utterance')
  await call(meeting + '/utterances', 'POST', { projectId: null, text: '确认时间' })
  await until('meeting.utterance')
  const result = await call<{ status: string }>(meeting + '/archive', 'POST', {
    projectId: null, targetProjectId: projectId, summary: '已确认'
  })
  assert.equal(result.status, 'archived')
  const other = await call<{projectId:string}>('/projects', 'POST', { name: '乙' })
  assert.deepEqual(await call('/projects/' + other.projectId + '/board'), { queued: [], active: [], review: [], done: [] })
  await assert.rejects(call('/traces/' + runId + '?projectId=' + other.projectId))
  await assert.rejects(call(meeting + '/utterances', 'POST', { projectId: other.projectId, text: '拒绝' }))
  assert.deepEqual(await (await fetch(url + '/meetings?projectId=' + other.projectId)).json(), [])
  await stream.return(undefined)
  await host.stop()
  assert.equal(existsSync(join(dir, 'host.lock')), false)
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
})

test('unexpected host exit backs off and recovers the same local project', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-recovery-'))
  const host = new HostSupervisor(dir)
  t.after(async () => {
    await host.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const url = await host.start()
  const project = await requestHost(url, '/projects', 'POST', { name: '保留项目' })
  const pid = host.pid!
  const start = Date.now()
  process.kill(pid, 'SIGKILL')
  while (host.pid === pid && Date.now() - start < 3000) await sleep(20)
  assert.notEqual(host.pid, pid)
  const next = await host.start()
  assert.ok(Date.now() - start >= 490)
  assert.deepEqual(await requestHost(next, '/projects'), [project])
})

test('real host round trip preserves business text and filters sensitive values and errors', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-text-'))
  const host = new HostSupervisor(dir)
  t.after(async () => {
    await host.stop()
    rmSync(dir, {recursive:true, force:true})
  })
  const url = await host.start()
  const name = '华东/华南项目'
  const content = '2026/12/31 前完成 3/5 里程碑'
  const note = 'A/B 测试方案'
  const text = '研发/市场协同'
  const project = await requestHost(url, '/projects', 'POST', {name}) as {projectId:string, name:string}
  assert.equal(project.name, name)
  assert.deepEqual(await requestHost(url, '/projects'), [project])
  const facts = '/projects/' + project.projectId + '/facts'
  await requestHost(url, facts, 'POST', {
    section:'basics', actor:'human', confirmationTier:'raw_record', provenanceRefs:['手动记录'], content
  })
  assert.equal((await requestHost(url, facts) as {content:string}[])[0].content, content)
  const {meetingId} = await requestHost(url, '/meetings', 'POST', {note}) as {meetingId:string}
  const add = (text: string) => requestHost(url, '/meetings/' + meetingId + '/utterances', 'POST', {projectId:null, text})
  await add(text)
  const privateValues = ['/Users/alice/secret.txt','/Volumes/Data/a.db','C:\\Users\\a\\x.env','\\\\srv\\share\\f',
    'sk-example','ghp_example','API_KEY=example','stderr']
  for (const value of privateValues) await add(value)
  const data = await requestHost(url, '/meetings?meetingId=' + meetingId) as {utterances:{text:string}[]}
  assert.deepEqual(data.utterances.map(line => line.text), [note, text, ...privateValues.map(() => '已隐藏敏感内容')])
  await requestHost(url, '/audio/policy', 'PUT', {scope:'global', captureEnabled:false})
  await assert.rejects(requestHost(url, '/meetings', 'POST', {status:'recording'}),
    {message:'录音已关闭，仍可使用手记。'})
})

test('stop settles an in-flight restart during backoff without spawning again', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-stop-'))
  const host = new HostSupervisor(dir)
  t.after(async () => {
    await host.stop()
    rmSync(dir, { recursive:true, force:true })
  })
  await host.start()
  const pid = host.pid!
  process.kill(pid, 'SIGTERM')
  const deadline = Date.now() + 3000
  while (host.pid === pid && Date.now() < deadline) await sleep(10)
  assert.equal(host.pid, undefined)
  let settled = false
  const restarting = host.start().finally(() => { settled = true })
  const rejected = assert.rejects(restarting)
  await host.stop()
  assert.equal(settled, true)
  await rejected
  await assert.rejects(host.start())
  assert.equal(host.pid, undefined)
  assert.equal(existsSync(join(dir, 'host.lock')), false)
})
