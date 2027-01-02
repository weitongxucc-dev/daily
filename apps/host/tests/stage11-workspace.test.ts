import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, readdirSync, statSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { listen } from '../src/server.ts'
import { assembleContext } from '../src/service/context.ts'
import { saveEntity, saveFact } from '../src/service/graph.ts'
import { parseFile } from '../src/service/parser.ts'
import { exportBackup, verifyBackup } from '../src/service/backup.ts'
import { fixture } from './fixture.ts'

async function workspace(t: TestContext) {
  const context = fixture(t)
  const server = await listen(context.host)
  t.after(() => new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  async function call(path: string, data?: unknown, status = 200, method = data ? 'POST' : 'GET') {
    const response = await fetch(origin + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    })
    const text = await response.text()
    assert.equal(response.status, status, path + ' ' + text)
    assert.ok(!text.includes(context.dir))
    assert.doesNotMatch(text, /stderr|API_KEY=|\/Users\/|\/Volumes\/|PRIVATE KEY|\bstack\b/)
    return JSON.parse(text)
  }
  return { ...context, call }
}

test('free preparation writes nothing, promotion keeps history and creates only queued tasks', async t => {
  const { db, projectId, other, call, host } = await workspace(t)
  const free = { scope: 'free', projectId: null }
  const changes = () => db.prepare('SELECT total_changes() n').get()!.n
  const before = changes()
  assert.equal((await call('/conversations', free)).conversationId, null)
  await call('/conversations', { ...free, message: '  ' }, 400)
  await call('/conversations', { ...free, projectId, message: '无效' }, 400)
  assert.equal(changes(), before)
  const begin = async () => '/conversations/' + (await call('/conversations', { ...free, message: '讨论采购' })).conversationId
  const chat = await begin()
  await call(chat + '/promote-discussion', { projectId: other }, 403)
  const discussion = await call(chat + '/promote-discussion', { projectId })
  assert.equal(discussion.messages[0].content, '讨论采购')
  assert.equal(discussion.scope, 'project')
  await call(chat, undefined, 403)
  await call(chat + '?projectId=' + other, undefined, 403)
  await call(chat + '/promote-task', { projectId: other }, 403)
  const second = await begin()
  const task = await call(second + '/promote-task', { projectId })
  assert.equal(task.status, 'todo')
  assert.equal(task.title, '讨论采购')
  await call(second + '/promote-task', { projectId }, 409)
  assert.ok((await call('/projects/' + projectId + '/board')).queued.some((r: any) => r.itemId === task.itemId))
  assert.equal(db.prepare('SELECT count(*) n FROM runs').get()!.n, 0)
  assert.equal(host.items(other).length, 0)
})

test('parallel project discussions recheck participants, never wake disabled bots or share drafts', async t => {
  const { host, projectId, other, call } = await workspace(t)
  const input = { scope: 'project', projectId, title: '仓库', participantBotIds: ['ziyan'] }
  await call('/conversations', input, 403)
  host.patchBot('ziyan', { active: true })
  await call('/conversations', input, 403)
  host.patchBot('ziyan', { projectId, member: true })
  const a = '/conversations/' + (await call('/conversations', input)).conversationId
  const b = '/conversations/' + (await call('/conversations', { ...input, title: '订单' })).conversationId
  const msg = { projectId, botId: 'ziyan', content: '只在仓库讨论' }
  await call(a + '/messages', msg)
  await call(a + '/messages', { ...msg, projectId: other }, 403)
  host.patchBot('ziyan', { projectId, member: false })
  await call(a + '/messages', msg, 403)
  assert.equal((await call(b + '?projectId=' + projectId)).messages.length, 0)
  assert.equal((await call(a + '?projectId=' + projectId)).messages.length, 1)
  const decision = { projectId, actor: 'human', status: 'deferred', decisionNote: '等待新证据' }
  assert.equal((await call(b, decision, 200, 'PATCH')).status, 'deferred')
  await call(b, { ...decision, status: 'approved' }, 400, 'PATCH')
  assert.equal((await call(a + '?projectId=' + projectId)).status, 'exploring')
})

const fact = { actor: 'human' as const, section: 'org', confirmationTier: 'confirmed_fact',
  provenanceRefs: ['原件'], content: '确认仓库记录' }

