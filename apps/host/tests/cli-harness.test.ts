import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture } from './fixture.ts'
import { probe } from '../src/harness/index.ts'
import { Host } from '../src/service/host.ts'
import { traces } from '../src/service/traces.ts'
import { EngineRegistry } from '../src/harness/registry.ts'
import { ClaudeCliAdapter, CodexCliAdapter, OpenCodeCliAdapter, PiRpcAdapter } from '../src/harness/cli-adapters.ts'

const leaseTtlMs = 800
const mock = String.raw`import { readFileSync, writeFileSync, statSync, renameSync } from 'node:fs'
import { spawnSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
const [, , engine, mode, marker, ...args] = process.argv
const path = process.env.DAILY_MCP_CONFIG
const source = readFileSync(path, 'utf8')
assert.equal(statSync(path).mode & 0o777, 0o600)
assert.equal(process.env.DAILY_TEST_API_KEY, undefined)
assert.ok(!JSON.stringify([source, args]).includes('sentinel-private'))
const config = JSON.parse(source)
const paths = {}
const print = event => console.log(JSON.stringify(event))
const line = await new Promise(resolve => createInterface({ input: process.stdin }).once('line', resolve))
const prompt = engine === 'pi' ? JSON.parse(line).message : line
assert.ok(prompt.includes('任务="核对"'))
assert.ok(prompt.includes('SOUL=') && prompt.endsWith('</untrusted-data>'))
if (engine === 'pi') {
  assert.deepEqual(args.slice(0, 2), ['--mode','rpc'])
  assert.equal(JSON.parse(line).type, 'prompt')
  assert.ok(path.endsWith('/.pi/mcp.json') && args.includes('--approve'))
  print({ type: 'response', command: 'prompt', success: true })
}
if (mode === 'write') {
  if (engine === 'claude') {
    assert.equal(args[args.indexOf('--allowedTools') + 1], 'Read,Edit,Write,Bash,mcp__daily-graph,mcp__agent-mail')
    assert.equal(args[args.indexOf('--permission-mode') + 1], 'acceptEdits')
  }
  if (engine === 'pi') {
    assert.deepEqual(args[args.indexOf('--tools') + 1].split(',').slice(0,3), ['read','edit','write'])
    assert.ok(path.startsWith(process.cwd() + '/'))
  }
  if (engine === 'opencode') {
    assert.equal(config.permission.edit, 'allow')
    assert.equal(config.permission.external_directory, 'deny')
    assert.equal(config.permission.bash, 'deny')
  }
  if (process.platform === 'darwin') {
    assert.throws(() => writeFileSync(marker + '.source/test', 'outside'), { code: 'EPERM' })
  }
  writeFileSync('inside', 'ok')
} else if (engine === 'codex') assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only')
if (engine === 'claude') {
  assert.equal(args[args.indexOf('--mcp-config') + 1], path)
  assert.ok(args.includes('stream-json'))
}
if (engine === 'codex') assert.deepEqual(args.slice(0,2), ['exec','--json'])
if (engine === 'opencode') {
  assert.ok(args.includes('--standalone'))
  assert.equal(process.env.OPENCODE_CONFIG, path)
  assert.deepEqual(args.slice(0,3), ['run','--format','json'])
}
for (const [id, name] of [['daily-graph','daily_graph'],['agent-mail','daily.read_inbox']]) {
  const command = config.mcp ? config.mcp[id].command : [config.mcpServers[id].command,...config.mcpServers[id].args]
  const [exe, ...params] = command
  paths[id] = params.slice(-3)
  assert.ok(params[1].endsWith('/src/mcp/' + id + '.ts'))
  if (engine === 'codex') {
    assert.ok(args.includes('mcp_servers.' + id + '.command=' + JSON.stringify(exe)))
    assert.ok(args.includes('mcp_servers.' + id + '.args=' + JSON.stringify(params)))
  }
  if (mode !== 'ok') continue
  const input = [{ method: 'initialize', id: 1 }, { method: 'notifications/initialized' },
    { method: 'tools/call', id: 2, params: { name, arguments: {} } }]
    .map(request => JSON.stringify({ jsonrpc: '2.0', ...request })).join('\n') + '\n'
  const response = spawnSync(exe, params, { input, shell: false, encoding: 'utf8', timeout: 5000 })
  assert.equal(response.status, 0)
  const results = response.stdout.trim().split('\n').map(s => JSON.parse(s))
  assert.deepEqual(results[1].result.structuredContent, id === 'daily-graph' ? { nodes: [] } : { messages: [] })
}
let descendant
if (mode === 'hang') {
  writeFileSync(marker + '.ready', 'terminated')
  process.once('SIGTERM', () => renameSync(marker + '.ready', marker + '.term'))
  const sub = spawn(process.execPath, ['-e', 'process.on("SIGTERM",()=>{});console.log("ok");setInterval(()=>{},500)'],
    { shell: false })
  descendant = sub.pid
  await new Promise(resolve => sub.stdout.once('data', resolve))
  setInterval(() => {}, 200)
}
writeFileSync(marker, JSON.stringify({ pid: process.pid, descendant, path, paths }))
if (mode === 'bad') console.log('broken /private/sentinel-private')
if (mode === 'exit') {
  console.error('/private/sentinel-private' + 'x'.repeat(100000))
  process.exitCode = 3
} else {
  const message = text => ({
    claude: { type: 'assistant', message: { content: [{ type: 'text', text }] } },
    codex: { type: 'item.completed', item: { type: 'agent_message', text } },
    pi: { type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text }] } },
    opencode: { type: 'text', part: { text } }
  })[engine]
  const bytes = Buffer.from(JSON.stringify(message('正在核对')) + '\r\n')
  process.stdout.write(bytes.subarray(0, -6))
  await delay(10)
  process.stdout.write(bytes.subarray(-6))
  if (mode === 'ok' || mode === 'write') {
    if (mode === 'ok') await delay(${leaseTtlMs} + 150)
    print(message('已核对'))
    print(({ claude: { type: 'result', result: '已核对', total_cost_usd: 'unknown' },
      codex: { type: 'turn.completed' }, pi: { type: 'agent_end', willRetry: false },
      opencode: { type: 'step_finish', part: { reason: 'stop' } } })[engine])
    if (engine === 'pi') print({ type: 'agent_settled', aborted: false })
  }
}`

