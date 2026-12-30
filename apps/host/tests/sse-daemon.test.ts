import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { get, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { openDatabase, transaction } from '../src/db/index.ts'
import { startHostDaemon, nextRestartDelayMs } from '../src/daemon.ts'
import { ScriptedAdapter, type Context } from '../src/harness/index.ts'
import { listen } from '../src/server.ts'
import { EventBus, notify, type HostEvent } from '../src/service/events.ts'
import { proposeGrowth, reviewGrowth } from '../src/service/growth.ts'
import { HostError } from '../src/errors.ts'
import { openMeeting } from '../src/service/meeting.ts'
import { createDelivery } from '../src/service/delivery-record.ts'
import { updateDelivery } from '../src/service/delivery.ts'
import { claim } from '../src/service/scheduler.ts'
import { Host } from '../src/service/host.ts'
import { fixture } from './fixture.ts'
import { manifest, produce } from './delivery-fixture.ts'

function url(server: Server) {
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  assert.equal(address.address, '127.0.0.1')
  return 'http://127.0.0.1:' + address.port
}

async function stream(server: Server, scope = '', last?: number) {
  const request = get(url(server) + '/events' + scope, { agent: false,
    headers: last === undefined ? {} : { 'Last-Event-ID': String(last) } })
  const [response] = await once(request, 'response')
  assert.equal(response.statusCode, 200)
  assert.equal(response.headers['content-type'], 'text/event-stream; charset=utf-8')
  assert.equal(response.headers['cache-control'], 'no-store')
  const lines = createInterface({ input: response })[Symbol.asyncIterator]()
  async function next(): Promise<HostEvent> {
    let id, type
    while (true) {
      const line = await lines.next()
      assert.equal(line.done, false)
      if (line.value.startsWith('id: ')) id = Number(line.value.slice(4))
      if (line.value.startsWith('event: ')) type = line.value.slice(7)
      if (line.value.startsWith('data: ')) {
        const event = JSON.parse(line.value.slice(6))
        assert.equal(event.id, id)
        assert.equal(event.type, type)
        return event
      }
    }
  }
  return { next, close: () => request.destroy() }
}

test('loopback live events, project filter, scoped replay, global feed and listener release', { timeout: 5000 }, async t => {
  const { db, host, projectId, itemId, other } = fixture(t, new ScriptedAdapter('tool'))
  const server = await listen(host)
  t.after(async () => {
    server.closeStreams()
    server.close()
    server.closeAllConnections()
    await once(server, 'close')
  })
  const scope = '?projectId=' + projectId
  assert.equal((await fetch(url(server) + '/events?projectId=')).status, 400)
  assert.equal((await fetch(url(server) + '/events?projectId=missing')).status, 403)
  const scoped = await stream(server, scope)
  const all = await stream(server)
  openMeeting(db, { projectId: other, note: '不可跨项目读取' })
  openMeeting(db, { projectId: null, note: '未绑定' })
  const run = await host.run(projectId, itemId)
  assert.equal(run.status, 'completed')
  assert.equal((await all.next()).projectId, other)
  assert.equal((await all.next()).projectId, null)
  const first = await scoped.next()
  assert.equal(first.type, 'run.started')
  assert.equal(first.projectId, projectId)
  for (const name of ['home.updated','run.step','run.completed','home.updated']) {
    const event = await scoped.next()
    assert.equal(event.type, name)
    assert.equal(event.projectId, projectId)
  }
  scoped.close()
  all.close()
  openMeeting(db, { projectId: other, note: '隔离' })
  openMeeting(db, { projectId, note: '内部发言' })
  const replay = await stream(server, scope, first.id)
  for (const name of ['home.updated','run.step','run.completed','home.updated','meeting.utterance']) {
    const event = await replay.next()
    assert.equal(event.type, name)
    assert.ok(event.id > first.id)
    assert.equal(event.projectId, projectId)
    assert.ok(!JSON.stringify(event).includes('内部发言'))
  }
  replay.close()
  for (let i = 0; i < 40 && host.events.listenerCount; i++) await delay(10)
  assert.equal(host.events.listenerCount, 0)
})

test('bounded history, no publication on rollback, delivery and run transitions follow commits', async t => {
  const bus = new EventBus(2)
  for (const projectId of ['a','b','c']) bus.publish({ type: 'home.updated', projectId })
  const seen: HostEvent[] = []
  bus.subscribe(event => seen.push(event), undefined, 0)()
  assert.deepEqual(seen.map(e => e.projectId), ['b','c'])
  const { db, host, projectId, itemId } = fixture(t)
  await produce(host, projectId, itemId)
  const changes: string[] = []
  host.events.subscribe(e => changes.push(e.type))
  assert.throws(() => transaction(db, () => {
    notify(db, { type: 'home.updated', projectId })
    throw new Error('rollback')
  }), /rollback/)
  assert.deepEqual(changes, [])
  const delivery = createDelivery(db, projectId, manifest(itemId))
  assert.deepEqual(changes, ['delivery.updated','home.updated'])
  assert.throws(() => updateDelivery(db, projectId, delivery.deliveryId, 'invalid', {}))
  assert.equal(changes.length, 2)
  const failed = new Host(db, new ScriptedAdapter('fail'))
  const { itemId: next } = host.createItem(projectId, '另一项', 'single_bot', 'fdeer')
  await assert.rejects(failed.run(projectId, next), { code: 'EXECUTION_FAILED' })
  assert.ok(changes.includes('run.failed'))
  const run = host.startRun(projectId, next)
  host.renewLease(run.runId, run.fencingToken)
  host.pauseRun(projectId, run.runId)
  host.cancel(projectId, run.runId)
  await host.shutdown()
  assert.deepEqual(changes.filter(name => name.startsWith('run.')).slice(-4),
    ['run.started','run.heartbeat','run.paused','run.cancelled'])
})

test('exclusive daemon recovers expired work and drains the adapter, streams and database before unlock', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'daily-daemon-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  const path = join(dataDir, 'daily.sqlite'), lock = join(dataDir, 'host.lock')
  const db = openDatabase(path)
  let projectId: string
  try {
    const host = new Host(db)
    projectId = host.createProject('项目').projectId
    host.patchBot('fdeer', { projectId, member: true })
    const { itemId } = host.createItem(projectId, '核对', 'single_bot', 'fdeer')
    transaction(db, () => claim(db, new ScriptedAdapter(), 'gone', projectId, itemId, {}))
    db.exec('UPDATE runs SET lease_expires_at=0')
  } finally {
    db.close()
  }
  let aborted = false
  class Waiting extends ScriptedAdapter {
    async execute({ signal }: Context) {
      await once(signal, 'abort')
      aborted = true
      signal.throwIfAborted()
      return '迟到'
    }
  }
  const daemon = await startHostDaemon({ dataDir, adapters: new Waiting() })
  try {
    assert.equal(daemon.recovery.paused, 1)
    assert.equal(JSON.parse(readFileSync(lock, 'utf8')).pid, process.pid)
    await assert.rejects(startHostDaemon({ dataDir }), { code: 'HOST_BUSY' })
    const { service, server } = daemon
    const events = await stream(server)
    const { itemId } = service.createItem(projectId, '等待', 'single_bot', 'fdeer')
    const active = service.run(projectId, itemId)
    await Promise.all([daemon.close(), daemon.close()])
    assert.equal((await active).status, 'paused')
    assert.equal(aborted, true)
    assert.equal(server.listening, false)
    assert.equal(service.db.isOpen, false)
    assert.equal(service.events.listenerCount, 0)
    assert.equal(existsSync(lock), false)
    events.close()
  } finally {
    await daemon.close()
  }
  await assert.rejects(startHostDaemon({ dataDir, host: '0.0.0.0' }), { code: 'LOCAL_ONLY' })
  assert.equal(existsSync(lock), false)
  const next = await startHostDaemon({ dataDir })
  await next.close()
})

