import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { workspace } from './workspace-fixture.ts'
import { redact } from '../src/errors.ts'
import { buildPlan } from '../scripts/build-audio-sidecars.mjs'

test('every dissent requires a human ruling even after a favorable second opinion', async t => {
  const { call, host, projectId, other } = await workspace(t)
  host.patchBot('ziyan', { active: true })
  host.patchBot('ziyan', { projectId, member: true })
  const { conversationId } = await call('/conversations', { scope: 'project', projectId, title: '交付讨论' })
  const path = '/conversations/' + conversationId
  const human = { projectId, actor: 'human' }
  const edit = (content: string) => call(path + '/draft', { ...human, section: 'problem', content }, 200, 'PATCH')
  const first = await edit('旧版')
  const review = { projectId, version: first.version, factRev: first.factRev, reviewerBotId: 'ziyan',
    verdict: 'alternative_exists', summary: '需要对照' }
  const submit = path + '/blind-review'
  const stale = (await call(submit, review)).dissents[0]
  const draft = await edit('增加证据')
  assert.equal(draft.version, first.version + 1)
  assert.equal((await call(submit, review, 409)).code, 'STALE_REVIEW')
  assert.equal((await call(path + '/freeze', human, 409)).code, 'REVIEW_REQUIRED')
  const resolve = (id: string) => path + '/dissents/' + id + '/resolve'
  const decision = { ...human, resolution: 'adopt_dissent', note: '已核对样本' }
  await call(resolve(stale.dissentId), decision, 409)
  const current = { ...review, version: draft.version }
  const verdicts = ['counter_evidence','insufficient_evidence','alternative_exists']
  const rulings = ['adopt_dissent','keep_with_rationale','defer_evidence']
  for (const verdict of verdicts) {
    const { dissents } = await call(submit, { ...current, verdict })
    const row = dissents.at(-1)
    assert.equal(row.verdict, verdict)
    assert.equal(row.status, 'open')
    assert.equal(row.rationale, review.summary)
    assert.equal(row.draftId, conversationId)
    assert.equal(row.reviewerBotId, 'ziyan')
    assert.equal((await call(path + '/freeze', human, 409)).code, 'UNRESOLVED_DISSENT')
  }
  const packet = await call(submit + '?projectId=' + projectId + '&reviewerBotId=ziyan')
  assert.doesNotMatch(JSON.stringify(packet), /dissents|需要对照/)
  await call(submit, { ...current, verdict: 'no_material_objection' })
  const read = () => call(path + '?projectId=' + projectId)
  const rows = (await read()).dissents.slice(1)
  assert.equal(rows.length, 3)
  for (const [i, row] of rows.entries()) {
    const url = resolve(row.dissentId)
    await call(url, { ...decision, actor: 'ai' }, 403)
    await call(url, { ...decision, projectId: other }, 403)
    await call(url, { ...decision, note: ' ' }, 400)
    assert.equal((await call(path + '/freeze', human, 409)).code, 'UNRESOLVED_DISSENT')
    await call(url, { ...decision, resolution: rulings[i] })
    await call(url, decision, 409)
  }
  const result = (await read()).dissents.slice(1)
  assert.deepEqual(result.map((r: any) => r.resolution), rulings)
  assert.ok(result.every((r: any) => r.status === 'resolved' && r.note === decision.note))
  assert.equal((await call(path + '/freeze', human)).status, 'approved')
})

test('compound and plural anchors stay private on ingestion, legacy reads, copy and both search paths', async t => {
  const { call, db, projectId, other, host } = await workspace(t)
  const keys = ['tokens','passwords','secrets','cookies','credentials','sessions','signatures','jwts',
    'secret_key_id','sessionId','tokenValue','credentialRef','passwordHash']
  const data = Object.fromEntries(keys.map((key,i) => [key, ['privateQZ-' + i]]))
  const doc = await call('/documents', { scope: 'personal', filename: 'notes.json',
    content: JSON.stringify({ ...data, title: '名称', note: '可读说明', summary: '内容摘要' }) })
  assert.doesNotMatch(JSON.stringify(doc), /privateQZ/)
  assert.deepEqual(doc.chunks.slice(-3).map((row: any) => row.content), ['名称','可读说明','内容摘要'])
  // Simulate a v9 chunk with an existing FTS entry.
  db.prepare("UPDATE document_chunks SET content='privateQZ-old' WHERE documentId=? AND anchor='#/tokens/0'")
    .run(doc.documentId)
  const path = '/documents/' + doc.documentId
  assert.doesNotMatch(JSON.stringify(await call(path + '?scope=personal')), /privateQZ/)
  for (const q of ['privateQZ','qz']) assert.deepEqual(await call('/search?scope=personal&q=' + q), [])
  for (const excerpt of [...Object.values(data).flat(),'privateQZ-old']) {
    await call(path + '/copy-excerpt', { projectId, excerpt }, 403)
  }
  await call(path + '/copy-excerpt', { projectId, excerpt: '可读说明' })
  for (const id of [projectId,other]) {
    host.createItem(id, 'QZ订单', 'self')
    await call('/documents', { projectId: id, scope: 'project', title: '说明', content: 'QZ说明' })
  }
  for (const q of ['q','qz','Qz']) {
    const hits = await call('/search?projectId=' + projectId + '&q=' + q)
    assert.equal(hits.length, 2)
    assert.ok(hits.every((hit: any) => hit.projectId === projectId))
  }
})

test('structured credential and embedded local paths are hidden without changing URLs or ordinary text', () => {
  for (const key of ['credential','session','jwt','signature']) {
    for (const delimiter of ['=',':']) assert.equal(redact(key + delimiter + ' private'), '【已隐藏】')
  }
  for (const value of ['path:/etc/passwd','x/etc/passwd','see /etc, ok']) {
    assert.doesNotMatch(redact(value), /etc|passwd/)
  }
  for (const value of ['https://example.com/docs/Users/guide','GET /api/orders','const re = /foo/g',
    '// 审批通过','项目/任务','procession: waiting','possession: yes','signature check']) {
    assert.equal(redact(value), value)
  }
})

test('build plan is pure, supports separate macOS executables and rejects unsupported targets', () => {
  const rootDir = '/fixture with spaces'
  const plan = buildPlan({ platform: 'darwin', arch: 'arm64', rootDir })
  assert.equal(plan.supported, true)
  assert.deepEqual(plan.commands.map(({ name }) => name), ['probe','capture'])
  for (const [i, command] of plan.commands.entries()) {
    assert.equal(command.executable, '/usr/bin/swiftc')
    assert.ok(command.args.includes(join(rootDir, 'src/audio', i ? 'Capture.swift' : 'Probe.swift')))
    assert.ok(command.args.includes('-parse-as-library'))
    assert.equal(command.output, join(rootDir, '.build', command.name))
    assert.deepEqual(command.args.slice(-2), ['-o', command.output])
  }
  assert.deepEqual(buildPlan({ platform: 'linux', arch: 'arm64', rootDir }), { supported: false, commands: [] })
})

test('live smoke skips both modes by default, without loading the probe or ASR', () => {
  for (const args of [['--probe'],['--benchmark','whisper','/no/such/file.wav']]) {
    const output = execFileSync(process.execPath, [join(import.meta.dirname, '../scripts/live-asr-smoke.mjs'), ...args],
      { env: {}, encoding: 'utf8', shell: false })
    assert.equal(output.trim(), '已跳过本机语音识别检查。')
  }
})
