import test from 'node:test'
import assert from 'node:assert/strict'
import { listen } from '../src/server.ts'
import { fixture } from './fixture.ts'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { existsSync } from 'node:fs'

test('real loopback API, project scope, permission and storage errors', async t => {
  const { host, db, other } = fixture(t)
  for (const address of ['0.0.0.0', '::', 'localhost', '192.168.1.1']) {
    await assert.rejects(listen(host, 0, address), { code: 'LOCAL_ONLY' })
  }
  const server = await listen(host, 0)
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  assert.equal(address.address, '127.0.0.1')
  const base = 'http://127.0.0.1:' + address.port

  async function call(path: string, method = 'GET', input?: unknown, status = 200) {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input) })
    const data = await response.json() as any
    assert.equal(response.status, status, JSON.stringify(data))
    if (status >= 400) {
      assert.ok(data.code && data.userMessage)
      for (const word of ['stderr', 'stdout', 'exit code', 'worktree', 'EPERM', 'API 500', 'SQL', '/tmp']) {
        assert.equal(data.userMessage.includes(word), false)
      }
    }
    return data
  }
  assert.ok((await call('/health')).ok)
  assert.equal((await fetch(base + '/health', { headers: { Origin: 'https://example.invalid' } })).status, 403)
  assert.deepEqual((await call('/engines/probe')).map((p: { engine: string }) => p.engine), ['claude', 'codex', 'pi', 'opencode', 'git'])
  const { projectId } = await call('/projects', 'POST', { name: '新项目' })
  assert.equal((await call('/projects')).at(-1).projectId, projectId)
  const { botId } = await call('/bots', 'POST', { name: '协作助手' })
  await call('/bots', 'PATCH', { botId, projectId, member: true })
  assert.equal((await call('/bots?projectId=' + projectId)).at(-1).member, 1)
  await call('/bots', 'PATCH', { botId: 'fdeer', active: false }, 409)
  const { itemId } = await call('/work-items', 'POST', { projectId, title: '核对', executorMode: 'single_bot', botId })
  assert.equal((await call('/work-items?projectId=' + projectId))[0].itemId, itemId)
  await call('/work-items', 'GET', undefined, 400)
  await call('/work-items?projectId=' + other + '&itemId=' + itemId, 'GET', undefined, 403)
  const target = { projectId, itemId }
  const settings = (budget: number) => call('/settings', 'PATCH', { target, action: 'set', changes: { budget } })
  await settings(60)
  const url = '/settings?projectId=' + projectId + '&itemId=' + itemId
  assert.equal((await call(url)).budget, 60)
  const snapshot = await call('/settings/snapshot', 'POST', { projectId, action: 'export' })
  await settings(40)
  assert.equal((await call('/settings/snapshot', 'POST', { projectId, action: 'diff', snapshot })).length, 1)
  await call('/settings/snapshot', 'POST', { projectId, action: 'restore', snapshot: { ...snapshot, version: 42 } }, 400)
  assert.equal((await call(url)).budget, 40)
  await call('/settings/snapshot', 'POST', { projectId, action: 'restore', snapshot })
  assert.equal((await call(url)).budget, 60)
  const runUrl = '/work-items/' + itemId + '/run'
  await call(runUrl, 'POST', { projectId: other }, 403)
  const blocked = await call(runUrl, 'POST', { projectId, estimates: [25, 25, 15] }, 409)
  assert.equal(blocked.details.violations[0].total, 65)
  const { runId } = await call(runUrl, 'POST', { projectId })
  const traceUrl = '/traces/' + runId + '?projectId='
  await call(traceUrl + other, 'GET', undefined, 403)
  const result = await call(traceUrl + projectId)
  assert.equal(result.run.status, 'completed')
  assert.equal(result.artifacts.length, 1)
  const jump = traceUrl + projectId + '&messageId='
  assert.equal((await call(jump + result.spans[0].messageId)).content, '核对')
  assert.equal((await call(jump, 'GET', undefined, 404)).userMessage, '找不到原消息')
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON assignments BEGIN SELECT RAISE(ABORT,'EPERM stderr /tmp'); END")
  const failure = await call(runUrl, 'POST', { projectId }, 500)
  assert.equal(failure.code, 'INTERNAL_ERROR')
  assert.equal(db.prepare('SELECT * FROM runs').all().length, 1)
})

test('entry point persists across real process restarts using isolated HOME', async t => {
  const { dir } = fixture(t)
  async function launch() {
    const child = spawn(process.execPath, ['--experimental-strip-types', 'src/index.ts'], {
      env: { HOME: dir, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit']
    })
    const closed = once(child, 'close')
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
      await closed
    })
    const lines = createInterface({ input: child.stdout })
    const [line] = await Promise.race([once(lines, 'line'), closed.then(() => { throw new Error('Startup failed') })])
    const address = JSON.parse(line)
    assert.equal(address.address, '127.0.0.1')
    return {
      url: 'http://127.0.0.1:' + address.port + '/projects',
      async stop() {
        child.kill('SIGTERM')
        assert.deepEqual(await closed, [0, null])
      }
    }
  }
  const first = await launch()
  const response = await fetch(first.url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '重启测试' }) })
  assert.ok(response.ok)
  const project = await response.json()
  await first.stop()
  assert.ok(existsSync(join(dir, '.daily', 'daily.sqlite')))
  const next = await launch()
  assert.deepEqual(await (await fetch(next.url)).json(), [project])
  await next.stop()
})
