import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { listen } from '../src/server.ts'
import { assembleContext } from '../src/service/context.ts'
import { saveFact } from '../src/service/graph.ts'
import { parseFile } from '../src/service/parser.ts'
import { parseSkill } from '../src/service/skills.ts'
import { fixture, Pending } from './fixture.ts'

const human = { actor: 'human' }
const sensitive = /stderr|\/etc\/|\/Users\/|token=|hiddenValue|privateDetail|\bstack\b/i

async function setup(t: TestContext) {
  const adapter = new Pending()
  const ctx = fixture(t, adapter)
  const { host, projectId, dir } = ctx
  host.gh = async () => { throw new Error('unexpected provider request') }
  const server = await listen(host)
  t.after(async () => {
    adapter.release()
    server.closeStreams()
    server.closeAllConnections()
    server.close()
    await host.shutdown()
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  const base = '/projects/' + projectId
  async function call(path: string, data?: unknown, status = 200) {
    const res = await fetch(origin + path, { method: data ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    const text = await res.text()
    assert.equal(res.status, status, path + ' ' + text)
    assert.doesNotMatch(text, sensitive)
    assert.ok(!text.includes(dir))
    return JSON.parse(text)
  }
  async function repo() {
    const root = join(dir,'work')
    mkdirSync(root)
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, shell: false,
      stdio: 'pipe', input: '', encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir,
        GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Tester', GIT_AUTHOR_EMAIL: 'test@example.invalid',
        GIT_COMMITTER_NAME: 'Tester', GIT_COMMITTER_EMAIL: 'test@example.invalid' } }).trim()
    git('init','--initial-branch=main','--template=')
    git('remote','add','origin','https://github.com/example/offline.git')
    writeFileSync(join(root,'tracked'),'original\n')
    git('add','tracked')
    const sha = git('commit-tree',git('write-tree'),'-m','fixture')
    git('update-ref','refs/heads/main',sha)
    await call(base + '/repo', { path: root })
    return { root, sha }
  }
  return { ...ctx, call, base, origin, repo, adapter }
}

test('technical material stays searchable locally without exporting unsafe chunks or nulls', async t => {
  const { db, call, projectId } = await setup(t)
  const content = '日志 /etc/nginx/conf stderr token=hiddenValue'
  const doc = await call('/documents', { scope: 'personal', title: '日志', content })
  assert.equal(doc.parseStatus, 'parsed')
  assert.equal(db.prepare('SELECT content FROM document_chunks').get()!.content, content)
  await call('/documents/' + doc.documentId + '?scope=personal')
  await call('/documents/' + doc.documentId + '/copy-excerpt', { projectId, excerpt: content }, 400)
  await call('/documents/' + doc.documentId + '/copy-excerpt', { projectId, excerpt: 'hiddenValue' }, 403)
  await call('/documents', { scope: 'personal', filename: 'a.json', content: '{"token":"hiddenValue"}' })
  assert.deepEqual(await call('/search?q=hiddenValue'), [])
  assert.deepEqual(await call('/search?q=日志'), [])
  assert.equal(parseFile('a.xml','&#x41;&#x4e2d;').chunks[0].content, 'A中')
  assert.deepEqual(parseFile('a.json','[null,false]').chunks, [{ anchor: '#/1', content: 'false' }])
})

test('blind review redacts historical facts and ignores rejected locked edits', async t => {
  const { host, db, projectId, call, itemId, botId } = await setup(t)
  host.patchBot('ziyan', { active: true })
  host.patchBot('ziyan', { projectId, member: true })
  const fact = { section: 'org', confirmationTier: 'confirmed_fact', provenanceRefs: ['原件'],
    content: '确认路径 /etc/nginx/a token=hiddenValue' }
  const { blockId } = saveFact(db, projectId, { ...fact, actor: 'human', humanLocked: true })
  const chat = await call('/conversations', { projectId, scope: 'project', title: '方案' })
  const url = '/conversations/' + chat.conversationId
  const review = url + '/blind-review?projectId=' + projectId + '&reviewerBotId='
  assert.match((await call(review + 'ziyan')).facts[0].content, /确认路径/)
  await call(review + 'fdeer', undefined, 403)
  assert.doesNotMatch(await assembleContext(db, projectId, botId, itemId), sensitive)
  assert.throws(() => saveFact(db, projectId, { ...fact, blockId, botId, actor: 'ai', content: '覆盖' }),
    { code: 'HUMAN_LOCKED' })
  const next = await call(url + '?projectId=' + projectId)
  assert.equal(next.factRev, chat.factRev)
  assert.equal(next.factDeltaPending, false)
})

const skill = (description: string, name = 'verify') =>
  '---\nname: ' + name + '\ndescription: "' + description + '"\n---\n# 不得注入正文'

test('explicit imports and scoped arbitration, a disabled winner blocks fallback without permission changes', async t => {
  const { call, projectId, dir, db, host, botId, itemId, other } = await setup(t)
  const policy = host.settings({ projectId, itemId })
  for (const name of ['../bad','bad/child','bad\\child','..']) assert.throws(() => parseSkill(skill('a', name)))
  const directory = join(dir,'verify')
  mkdirSync(directory)
  writeFileSync(join(directory,'SKILL.md'), skill('导入'))
  assert.deepEqual(await call('/skills'), [])
  await call('/skills/import', { directory }, 403)
  symlinkSync(directory,join(dir,'alias'))
  await call('/skills/import', { directory: join(dir,'alias'), confirmed: true }, 400)
  const index = (id = projectId) => call('/skills/index?projectId=' + id)
  const review = (id: string, decision: string, scope = {}) =>
    call('/skills/' + id + '/review', { ...human, decision, ...scope })
  for (const [scope,description] of [['system','内置'],['imported','导入'],['personal','个人'],['project','项目']]) {
    const local = scope === 'project' ? { projectId } : {}
    const proposal = scope === 'imported' ? await call('/skills/import', { directory, confirmed: true })
      : await call('/skills', { scope, ...local, content: skill(description) })
    assert.equal(proposal.status, 'draft')
    await review(proposal.skillId, 'approve', local)
    assert.deepEqual(await index(), [{ name: 'verify', description }])
    if (scope === 'project') {
      const load = '/skills/load/verify?projectId=' + projectId
      assert.match((await call(load)).body, /不得注入正文/)
      const prompt = await assembleContext(db, projectId, botId, itemId)
      assert.match(prompt, /"name":"verify","description":"项目"/)
      assert.doesNotMatch(prompt, /不得注入正文/)
      await call('/skills/' + proposal.skillId + '?projectId=' + other, undefined, 403)
      await review(proposal.skillId, 'disable', local)
      await call(load, undefined, 403)
      assert.deepEqual(await index(), [])
      assert.equal((await index(other))[0].description, '个人')
    }
  }
  assert.deepEqual(host.settings({ projectId, itemId }), policy)
})

test('feedback is a project-bound proposal until a human approves it', async t => {
  const { projectId, call, other } = await setup(t)
  const { messages } = await call('/conversations', { projectId, scope: 'project', message: '核对' })
  for (const rating of ['👍','👎']) {
    const input = { projectId, messageId: messages[0].messageId, rating, content: skill('核实') }
    await call('/skills/feedback', { ...input, projectId: other }, 403)
    const draft = await call('/skills/feedback', input)
    assert.equal(draft.status, 'draft')
    const route = '/skills/' + draft.skillId + '/review'
    await call(route, { actor: 'ai', projectId, decision: 'approve' }, 403)
    assert.deepEqual(await call('/skills/index?projectId=' + projectId), [])
    await call(route, { ...human, projectId, decision: rating === '👍' ? 'reject' : 'approve' })
  }
  assert.equal((await call('/skills/index?projectId=' + projectId)).length, 1)
})

test('review-before-install connector policy rejects secrets, shell, Feishu writes and cross-project review', async t => {
  const { call, base, other } = await setup(t)
  const path = base + '/connectors', foreign = '/projects/' + other + '/connectors'
  const request = { name: '日程', provider: 'Feishu', permission: 'read_only', scopes: ['calendar:read'] }
  for (const bad of [{ token: 'hiddenValue' }, { name: 'token=hiddenValue' }, { shell: Boolean(1) },
    { command: 'sh -c ls' }, { name: 'user;ls' }]) await call(path, { ...request, ...bad }, 400)
  await call(path, { ...request, permission: 'write_approval' }, 403)
  await call(path, { ...request, scopes: ['document:write'] }, 403)
  const connector = await call(path, request)
  assert.equal(connector.status, 'pending_review')
  const review = '/' + connector.connectorId + '/review'
  const approve = { ...human, decision: 'approve' }
  await call(path + review, { ...approve, actor: 'ai' }, 403)
  await call(foreign + review, approve, 403)
  assert.deepEqual(await call(foreign), [])
  assert.equal((await call(path + review, approve)).status, 'enabled')
  await call(path + review, { ...human, decision: 'disable' })
  await call(path + review, { actor: 'ai', decision: 'enable' }, 403)
})

test('task terminal emits scoped SSE and retains only its bounded sanitized tail', { timeout: 6000 }, async t => {
  const { call, repo, base, origin, itemId, projectId, host, other } = await setup(t)
  const { root } = await repo()
  const path = base + '/terminals'
  const request = { ...human, itemId, command: 'node', args: ['task.cjs'] }
  await call(path, { ...request, cwd: root }, 400)
  await call(path, { ...request, args: ['../x.js'] }, 400)
  await call(path, { ...request, command: 'sh' }, 400)
  await call('/projects/' + other + '/terminals', request, 403)
  writeFileSync(join(root,'task.cjs'), `
    for(let i=0;i<160;i++) console.log(i)
    console.error('privateDetail')
    console.log(process.cwd())
    console.log('stderr token=hiddenValue')
    console.log('env '+Object.keys(process.env).sort().join(','))
  `)
  const leaked: string[] = []
  for (const scope of [other,undefined]) host.events.subscribe(e => leaked.push(e.type), scope)
  process.env.DAILY_TEST_SECRET = 'hiddenValue'
  t.after(() => { delete process.env.DAILY_TEST_SECRET })
  const feed = await fetch(origin + '/events?projectId=' + projectId)
  const reader = feed.body!.pipeThrough(new TextDecoderStream()).getReader()
  const { terminalId } = await call(path, request)
  let stream = ''
  while (!stream.includes('event: terminal.exit')) stream += (await reader.read()).value
  await reader.cancel()
  assert.match(stream, /event: terminal.output/)
  assert.doesNotMatch(stream, sensitive)
  assert.ok(!stream.includes(root))
  assert.ok(!leaked.some(type => type.startsWith('terminal.')))
  const result = await call(path + '/' + terminalId)
  assert.equal(result.state, 'completed')
  assert.equal(result.output.length, 128)
  const env = result.output.at(-1).text
  assert.match(env, /^env LC_ALL,PATH(,__CF_USER_TEXT_ENCODING)?$/)
  assert.doesNotMatch(env, /DAILY_TEST_SECRET/)
  assert.equal(result.output[0].seq, result.seq - 127)
  await call('/projects/' + other + '/terminals/' + terminalId, undefined, 403)
})

for (const action of ['stop','shutdown','disable']) {
  test(action + ' reaps a termination-resistant task process', { timeout: 6000 }, async t => {
    const { repo, call, base, host, itemId, projectId, botId } = await setup(t)
    const { root } = await repo()
    writeFileSync(join(root,'hang.cjs'), `
      process.on('SIGTERM',()=>require('node:fs').writeFileSync('signal','received'))
      console.log(process.pid)
      setInterval(()=>{},500)
    `)
    const path = base + '/terminals'
    const { terminalId } = await call(path, { ...human, itemId, command: 'node', args: ['hang.cjs'] })
    const url = path + '/' + terminalId
    const read = () => host.terminals.read(projectId, terminalId)
    while (!read().seq && read().state === 'running') await delay(10)
    const pid = Number(read().output[0].text)
    assert.ok(pid > 1)
    if (action === 'shutdown') await host.shutdown()
    else if (action === 'stop') await call(url + '/stop', {})
    else {
      host.patchBot(botId, { projectId, member: false })
      while (read().state === 'running') await delay(10)
    }
    assert.equal(read().state, 'stopped')
    assert.equal(readFileSync(join(root,'signal'),'utf8'), 'received')
    assert.throws(() => process.kill(pid,0), { code: 'ESRCH' })
  })
}

test('real local diff, remote records, atomic refresh and new head invalidate green checks', async t => {
  const { host, call, repo, base, other } = await setup(t)
  const { root, sha } = await repo()
  writeFileSync(join(root,'tracked'),'edited\n')
  const diff = await call(base + '/repo/diff')
  assert.equal(diff.headSha, sha)
  assert.equal(diff.branch, 'main')
  assert.match(diff.summary,/1 insertion/)
  assert.equal(diff.status.changed,1)
  let headRefOid = sha
  const row = { number: 8, state: 'OPEN', title: '处理 /etc/log token=hiddenValue' }
  host.gh = async args => {
    assert.equal(args[3],'example/offline')
    return JSON.stringify([args[0] === 'issue' ? row : { ...row, headRefOid,
      statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }] }])
  }
  await call(base + '/issues/sync', {})
  assert.equal((await call(base + '/issues'))[0].number,8)
  await call('/projects/' + other + '/issues', undefined, 403)
  const sync = async () => (await call(base + '/prs/sync', {}))[0].ciStatus
  assert.equal(await sync(),'passed')
  headRefOid = 'a'.repeat(40)
  assert.equal(await sync(),'pending')
  assert.equal((await call(base + '/prs'))[0].headSha,headRefOid)
  assert.equal(await sync(),'passed')
  host.gh = async () => { throw Error('privateDetail') }
  await call(base + '/prs/sync', {}, 502)
  assert.equal((await call(base + '/prs'))[0].ciStatus,'passed')
  await call(base + '/repo', { path: root })
  assert.deepEqual(await call(base + '/prs'),[])
})

