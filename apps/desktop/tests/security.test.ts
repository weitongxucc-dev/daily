import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { allowed, partition, security } from '../electron/project-browser.ts'
import { restartDelay } from '../electron/host-supervisor.ts'
import { failure, requestHost, projectResponse } from '../electron/transport.ts'

test('isolated window, strict policy, restricted preload', () => {
  assert.equal(security.contextIsolation, true)
  assert.equal(security.nodeIntegration, false)
  assert.equal(security.sandbox, true)
  assert.equal(security.webSecurity, true)
  const index = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8')
  assert.match(index, /default-src 'self'/)
  assert.doesNotMatch(index, /unsafe-inline|unsafe-eval/)
  const preload = readFileSync(new URL('../dist-electron/preload.cjs', import.meta.url), 'utf8')
  assert.match(preload, /Object.freeze\(api\)/)
  assert.doesNotMatch(preload, /process\.env|node:fs|node:sqlite/)
})

test('project sessions and protocol containment', () => {
  assert.equal(partition('a'), 'persist:daily-project-a')
  assert.notEqual(partition('a'), partition('b'))
  assert.throws(() => partition('../outside'))
  for (const s of ['file:///x','javascript:alert(1)','data:text/plain,x','about:blank','https://u:p@example.invalid','ftp://x','']) {
    assert.equal(allowed(s), false)
  }
  assert.ok(allowed('https://example.invalid'))
  assert.ok(allowed('http://127.0.0.1'))
})

test('bounded exponential recovery then circuit opens', () => {
  assert.deepEqual([1,2,3,4,5,6,7,8].map(restartDelay), [500,1000,2000,4000,8000,10000,null,null])
})

test('reject arbitrary routes, drop raw diagnostics and sensitive fields before IPC', async () => {
  for (const path of ['//example.invalid', '/settings/snapshot', '/projects/../settings', '/meetings?segmentId=1']) {
    await assert.rejects(requestHost('http://127.0.0.1:1', path), { message: failure })
  }
  const data = projectResponse({ name: '正常', env: 'sensitive', secret: 'x', apiKey: 'x', stderr: 'x',
    content: 'sk-example', title: 'C:\\profile', text: '/private/file', spans: [{ detail: 'sensitive' }] })
  assert.deepEqual(data, { name: '正常', content: '已隐藏敏感内容', title: '已隐藏敏感内容',
    text: '已隐藏敏感内容', spans: [{}] })
})

test('business separators survive while absolute paths and diagnostics stay private', () => {
  const plain = ['华东/华南项目', '2026/12/31 前完成 3/5 里程碑', 'A/B 测试方案', '研发/市场协同', '甲\\乙', '/', '\\']
  assert.deepEqual(projectResponse(plain), plain)
  for (const value of ['位置：/Users/alice/report', '("/Volumes/Data/a.db")', 'C:\\Users\\a\\x.env',
    '\\\\srv\\share\\f', 'sk-example', 'ghp_example', 'API_KEY=example', 'stderr', 'traceback']) {
    assert.equal(projectResponse(value), '已隐藏敏感内容')
  }
})

test('only safe user guidance survives unsuccessful HTTP responses', async t => {
  let response = ''
  const server = createServer((_req, res) => res.writeHead(400).end(response))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port
  for (const userMessage of [null, {}, '错误：/Users/alice/report', '错误：API 500', '错误：stderr',
    '失败 sk-example', '错误 C:\\profile', '无法打开 /srv/config', 'Internal error', '']) {
    response = JSON.stringify({ userMessage, details: 'private' })
    await assert.rejects(requestHost(url, '/health'), {message: failure})
  }
  response = '<html>错误</html>'
  await assert.rejects(requestHost(url, '/health'), {message: failure})
  response = JSON.stringify({ userMessage: '请先授权这位助手参与当前项目。', details: 'private' })
  await assert.rejects(requestHost(url, '/health'), {message: '请先授权这位助手参与当前项目。'})
})