test('locked sections retain proposals, blind review is independent and versioned, human freeze is final', async t => {
  const { host, db, projectId, other, call } = await workspace(t)
  const chat = await call('/conversations', { scope: 'project', projectId, message: '不应出现在盲审中' })
  const url = '/conversations/' + chat.conversationId
  const read = () => call(url + '?projectId=' + projectId)
  const human = { projectId, actor: 'human' }
  assert.equal(chat.blocks.length, 12)
  assert.equal(chat.pending_independent_review, 1)
  const edit = { ...human, section: 'goals', content: '减少漏记' }
  await call(url + '/draft', { ...edit, projectId: other }, 403, 'PATCH')
  await call(url + '/draft', edit, 200, 'PATCH')
  const proposal = { ...edit, actor: 'ai', content: '冲突意见' }
  assert.equal((await call(url + '/draft', proposal, 409, 'PATCH')).code, 'BLOCK_LOCKED')
  const locked = await read()
  assert.equal(locked.blocks[4].content, edit.content)
  assert.equal(locked.blocks[4].human_locked, 1)
  assert.equal(locked.conflicts[0].content, proposal.content)
  const review = { projectId, reviewerBotId: 'ziyan', verdict: 'counter_evidence', version: locked.version, factRev: 0 }
  const submit = url + '/blind-review'
  await call(submit, { ...review, reviewerBotId: 'fdeer' }, 403)
  await call(submit, review, 403)
  await call(url + '/freeze', human, 409)
  assert.equal(host.bots().find(b => b.botId === 'ziyan')!.active, 0)
  assert.equal((await call(url + '/messages', { projectId, content: '继续讨论' })).pending_independent_review, 1)
  host.patchBot('ziyan', { active: true })
  await call(submit, review, 403)
  host.patchBot('ziyan', { projectId, member: true })
  saveFact(db, other, fact)
  saveFact(db, projectId, { ...fact, confirmationTier: 'hypothesis' })
  assert.equal((await read()).factDeltaPending, false)
  const first = saveFact(db, projectId, fact)
  assert.equal((await read()).factDeltaPending, true)
  await call(submit, review, 409)
  const packet = await call(submit + '?projectId=' + projectId + '&reviewerBotId=ziyan')
  assert.equal(packet.facts[0].content, fact.content)
  assert.doesNotMatch(JSON.stringify(packet), /不应出现在盲审中|冲突意见|继续讨论/)
  const sync = await call(url, { ...human, factRev: packet.factRev }, 200, 'PATCH')
  assert.equal(sync.factDeltaPending, false)
  review.factRev = packet.factRev
  await call(submit, { ...review, verdict: 'approved' }, 400)
  for (const verdict of ['counter_evidence','insufficient_evidence','alternative_exists','no_material_objection']) {
    assert.equal((await call(submit, { ...review, verdict })).pending_independent_review, 0)
  }
  await call(url + '/freeze', { projectId, actor: 'ai' }, 403)
  const frozen = await call(url + '/freeze', human)
  assert.equal(frozen.status, 'approved')
  await call(url + '/freeze', human, 409)
  await call(url + '/draft', edit, 409, 'PATCH')
  await call(submit, review, 409)
  const baseline = () => db.prepare('SELECT baseline FROM proposal_drafts').get()!.baseline
  const before = baseline()
  saveFact(db, projectId, { ...fact, blockId: first.blockId, content: '新证据' })
  assert.equal((await read()).factDeltaPending, true)
  assert.equal((await read()).lastSyncedFactRev, review.factRev)
  assert.equal(baseline(), before)
})

test('editing after review invalidates the old verdict and its packet until a new independent review', async t => {
  const { projectId, host, call } = await workspace(t)
  host.patchBot('zhiwei', { active: true })
  host.patchBot('zhiwei', { projectId, member: true })
  const chat = await call('/conversations', { scope: 'project', projectId, authorBotId: 'zhiwei', title: '预测' })
  const url = '/conversations/' + chat.conversationId
  const edit = { projectId, section: 'metrics', actor: 'ai', botId: 'zhiwei', content: '改进率' }
  const draft = await call(url + '/draft', edit, 200, 'PATCH')
  assert.equal(draft.blocks[10].human_locked, 0)
  const review = { projectId, version: draft.version, factRev: draft.factRev, verdict: 'no_material_objection' }
  await call(url + '/blind-review', { ...review, reviewerBotId: 'zhiwei' }, 403)
  await call(url + '/blind-review', { ...review, reviewerBotId: 'fdeer' }, 403)
  host.patchBot('ziyan', { active: true })
  host.patchBot('ziyan', { projectId, member: true })
  const independent = { ...review, reviewerBotId: 'ziyan' }
  await call(url + '/blind-review', independent)
  const next = await call(url + '/draft', { ...edit, content: '准确率' }, 200, 'PATCH')
  assert.equal(next.pending_independent_review, 1)
  await call(url + '/blind-review', independent, 409)
  await call(url + '/freeze', { projectId, actor: 'human' }, 409)
  await call(url + '/blind-review', { ...independent, version: next.version })
  await call(url + '/freeze', { projectId, actor: 'human' })
})