for (const signal of ['SIGINT','SIGTERM'] as const) {
  test(signal + ' releases the PID lock in a real host process', { timeout: 5000 }, async () => {
    const home = mkdtempSync(join(tmpdir(), 'daily-signal-'))
    const child = spawn(process.execPath, ['--experimental-strip-types', fileURLToPath(new URL('../src/index.ts', import.meta.url))],
      { shell: false, env: { HOME: home }, cwd: home })
    const stopped = once(child, 'close')
    try {
      const [line] = await once(child.stdout, 'data')
      assert.equal(JSON.parse(line.toString()).address, '127.0.0.1')
      const lock = join(home, '.daily', 'host.lock')
      assert.equal(JSON.parse(readFileSync(lock, 'utf8')).pid, child.pid)
      child.kill(signal)
      assert.deepEqual(await stopped, [0, null])
      assert.equal(existsSync(lock), false)
    } finally {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
      await stopped
      rmSync(home, { recursive: true, force: true })
    }
  })
}

test('stale PID is replaced under guard and removed on shutdown', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'daily-lock-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  const child = spawn(process.execPath, ['-e', ''], { shell: false })
  await once(child, 'close')
  assert.throws(() => process.kill(child.pid!, 0), { code: 'ESRCH' })
  const lock = join(dataDir, 'host.lock')
  writeFileSync(lock, JSON.stringify({ pid: child.pid }))
  const daemon = await startHostDaemon({ dataDir })
  try {
    assert.equal(JSON.parse(readFileSync(lock, 'utf8')).pid, process.pid)
    await assert.rejects(startHostDaemon({ dataDir }), { code: 'HOST_BUSY' })
  } finally {
    await daemon.close()
  }
  assert.equal(existsSync(lock), false)
})

test('corrupt lock stays untouched and reports a safe conflict', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'daily-lock-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  const path = join(dataDir, 'host.lock')
  for (const value of ['{"pid":', 'null', '{"pid":0}', '']) {
    writeFileSync(path, value)
    await assert.rejects(startHostDaemon({ dataDir }), e => e instanceof HostError &&
      e.code === 'HOST_LOCK_CORRUPT' && e.status === 409 && e.message === '运行锁文件已损坏，请检查后再试。')
    assert.equal(readFileSync(path, 'utf8'), value)
  }
})

test('approval re-scan broadcasts the committed blocked status to home', t => {
  const { host, db, projectId, botId } = fixture(t)
  const draft = proposeGrowth(db, botId, { projectId, title: '复盘', abstractDraft: '青山经验' })
  assert.equal(draft.sanitization_status, 'passed')
  db.prepare('UPDATE projects SET name=? WHERE projectId=?').run('青山', projectId)
  const events: string[] = []
  host.events.subscribe(event => {
    assert.equal(db.isTransaction, false)
    events.push(event.type)
  }, projectId)
  assert.throws(() => reviewGrowth(db, draft.proposalId, { projectId, actor: 'human', decision: 'approve' }),
    { code: 'UNSANITIZED' })
  assert.equal(db.prepare('SELECT sanitization_status FROM bot_growth_proposals').get()!.sanitization_status, 'blocked')
  assert.deepEqual(events, ['home.updated'])
})

test('watchdog caps backoff and refuses a crash loop', () => {
  assert.deepEqual([1,2,3,4,5,6,7,20].map(nextRestartDelayMs), [500,1000,2000,4000,8000,10000,null,null])
})
