import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.ts'
import { appendSoul, soulHistory } from '../src/service/identity.ts'
import { proposals, proposeGrowth, reviewGrowth, growthAssets, patchGrowth } from '../src/service/growth.ts'
import { saveEntity } from '../src/service/graph.ts'
import { runRecord } from '../src/service/traces.ts'

const draft = { title: '复核', abstractDraft: '先核对事实，再提建议。', triggerTags: ['复核','流程'] }
const approve = { actor: 'human' as const, decision: 'approve' as const }

test('stable identity, immutable version history and queue follow original work and runs across restart', async t => {
  const { host, db, botId, projectId, other, itemId, reopen } = fixture(t)
  const proposed = proposeGrowth(db, botId, { ...draft, projectId })
  reviewGrowth(db, String(proposed.proposalId), { ...approve, projectId })
  const edit = (content: string) => appendSoul(db, botId, { content, updatedBy: '主理人' })
  edit('甲')
  edit('乙')
  assert.throws(() => appendSoul(db, botId, { version: 8, updatedBy: '甲' }), { code: 'INVALID_INPUT' })
  appendSoul(db, botId, { version: 1, updatedBy: '甲' })
  assert.throws(() => db.exec("UPDATE bot_soul_versions SET content='覆盖'"), /immutable/)
  assert.throws(() => db.exec('DELETE FROM bot_soul_versions'), /immutable/)
  assert.throws(() => db.exec("INSERT OR REPLACE INTO bot_soul_versions VALUES('fdeer',1,'覆盖',1,'甲',NULL)"), /immutable/)
  const first = await host.run(projectId, itemId)
  assert.ok('runId' in first)
  host.patchBot(botId, { name: '新名字', role: '审阅' })
  host.configure({ projectId, botId }, 'set', { engine: 'codex' })
  const second = await host.run(projectId, itemId)
  assert.ok('runId' in second)
  host.createItem(other, '其他', 'single_bot', botId)
  assert.throws(() => host.getBotQueue(botId, other), { code: 'NOT_MEMBER' })
  host.patchBot(botId, { projectId: other, member: true })
  const again = reopen()
  assert.equal(again.bots().find(b => b.botId === botId)!.name, '新名字')
  assert.deepEqual(soulHistory(again.db, botId).map(s => [s.version,s.content,s.rollback_from]),
    [[3,'甲',1],[2,'乙',null],[1,'甲',null]])
  assert.equal(growthAssets(again.db, botId).length, 1)
  const old = runRecord(again.db, projectId, first.runId)
  assert.equal(old.settings.roleRev, 1)
  assert.equal(old.settings.engine, 'scripted')
  const current = runRecord(again.db, projectId, second.runId)
  assert.equal(current.settings.roleRev, 2)
  assert.equal(current.settings.engine, 'codex')
  assert.equal(old.botId, current.botId)
  again.db.prepare("UPDATE work_items SET title='同步' WHERE itemId=?").run(itemId)
  const queue = again.getBotQueue(botId, projectId)
  assert.deepEqual(queue.map(w => [w.title,w.itemId,w.runId,w.runStatus]), [['同步',itemId,second.runId,'completed']])
  assert.equal(again.getBotQueue(botId, other)[0].runId, null)
})

test('sensitive identifiers, historical names, titles and tags block promotion, including newly learned names', t => {
  const { db, projectId, other, botId } = fixture(t)
  const node = { actor: 'human' as const, name: '流程一', kind: 'process', status: 'confirmed', evidenceRefs: ['e'] }
  const { entityId } = saveEntity(db, projectId, node)
  saveEntity(db, projectId, { ...node, entityId, name: '流程二' })
  saveEntity(db, projectId, { ...node, kind: 'stakeholder', name: '测试甲', status: 'draft' })
  saveEntity(db, other, { ...node, name: '其他流程' })
  for (const [value, category] of [['项目甲','project'], ['测试甲','stakeholder'], ['流程一','entity'],
    ['流程二','entity'], ['a@test.invalid','email'], ['１３８-００００-００００','phone'],
    ['123456789012','long_id'], ['BX-4Xa1','order']]) {
    const p = proposeGrowth(db, botId, { ...draft, projectId, abstractDraft: '不要外发' + value })
    assert.equal(p.sanitization_status, 'blocked')
    assert.ok(p.detected_secrets.includes(category))
    assert.throws(() => reviewGrowth(db, String(p.proposalId), { ...approve, projectId }), { code: 'UNSANITIZED' })
  }
  for (const leak of [{ title: '测试甲' }, { triggerTags: ['项目甲'] }]) {
    assert.equal(proposeGrowth(db, botId, { ...draft, projectId, ...leak }).sanitization_status, 'blocked')
  }
  const p = proposeGrowth(db, botId, { ...draft, projectId, abstractDraft: '其他流程' })
  assert.equal(p.sanitization_status, 'passed')
  saveEntity(db, projectId, { ...node, name: '其他流程' })
  assert.throws(() => reviewGrowth(db, String(p.proposalId), { ...approve, projectId }), { code: 'UNSANITIZED' })
  assert.equal(proposals(db, botId, projectId)[0].sanitization_status, 'blocked')
  assert.deepEqual(growthAssets(db, botId), [])
})