test('PR write persisted before execution, timeout pauses for reconciliation with zero replay', async t => {
  const { repo, host, call, base, projectId, itemId, adapter } = await setup(t)
  await repo()
  const { runId, fencingToken } = host.startRun(projectId,itemId)
  host.gh = async () => 'created'
  const create = { ...human, runId, fencingToken, action: 'create', idempotencyKey: 'new',
    title: '审查', body: '说明', head: 'feature/one' }
  assert.equal((await call(base + '/prs/action', create)).status, 'succeeded')
  let calls = 0, pending = false
  host.gh = async () => {
    calls++
    pending = host.toolAttempts(projectId,'pending').length === 1
    return new Promise(() => {})
  }
  const action = { ...human, runId, fencingToken, action: 'comment', idempotencyKey: 'once',
    number: 8, body: '请核对', timeoutMs: 15 }
  const path = base + '/prs/action'
  await call(path, { ...action, actor: 'ai' }, 403)
  assert.equal((await call(path, action)).status,'unknown')
  await call(path, action, 409)
  assert.throws(() => host.resumeRun(projectId,runId), { code: 'RECONCILE_REQUIRED' })
  assert.equal(host.toolAttempts(projectId).length,1)
  assert.equal(calls,1)
  assert.ok(pending)
  adapter.release()
  await host.shutdown()
})