test('real cell, line, pointer and markup anchors, honest fallback on malformed or binary content', () => {
  const csv = '"a,b","换\n行","a""b"' + '\r\n'.repeat(13) + ',,核实'
  assert.deepEqual(parseFile('表.csv', csv).chunks, [
    { anchor: 'A1', content: 'a,b' }, { anchor: 'B1', content: '换\n行' },
    { anchor: 'C1', content: 'a"b' }, { anchor: 'C14', content: '核实' }])
  assert.equal(parseFile('a.csv', ','.repeat(26) + '末尾').chunks[0].anchor, 'AA1')
  assert.equal(parseFile('a.md', '\n# 计划').chunks[0].anchor, 'L2')
  assert.equal(parseFile('a.json', '{"a/b":["原件"]}').chunks[0].anchor, '#/a~1b/0')
  assert.equal(parseFile('a.json', '{"id":1234567890123456789}').chunks[0].content, '1234567890123456789')
  assert.deepEqual(parseFile('a.html', '<p>甲&amp;乙</p><script>x</script>').chunks,
    [{ anchor: 'offset:3', content: '甲&乙' }])
  assert.equal(parseFile('a.xml', '<a><![CDATA[甲]]></a>').chunks[0].content, '甲')
  for (const file of [parseFile('a.csv', '"未闭合'), parseFile('a.json', '{'), parseFile('a.txt', Buffer.of(255)),
    parseFile('a.md', 'x\0y'), parseFile('a.docx', '原始数据')]) {
    assert.equal(file.parseStatus, 'unparsed_manual_review')
    assert.deepEqual(file.chunks, [])
  }
})

test('personal material is local only, only selected sanitized text crosses into one project', async t => {
  const { projectId, db, call, other, itemId, botId } = await workspace(t)
  const scope = 'personal', title = '私人笔记'
  await call('/documents', { scope, title, content: ' \t' }, 400)
  await call('/documents', { scope: 'project', title, content: 'x' }, 400)
  await call('/documents', { scope, projectId, title, content: 'x' }, 400)
  await call('/documents', { scope, title, content: 'x', outboundAllowed: true }, 400)
  assert.deepEqual(await call('/documents?scope=personal'), [])
  await call('/documents', { scope, filename: '不安全.txt', content: '第一行\n    at f (module.js:2:3)' }, 400)
  assert.equal(db.prepare('SELECT count(*) n FROM documents').get()!.n, 0)
  const bytes = Buffer.from('%PDF-1.7\0/Encrypt')
  const pdf = await call('/documents', { scope, filename: '扫描.pdf', fileBase64: bytes.toString('base64') })
  assert.equal(pdf.parseStatus, 'unparsed_manual_review')
  assert.equal(pdf.label, '未解析，需人工核对')
  assert.deepEqual(pdf.chunks, [])
  assert.equal(pdf.original, undefined)
  assert.deepEqual(Buffer.from(db.prepare('SELECT original FROM documents').get()!.original as Uint8Array), bytes)
  const note = await call('/documents', { scope, title, content: '仅本人可见 项目乙 老王 可复用方法' })
  assert.equal(note.outboundAllowed, false)
  const url = '/documents/' + note.documentId
  await call(url + '?scope=project&projectId=' + projectId, undefined, 403)
  saveEntity(db, other, { actor: 'human', name: '老王', kind: 'stakeholder', status: 'confirmed', evidenceRefs: ['会议'] })
  const copy = url + '/copy-excerpt'
  for (const excerpt of ['项目乙','老王','API_KEY=secret','/Users/me/a']) await call(copy, { projectId, excerpt }, 400)
  await call(copy, { projectId, excerpt: '未选中的文字' }, 403)
  const doc = await call(copy, { projectId, excerpt: '可复用方法' })
  assert.equal(doc.projectId, projectId)
  assert.deepEqual(doc.chunks, [{ anchor: 'L1', content: '可复用方法' }])
  assert.doesNotMatch(JSON.stringify(doc), /仅本人可见|私人笔记/)
  const target = '/documents/' + doc.documentId
  await call(target + '?scope=project&projectId=' + other, undefined, 403)
  await call(target + '/copy-excerpt', { projectId: other, excerpt: '可复用方法' }, 403)
  assert.doesNotMatch(String(assembleContext(db, projectId, botId, itemId)), /仅本人可见|私人笔记|可复用方法/)
})

