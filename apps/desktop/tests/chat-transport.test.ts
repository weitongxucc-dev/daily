import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { failure, projectResponse, requestHost, safeMessage, type Method } from '../electron/transport.ts'

test('chat bridge allows only the scoped dialogue operations and metadata reads', async t => {
  const seen: string[] = []
  const server = createServer((req, res) => {
    seen.push(req.method + ' ' + req.url)
    res.end(JSON.stringify([{documentId:'d', title:'报告', name:'核验', description:'核验凭证', content:'正文',
      original:'私密', body:'执行指令', chunks:[], apiKey:'私密'}]))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port
  const path = '/conversations/a-b'
  const valid: [Method, string][] = [
    ['GET','/conversations'], ['GET','/conversations?projectId=p'], ['GET',path], ['GET',path + '?projectId=p'],
    ['POST','/conversations'], ['PATCH',path], ['POST',path + '/messages'], ['POST',path + '/promote-task'],
    ['POST',path + '/promote-discussion'], ['POST',path + '/dissents/d-1/resolve'], ['POST',path + '/freeze'],
    ['GET','/skills/index?projectId=p'], ['GET','/documents?scope=project&projectId=p']
  ]
  for (const [method, url] of valid) {
    const response = await requestHost(origin, url, method)
    if (url.startsWith('/skills')) assert.deepEqual(response, [{name:'核验',description:'核验凭证'}])
    if (url.startsWith('/documents')) assert.deepEqual(response, [{documentId:'d', title:'报告'}])
  }
  const invalid: [Method, string][] = [
    ['GET','/conversations?projectId='], ['GET',path + '?projectId=p&extra=1'], ['GET',path + '/messages'],
    ['GET','/conversations/../settings'], ['POST',path + '/blind-review'], ['PATCH',path + '/draft'],
    ['PATCH','/conversations'], ['POST',path + '/dissents/x'], ['POST',path + '/freeze?projectId=p'],
    ['GET','/skills/index'], ['GET','/skills/load/a?projectId=p'], ['POST','/skills/index?projectId=p'],
    ['GET','/documents?scope=personal'], ['GET','/documents?scope=project&projectId=p%2Fq'],
    ['GET','/documents/d?scope=project&projectId=p'], ['POST','/documents?scope=project&projectId=p']
  ]
  for (const [method, url] of invalid) await assert.rejects(requestHost(origin, url, method), {message:failure})
  assert.deepEqual(seen, valid.map(([m,p]) => m + ' ' + p))
})

test('chat identity and human guidance survive projection, credentials and local paths do not', () => {
  const safe = {conversationId:'a', participantBotIds:['fdeer'], messages:[{messageId:'m', botId:null,
    content:'华东/华南 https://example.org/path @foo', createdAt:1}], dissents:[{dissentId:'b', status:'open',
    reviewerBotId:'zhiwei', draftVersion:2, verdict:'insufficient_evidence', rationale:'依据不足'}]}
  assert.deepEqual(projectResponse({...safe, env:'private', baseline:'private', token:'private', path:'private'}), safe)
  for (const value of ['错误：/Users/test/key', '文件/Applications/app', 'C:/Users/demo', 'file:///x',
    '目录：~/项目', 'secret=x', 'stderr', 'cookie:abc', '令牌：ＡＰＩ＿ＫＥＹ＝x', 'Authorization: data']) {
    assert.deepEqual(projectResponse({messages:[{content:value, details:value}]}),
      {messages:[{content:'已隐藏敏感内容'}]})
    assert.equal(safeMessage(value), failure)
  }
  for (const msg of ['请先逐条处理本版工作稿的审查分歧。', '请先核对最新事实，并完成独立审查。',
    '工作稿已更新或分歧已处理，请刷新后核对。','请先填写立项工作稿。']) assert.equal(safeMessage(msg), msg)
  for (const msg of ['HTTP 500', '内部失败 stderr', '已隐藏敏感内容', '错误：/tmp/key']) assert.equal(safeMessage(msg), failure)
})
