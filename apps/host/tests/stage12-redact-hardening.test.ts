import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { redact } from '../src/errors.ts'
import { bindRepo } from '../src/harness/worktree.ts'
import { listen } from '../src/server.ts'
import { assembleContext } from '../src/service/context.ts'
import { createDocument, documents, copySanitizedExcerptToProject } from '../src/service/documents.ts'
import { prAction } from '../src/service/engineering.ts'
import { saveFact } from '../src/service/graph.ts'
import { parseFile } from '../src/service/parser.ts'
import { search } from '../src/service/search.ts'
import { proposeSkill, skills } from '../src/service/skills.ts'
import { fixture, Pending } from './fixture.ts'

const route = 'GET /api/orders 返回订单列表'
const url = 'https://example.com/docs/v1'

test('redaction leaves public URLs, routes, code, prose and unrelated keys intact', () => {
  for (const text of [url, route, 'const re = /foo/g', '// 审批通过', '项目/任务',
    '2026/12/31', '3/5', 'compass: north', 'bypass=false']) {
    assert.equal(redact(text), text)
  }
})

test('local paths including disguised and relative forms are hidden', () => {
  const paths = ['/etc/passwd','//etc/passwd','../etc/passwd','..\\Users\\me\\a','~/.ssh/id_rsa',
    'C:\\Users\\me\\a','file:///tmp/a','／etc／passwd','/et\u200bc/passwd','\\\\server\\share\\a']
  for (const path of paths) assert.equal(redact('读取 ' + path + ' 完成'), '读取 【已隐藏】 完成')
})

test('structured credentials are removed from output', () => {
  const examples = ['AKIAIOSFODNN7EXAMPLE','xoxb-123456-abcdef',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig123','passwd=abc','secret_key: xyz',
    'Bearer tokenValue','pwd=abc','pass: abc','private-key=abc','access_key=abc','client_secret=abc']
  for (const example of examples) assert.equal(redact(example), '【已隐藏】')
})

test('a skill can reference API documentation and slash-delimited examples', t => {
  const { db, projectId } = fixture(t)
  const body = [url, route, '// 审批通过', '项目/任务'].join('\n')
  const content = '---\nname: orders\ndescription: 订单查询\n---\n' + body
  const draft = proposeSkill(db, { projectId, scope: 'project', content })
  assert.equal(draft.status, 'draft')
  const record = skills(db, projectId, String(draft.skillId))
  assert.ok(!Array.isArray(record))
  assert.equal(record.body, body)
})

test('a public route survives document read, search, and explicitly confirmed context', async t => {
  const { db, projectId, botId, itemId } = fixture(t)
  const location = { projectId, scope: 'project' as const }
  const doc = createDocument(db, { ...location, title: '订单', content: route })
  const record = documents(db, location, doc.documentId)
  assert.ok(!Array.isArray(record))
  assert.equal(record.chunks[0].content, route)
  const hits = search(db, { ...location, q: '/api/orders' })
  assert.equal(hits.length, 1)
  assert.equal(hits[0].snippet, route)
  // Documents alone are local-only. A confirmed fact is an authorized context source.
  assert.ok(!(await assembleContext(db, projectId, botId, itemId)).includes(route))
  saveFact(db, projectId, { actor: 'human', section: 'systems', confirmationTier: 'confirmed_fact',
    content: route, provenanceRefs: [doc.documentId] })
  assert.ok((await assembleContext(db, projectId, botId, itemId)).includes(route))
})