test('one, two and three character searches cover five live sources behind strict fences', async t => {
  const { projectId, other, host, db, call } = await workspace(t)
  const content = '核对仓库记录'
  host.createItem(projectId, content, 'self')
  host.createItem(other, content, 'self')
  const block = saveFact(db, projectId, fact)
  await call('/meetings', { projectId, note: content })
  await call('/conversations', { scope: 'free', message: content })
  await call('/conversations', { scope: 'project', projectId, message: content })
  await call('/documents', { scope: 'personal', filename: '表.txt', content })
  await call('/documents', { scope: 'project', projectId, filename: '表.csv', content: '\n'.repeat(13) + ',,' + content })
  for (const q of ['仓','仓库','仓库记']) {
    const url = '/search?q=' + q
    const hits = await call(url + '&projectId=' + projectId)
    assert.deepEqual(hits.map((h: any) => h.sourceType).sort(),
      ['conversation_messages','document_chunks','fact_overview_blocks','utterances','work_items'])
    assert.ok(hits.every((h: any) => h.projectId === projectId && h.recordId && h.anchor && h.snippet.includes(q)))
    assert.equal(hits.find((h: any) => h.sourceType === 'document_chunks').anchor, 'C14')
    const personal = await call(url + '&scope=personal')
    assert.equal(personal.length, 1)
    assert.equal(personal[0].projectId, null)
    assert.deepEqual(await call(url + '&scope=personal&projectId=' + projectId), [])
    assert.equal((await call(url + '&scope=project')).length, 6)
    assert.equal((await call(url)).length, 8)
  }
  saveFact(db, projectId, { ...fact, blockId: block.blockId, content: '新内容' })
  assert.equal((await call('/search?q=新内容')).length, 1)
  db.prepare('DELETE FROM fact_overview_blocks WHERE blockId=?').run(block.blockId)
  assert.deepEqual(await call('/search?q=新内容'), [])
  assert.deepEqual(await call('/search?q=%22%20OR%20*'), [])
  host.createItem(projectId, '凭据 API_KEY=secret', 'self')
  assert.deepEqual(await call('/search?q=凭据'), [])
})

test('failed chunk persistence rolls back both the document and its search index', async t => {
  const { db, call } = await workspace(t)
  db.exec(`CREATE TRIGGER fail_chunk BEFORE INSERT ON document_chunks WHEN NEW.anchor='B1'
    BEGIN SELECT RAISE(ABORT,'stderr /Users/private/storage'); END`)
  const input = { scope: 'personal', filename: '引用.csv', content: '不可泄漏,下一格' }
  assert.equal((await call('/documents', input, 500)).code, 'INTERNAL_ERROR')
  assert.deepEqual(await call('/documents?scope=personal'), [])
  assert.deepEqual(await call('/search?q=不可泄漏'), [])
  db.exec('DROP TRIGGER fail_chunk')
  assert.equal((await call('/documents', input)).chunks.length, 2)
  assert.equal((await call('/search?q=不可泄漏')).length, 1)
})

test('atomic private backup, no overwrite or traversal, read-only checksum, integrity and version verification', async t => {
  const { db, call, dir } = await workspace(t)
  const name = 'daily.db', path = join(dir, 'backups', name)
  await call('/backup/export', { name: '../private.db' }, 400)
  await call('/backup/export', { destPath: path }, 400)
  const result = await call('/backup/export', { name })
  assert.equal(statSync(path).mode & 0o777, 0o600)
  const hash = () => createHash('sha256').update(readFileSync(path)).digest('hex')
  assert.equal(result.sha256, hash())
  const request = { name, sha256: result.sha256 }
  assert.equal((await call('/backup/verify', request)).integrity, 'ok')
  await call('/backup/export', { name }, 409)
  assert.equal(hash(), result.sha256)
  assert.deepEqual(readdirSync(join(dir, 'backups')), [name])
  symlinkSync(path, join(dir, 'backups', 'alias.db'))
  await call('/backup/verify', { ...request, name: 'alias.db' }, 409)
  appendFileSync(path, 'tampered')
  await call('/backup/verify', request, 409)
  const second = join(dir, 'second.sqlite')
  const saved = exportBackup(db, second)
  assert.equal(verifyBackup(second, saved.sha256).version, 9)
  const changed = new DatabaseSync(second)
  changed.exec('DELETE FROM schema_migrations WHERE version=8')
  changed.close()
  const digest = createHash('sha256').update(readFileSync(second)).digest('hex')
  assert.throws(() => verifyBackup(second, digest), { code: 'INVALID_BACKUP' })
})