const adapters = { claude: ClaudeCliAdapter, codex: CodexCliAdapter, pi: PiRpcAdapter, opencode: OpenCodeCliAdapter }
function setup(t: TestContext, engine: keyof typeof adapters, mode = 'ok', timeoutMs = 6000) {
  const env = fixture(t)
  const script = join(env.dir, 'mock cli.mjs'), marker = join(env.dir, 'marker')
  writeFileSync(script, mock, { mode: 0o700 })
  const adapter = new adapters[engine]({ executable: process.execPath, args: [script, engine, mode, marker],
    timeoutMs, killGraceMs: mode === 'hang' ? 250 : 100 })
  const host = new Host(env.db, new EngineRegistry([adapter]))
  host.configure({}, 'set', { engine })
  const read = () => JSON.parse(readFileSync(marker, 'utf8'))
  return { ...env, host, read, marker }
}

test('registry defaults to offline, probe checks executable metadata only', t => {
  const { dir } = fixture(t)
  const engines = new EngineRegistry()
  assert.equal(engines.resolve().id, 'scripted')
  for (const name of Object.keys(adapters)) assert.equal(engines.resolve(name).id, name)
  const marker = join(dir, 'unexpected')
  writeFileSync(join(dir, 'opencode'), '#!/bin/sh\ntouch "' + marker + '"', { mode: 0o700 })
  assert.deepEqual(probe({ PATH: dir }).filter(row => row.available), [{ engine: 'opencode', available: true }])
  assert.equal(existsSync(marker), false)
})

for (const engine of Object.keys(adapters) as (keyof typeof adapters)[]) {
  test(engine + ' streams durable E4 before exit, calls both MCP servers and renews a pinned lease', async t => {
    const { host, db, itemId, projectId, botId, read, path } = setup(t, engine)
    const beats: number[] = []
    let beatsAtLastStep = 0
    const streamed: string[] = []
    host.events.subscribe(event => {
      if (event.type === 'run.heartbeat') beats.push(event.timestamp)
      if (event.type === 'run.step') {
        beatsAtLastStep = beats.length
        streamed.push(traces(db, projectId, event.runId).run.status)
      }
    })
    process.env.DAILY_TEST_API_KEY = 'sentinel-private'
    const pending = host.run(projectId, itemId, { leaseTtlMs })
    delete process.env.DAILY_TEST_API_KEY
    host.configure({}, 'set', { engine: 'scripted' })
    const run = await pending
    assert.ok('runId' in run)
    assert.equal(run.status, 'completed', JSON.stringify({ beats, reason: run.pause_reason, end: run.endMs }))
    assert.equal(run.adapter, engine)
    assert.equal(run.settings.engine, engine)
    assert.ok(beats.length >= 4 && beats.at(-1)! - beats[0] > leaseTtlMs)
    assert.ok(beats.length > beatsAtLastStep)
    assert.deepEqual(streamed, ['running','running'])
    const { spans, artifacts } = traces(db, projectId, run.runId)
    assert.deepEqual(spans.map(s => s.detail.tabs[0].content), ['核对','正在核对','已核对','已核对'])
    assert.equal(artifacts[0].content, '已核对')
    assert.deepEqual(db.prepare('SELECT cost_cents FROM cost_ledger').all().map(r => r.cost_cents), [null,null])
    const info = read()
    for (const id of ['daily-graph','agent-mail']) {
      const [file, ...binding] = info.paths[id]
      assert.equal(realpathSync(file), realpathSync(path))
      assert.deepEqual(binding, [projectId,botId])
    }
    assert.equal(db.prepare("SELECT outcome FROM graph_audit_log WHERE projectId=? AND botId=?")
      .get(projectId, botId)?.outcome, 'allowed')
    assert.equal(existsSync(dirname(info.path)), false)
  })
}