test('sensitive JSON values stay hidden on read, search and copy while notes remain reusable', t => {
  const { db, projectId } = fixture(t)
  const personal = { scope: 'personal' as const }
  const keys = ['passwd','private_key','cookie','client_secret','accessKey','secret-key','appCredential',
    'userSession','jwt','signature','refresh_token','authorization','api_key','password','secret']
  const fields = Object.fromEntries(keys.map((key,i) => [key, 'confidential-' + i]))
  const note = '公开的使用说明'
  const doc = createDocument(db, { ...personal, filename: 'config.json',
    content: JSON.stringify({ ...fields, nested: { session: [{ value: 'confidential-nested' }] }, note }) })
  const record = documents(db, personal, doc.documentId)
  assert.ok(!Array.isArray(record))
  assert.doesNotMatch(JSON.stringify([doc,record]), /confidential/)
  assert.equal(record.chunks.at(-1)!.content, note)
  assert.deepEqual(search(db, { ...personal, q: 'confidential' }), [])
  assert.equal(search(db, { ...personal, q: '使用说明' })[0].snippet, note)
  const copy = (excerpt: string) => copySanitizedExcerptToProject(db, doc.documentId, { projectId, excerpt })
  for (const value of [...Object.values(fields),'confidential-nested']) {
    assert.throws(() => copy(value), { status: 403 })
  }
  assert.equal(copy(note).chunks[0].content, note)
})

test('XML decodes uppercase and lowercase hexadecimal entities together', () => {
  assert.equal(parseFile('a.xml', '&#X41;&#x4e2d;').chunks[0].content, 'A中')
})

function repository(t: TestContext, name: string) {
  const adapter = new Pending()
  const ctx = fixture(t, adapter)
  const root = join(ctx.dir, name)
  mkdirSync(root)
  const git = (...args: string[]) => execFileSync('git', args, { shell: false, cwd: root, input: '',
    stdio: 'pipe', encoding: 'utf8', env: { PATH: process.env.PATH, HOME: ctx.dir, GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'test@example.invalid' } }).trim()
  git('init','--initial-branch=main','--template=')
  git('update-ref','HEAD',git('commit-tree',git('mktree'),'-m','fixture'))
  git('remote','add','origin','https://github.com/example/offline.git')
  bindRepo(ctx.db, ctx.projectId, { path: root })
  return { ...ctx, root, adapter }
}

test('a PR comment containing an API route reaches the injected runner unchanged', async t => {
  const { host, projectId, itemId, adapter } = repository(t, 'orders')
  const body = '修复 /api/orders 超时'
  const calls: string[][] = []
  host.gh = async args => { calls.push(args); return 'ok' }
  const { runId, fencingToken } = host.startRun(projectId, itemId)
  try {
    const result = await prAction(host, projectId, { actor: 'human', action: 'comment', runId,
      fencingToken, number: 7, idempotencyKey: 'order-fix', body })
    assert.equal(result.status, 'succeeded')
    assert.deepEqual(calls, [['pr','comment','--repo','example/offline','7','--body=' + body]])
  } finally {
    adapter.release()
    await host.shutdown()
  }
})

test('terminal rejects a comma in the bound root before launch with a clean HTTP error', async t => {
  const { host, root, projectId, itemId } = repository(t, 'one,two')
  writeFileSync(join(root,'task.cjs'), "console.log('started')")
  const server = await listen(host)
  try {
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const response = await fetch('http://127.0.0.1:' + address.port + '/projects/' + projectId + '/terminals', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor: 'human', itemId, command: 'node', args: ['task.cjs'] })
    })
    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { code: 'INVALID_INPUT', userMessage: '当前项目路径不支持在此启动终端。' })
  } finally {
    server.closeAllConnections()
    server.close()
    await host.shutdown()
  }
})

test('terminal survives the model deadline and waits for real exit after output closes', { timeout: 5000 }, async t => {
  const { host, root, projectId, itemId } = repository(t, 'long-task')
  writeFileSync(join(root,'task.cjs'), `
    process.stdout.end('ready\\n')
    setTimeout(() => process.exit(0), 150)
  `)
  try {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { terminalId } = host.terminals.start(projectId, {
      actor: 'human', itemId, command: 'node', args: ['task.cjs']
    })
    // Only the host clock advances. The real child still has to finish normally.
    t.mock.timers.tick(600_001)
    t.mock.timers.reset()
    const read = () => host.terminals.read(projectId, terminalId)
    while (read().state === 'running') await delay(10)
    assert.equal(read().state, 'completed')
    assert.equal(read().output[0].text, 'ready')
  } finally {
    await host.shutdown()
  }
})
