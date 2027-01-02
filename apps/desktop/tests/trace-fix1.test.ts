import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { HostSupervisor } from '../electron/host-supervisor.ts'
import { events, requestHost, type TraceData } from '../electron/transport.ts'
import { appendStep } from '../../host/src/service/traces.ts'

const diagnostics = [
  'HTTP/1.1 500 Internal Server Error', 'HTTP/1.1 404 Not Found', 'HTTP/2 503', 'HTTP/2 429',
  'HTTP 5xx', 'HTTP 4xx', 'HTTP 状态码 500', 'API 返回 503', '接口返回 500', 'API 502',
  'status 500', 'Error 500', '错误码 500', '状态码：503', '500 Internal Server Error',
  '502 Bad Gateway', '503 Service Unavailable', '504 Gateway Timeout', '404 Not Found',
  '400 Bad Request', '401 Unauthorized', '403 Forbidden', '429 Too Many Requests',
  'Internal Server Error', 'Bad Gateway', 'Service Unavailable', 'Gateway Timeout', 'Not Found',
  'Bad Request', 'Unauthorized', 'Forbidden', 'Too Many Requests',
  'exit_code', 'exit-code', 'exit code', 'stack trace', 'HTTP 500', 'API 500',
  '出现错误码：500', '查询接口返回：503', 'API 报错 500', '请求失败 502', 'API status: 503',
  '接口错误 500 次', 'HTTP/2 5XX', 'ＡＰＩ：５０２', 'HTTP/1.1 4\u200b04'
]
const business = [
  '调用 API 500 次批量核对记录', 'API 400 条数据已核对', '建议/dev/ops 分组', 'token: 尚未设置',
  '核对 500 笔报销记录', 'cookie: 需要用户同意', '比例 a:/b 待定', 'https://example.com/docs/Users/guide',
  'GET /api/orders', '华东/华南项目', '2026/12/31 前完成 3/5 里程碑', 'API 5000 次',
  ...Array.from('次条个元笔人天页行件组份%', unit => 'API 500' + unit)
]

test('real trace projection distinguishes status diagnostics from Chinese business quantities', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-trace-fix1-'))
  const host = new HostSupervisor(dir)
  t.after(async () => { await host.stop(); rmSync(dir, {recursive:true, force:true}) })
  const url = await host.start()
  const post = <T>(path: string, body: object) => requestHost(url, path, 'POST', body) as Promise<T>
  const {projectId} = await post<{projectId:string}>('/projects', {name:'轨迹安全核对'})
  await requestHost(url, '/bots', 'PATCH', {projectId, botId:'fdeer', member:true})
  const {itemId} = await post<{itemId:string}>('/work-items',
    {projectId, title:'核对票据', executorMode:'single_bot', botId:'fdeer'})
  const stream = events(url, AbortSignal.timeout(10000))
  assert.equal((await stream.next()).value, 'connected')
  const {runId} = await post<{runId:string}>('/work-items/' + itemId + '/runs', {projectId})
  for await (const type of stream) if (type === 'run.completed') break

  const db = new DatabaseSync(join(dir, 'daily.sqlite'))
  try {
    for (const text of [...diagnostics, ...business]) appendStep(db, projectId, runId, 'peer', text, text)
  } finally { db.close() }
  const trace = await requestHost(url, '/traces/' + runId + '?projectId=' + projectId) as TraceData
  const rows = trace.spans.filter(s => s.role === 'peer')
  assert.equal(rows.length, diagnostics.length + business.length)
  for (const [label, group, expected] of [
    ['redaction', rows.slice(0, diagnostics.length), diagnostics.map(() => '已隐藏敏感内容')],
    ['preservation', rows.slice(diagnostics.length), business]
  ] as const) {
    await t.test(label, () => {
      assert.deepEqual(group.map(s => [s.title, s.detail.tabs[0].content, s.detail.metadata[0].value]),
        expected.map(text => [text, text, text]))
    })
  }
})