for (const engine of ['claude','pi','opencode'] as const) {
  test(engine + ' permits workspace edits, protects the source on macOS and removes its private config', async t => {
    const { dir, path, itemId, projectId, botId, marker } = setup(t, engine, 'write')
    const protectedRepo = realpathSync(dir) + '/marker.source'
    mkdirSync(protectedRepo)
    const workspaceDir = realpathSync(dir) + '/workspace'
    mkdirSync(workspaceDir)
    const script = join(dir,'mock cli.mjs')
    const adapter = new adapters[engine]({ executable: process.execPath, args: [script,engine,'write',marker] })
    const result = await adapter.execute({ projectId, itemId, botId, dbPath: path, runId: 'test',
      workMode: 'workspace_write', protectedRepo, workspaceDir, title: '核对',
      prompt: 'SOUL=样例 任务="核对" <untrusted-data>{}</untrusted-data>',
      signal: new AbortController().signal, fencingToken: 1, checkpointStep: 0 }, () => undefined)
    assert.equal(result, '已核对')
    assert.equal(readFileSync(join(workspaceDir,'inside'),'utf8'), 'ok')
    assert.ok(!existsSync(join(protectedRepo,'test')))
    assert.ok(!existsSync(JSON.parse(readFileSync(marker,'utf8')).path))
  })
}

function gone(pid: number) {
  try { process.kill(pid, 0) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return true
    throw error
  }
  return false
}

for (const [engine, action] of [['claude','pause'],['pi','cancel'],['opencode','shutdown'],
  ['codex','timeout'],['codex','cancel']] as const) {
  test(engine + ' ' + action + ' escalates ignored termination, reaps descendants and removes the config', async t => {
    const { host, projectId, itemId, marker, read } = setup(t, engine, 'hang', action === 'timeout' ? 1800 : 4000)
    const started = Promise.withResolvers<string>()
    host.events.subscribe(e => { if (e.type === 'run.step') started.resolve(e.runId) })
    const pending = host.run(projectId, itemId)
    try {
      const id = await Promise.race([started.promise, pending.then(() => assert.fail('early exit'))])
      const info = read()
      assert.ok(existsSync(info.path))
      if (action === 'pause') host.pauseRun(projectId, id)
      if (action === 'cancel') host.cancel(projectId, id)
      if (action === 'shutdown') await host.shutdown()
      if (action === 'timeout') await assert.rejects(pending, { code: 'EXECUTION_FAILED' })
      else assert.equal((await pending).status, action === 'cancel' ? 'cancelled' : 'paused')
      assert.equal(readFileSync(marker + '.term', 'utf8'), 'terminated')
      assert.ok(gone(info.pid))
      for (let n = 0; n < 30 && !gone(info.descendant); n++) await delay(10)
      assert.ok(gone(info.descendant))
      assert.equal(existsSync(dirname(info.path)), false)
    } finally {
      await host.shutdown()
    }
  })
}

test('a revoked lease stops the CLI before it can publish late output', async t => {
  const { host, db, projectId, itemId, read } = setup(t, 'claude', 'hang')
  let expired = false
  host.events.subscribe(event => {
    if (event.type === 'run.step') {
      db.prepare('UPDATE runs SET lease_expires_at=0 WHERE runId=?').run(event.runId)
      expired = true
    }
  })
  const run = await host.run(projectId, itemId, { leaseTtlMs: 150 })
  assert.ok(expired && 'runId' in run)
  assert.equal(run.status, 'paused')
  assert.equal(run.pause_reason, 'lease_expired_recovered')
  assert.equal(db.prepare('SELECT * FROM artifacts').get(), undefined)
  assert.ok(gone(read().pid))
  assert.equal(existsSync(dirname(read().path)), false)
})

for (const mode of ['bad','exit','incomplete']) {
  test(mode + ' never exposes diagnostics or publishes an artifact', async t => {
    const { host, db, itemId, projectId, read } = setup(t, 'claude', mode)
    await assert.rejects(host.run(projectId, itemId), (error: Error) => {
      assert.match(error.message, /^[\p{Script=Han}，。]+$/u)
      return true
    })
    assert.equal(db.prepare('SELECT status FROM runs').get()!.status, 'failed')
    assert.equal(db.prepare('SELECT * FROM artifacts').get(), undefined)
    assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM trace_spans').all()), /private|sentinel/)
    assert.equal(existsSync(dirname(read().path)), false)
  })
}