test('human rejection persists, blocks pending copies and renamed submissions after punctuation or width changes', t => {
  const { db, projectId, other, botId, reopen } = fixture(t)
  const input = { ...draft, projectId, abstractDraft: 'ＡＢＣ，先复核。' }
  const id = String(proposeGrowth(db, botId, input).proposalId)
  const duplicate = String(proposeGrowth(db, botId, input).proposalId)
  assert.throws(() => reviewGrowth(db, id, { ...approve, projectId: other }), { code: 'PROJECT_SCOPE' })
  assert.throws(() => reviewGrowth(db, id, { ...approve, projectId, actor: 'ai' }), { code: 'PROJECT_SCOPE' })
  reviewGrowth(db, id, { projectId, actor: 'human', decision: 'reject' })
  const next = reopen().db
  assert.throws(() => proposeGrowth(next, botId, { ...input, title: '改名', abstractDraft: 'abc 先复核' }),
    { code: 'GROWTH_BLOCKED' })
  assert.throws(() => reviewGrowth(next, duplicate, { ...approve, projectId }), { code: 'GROWTH_BLOCKED' })
  assert.throws(() => reviewGrowth(next, id, { ...approve, projectId }), { code: 'REVIEWED' })
})

test('a failed asset insert rolls back review and no blocked proposal can be promoted directly', t => {
  const { db, botId, projectId } = fixture(t)
  const blocked = proposeGrowth(db, botId, { ...draft, projectId, abstractDraft: 'BX-1234' })
  assert.throws(() => db.prepare("UPDATE bot_growth_proposals SET review_status='approved' WHERE proposalId=?")
    .run(blocked.proposalId), /CHECK/)
  assert.throws(() => db.prepare(`INSERT INTO bot_growth_assets(assetId,botId,proposalId,title,content,trigger_tags)
    SELECT 'asset',botId,proposalId,title,abstract_draft,trigger_tags FROM bot_growth_proposals WHERE proposalId=?`)
    .run(blocked.proposalId), /unapproved growth/)
  const p = proposeGrowth(db, botId, { ...draft, projectId })
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON bot_growth_assets BEGIN SELECT RAISE(ABORT,'disk'); END")
  assert.throws(() => reviewGrowth(db, p.proposalId, { ...approve, projectId }), /disk/)
  assert.equal(db.prepare('SELECT review_status FROM bot_growth_proposals WHERE proposalId=?')
    .get(p.proposalId)!.review_status, 'pending')
  assert.deepEqual(growthAssets(db, botId), [])
})

test('sanitized assets rank matching tags, lock, pause, archive and permanently revoke', t => {
  const { db, projectId, botId } = fixture(t)
  function promote(input: typeof draft) {
    const p = proposeGrowth(db, botId, { ...input, projectId })
    reviewGrowth(db, String(p.proposalId), { ...approve, projectId })
  }
  promote(draft)
  promote({ ...draft, triggerTags: ['复核'], abstractDraft: '再验一次' })
  const top = growthAssets(db, botId, ['复核','流程'], 1)
  assert.equal(top.length, 1)
  assert.equal(top[0].content, draft.abstractDraft)
  assert.equal(top[0].scope, 'cross_project_sanitized')
  assert.ok(!('projectId' in top[0]) && !('proposalId' in top[0]))
  const assetId = String(top[0].assetId)
  const patch = { assetId, actor: 'human' as const }
  patchGrowth(db, botId, { ...patch, humanLocked: true })
  assert.throws(() => patchGrowth(db, botId, { assetId, actor: 'ai', action: 'pause' }), { code: 'PROJECT_SCOPE' })
  assert.throws(() => patchGrowth(db, 'zhiwei', { ...patch, action: 'pause' }), { code: 'PROJECT_SCOPE' })
  for (const action of ['pause','archive','revoke'] as const) {
    patchGrowth(db, botId, { ...patch, action })
    assert.deepEqual(growthAssets(db, botId, ['流程']), [])
    if (action !== 'revoke') patchGrowth(db, botId, { ...patch, action: 'resume' })
  }
  assert.throws(() => patchGrowth(db, botId, { ...patch, action: 'resume' }), { code: 'REVOKED' })
  assert.throws(() => proposeGrowth(db, botId, { ...draft, projectId }), { code: 'GROWTH_BLOCKED' })
})
