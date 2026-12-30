import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, Pending } from './fixture.ts'
import { board, decide } from '../src/service/board.ts'
import { planDependency } from '../src/service/dependencies.ts'
import { controlRoom } from '../src/service/home.ts'
import { proposeGrowth } from '../src/service/growth.ts'
import { submitReview } from '../src/service/review.ts'
import { Host } from '../src/service/host.ts'
import { ScriptedAdapter } from '../src/harness/index.ts'
import { openDatabase, type DB } from '../src/db/index.ts'

test('cancelled work stays visible only in the finished column', async t => {
  const { host, db, projectId, itemId } = fixture(t, new ScriptedAdapter('cancel'))
  await host.run(projectId, itemId)
  const columns = board(db, projectId)
  assert.equal(columns.active.length, 0)
  assert.deepEqual(columns.done.map(row => [row.itemId, row.status]), [[itemId, 'cancelled']])
})

function human(db: DB, projectId: string, itemId: string, decision: string) {
  return decide(db, itemId, { projectId, actor: 'human', decision, detail: '核对原件后确认' })
}

test('36 concurrent runs, 3 connections, 5 outstanding faults, exact zero-adapter Home and project fences', async t => {
  const adapter = new Pending()
  const { db, host, projectId, other, itemId, path, reopen } = fixture(t, adapter)
  const projects = [projectId, other, host.createProject('丙').projectId]
  const peers = projects.map(() => new Host(openDatabase(path), adapter))
  const ids = projects.map((p, i) => {
    host.patchBot('fdeer', { projectId: p, member: true })
    host.patchBot('ziyan', { active: true })
    host.patchBot('ziyan', { projectId: p, member: true })
    return Array.from({ length: 12 }, (_, j) => i === 0 && j === 0 ? itemId :
      host.createItem(p, '内部材料' + j, 'single_bot', 'fdeer').itemId)
  })
  const running = ids.flatMap((group, i) => group.map(id => peers[i].run(projects[i], id)))
  assert.equal(board(db, projects).active.length, 36)
  assert.equal(controlRoom(db).count, 0)
  const [a,b,c] = projects
  human(db, a, ids[0][0], 'changed')
  human(db, b, ids[1][0], 'failed')
  const lost = adapter.calls.find(x => x.itemId === ids[2][1])!
  let writes = 0
  await host.executeExternalAction({ ...lost, actionKind: 'create', targetSystem: 'offline',
    idempotencyKey: 'one', payloadDigest: 'digest' }, async () => { writes++; return null })
  adapter.release()
  await Promise.all(running)
  for (const peer of peers) peer.db.close()
  human(db, b, ids[1][1], 'verify')
  human(db, b, ids[1][1], 'accept')
  human(db, b, ids[1][1], 'rejected')
  human(db, c, ids[2][0], 'disputed')
  const expected = new Map([[ids[0][0],'changed'],[ids[1][0],'failed'],[ids[1][1],'rejected'],
    [ids[2][0],'disputed'],[ids[2][1],'unknown']])
  const again = reopen()
  const before = adapter.calls.length
  assert.equal(before, 36)
  for (const p of [undefined, ...projects]) {
    const room = controlRoom(again.db, p)
    const items = room.groups.flatMap(g => g.items)
    const wanted = [...expected].filter(([id]) => !p || ids[projects.indexOf(p)].includes(id))
    assert.equal(room.count, wanted.length)
    assert.deepEqual(new Map(items.map(x => [x.itemId,x.reason])), new Map(wanted))
    assert.ok(items.every(x => ids[projects.indexOf(x.projectId)].includes(x.itemId!)))
    assert.ok(!JSON.stringify(room).includes('内部材料'))
    assert.equal(room.total, p ? 12 : 36)
    assert.equal(room.noiseReductionRatio, (room.total - wanted.length) / room.total)
  }
  assert.equal(controlRoom(again.db).quiet, 31)
  assert.equal(adapter.calls.length, before)
  assert.equal(writes, 1)
  assert.throws(() => controlRoom(again.db, ''))
  assert.throws(() => human(again.db, c, ids[2][1], 'replan'), { code: 'RECONCILE_REQUIRED' })
  assert.throws(() => board(again.db, [a,'missing']))
})

test('Home groups all five categories, suppresses duplicates and drops settled sources', async t => {
  const adapter = new Pending()
  const { db, host, projectId, itemId, botId } = fixture(t, adapter)
  const add = () => host.createItem(projectId, '私密', 'self').itemId
  const pending = host.run(projectId, itemId)
  const attempt = await host.executeExternalAction({ ...adapter.calls[0], actionKind: 'test', targetSystem: 'offline',
    idempotencyKey: 'k', payloadDigest: 'd' }, async () => null)
  adapter.release()
  await pending
  const due = add(), approval = add(), blocker = add()
  db.prepare('UPDATE work_items SET due_at=10 WHERE itemId IN (?,?)').run(due, blocker)
  human(db, projectId, approval, 'approval')
  human(db, projectId, blocker, 'conflict')
  proposeGrowth(db, botId, { projectId, title: '经验', abstractDraft: '核对摘要' })
  const room = controlRoom(db, projectId, 10)
  assert.deepEqual(room.groups.map(g => [g.priority,g.category,g.count]),
    [[1,'reconciliation',1],[2,'approval',1],[3,'blocker',1],[4,'action',1],[5,'growth',1]])
  assert.equal(room.groups[0].items[0].id, attempt.attemptId)
  assert.equal(room.groups[3].items[0].id, due)
  assert.equal(controlRoom(db, projectId, 9).count, 4)
  host.reconcileToolAttempt(projectId, String(attempt.attemptId),
    { decision: 'confirmed_not_applied', reconciledBy: '本人', note: '已查' })
  human(db, projectId, approval, 'replan')
  assert.equal(controlRoom(db, projectId, 10).count, 3)
  assert.equal(adapter.calls.length, 1)
})

test('dependency plan, actual scheduler and acceptance fence upstream version and reopen', async t => {
  const { db, host, projectId, other, itemId } = fixture(t)
  const down = host.createItem(projectId, '下游', 'self').itemId
  const second = host.createItem(projectId, '另一项', 'single_bot', 'fdeer').itemId
  const dep = { projectId, dependsOnItemId: itemId }
  const blocked = { code: 'DEPENDENCY_BLOCKED' }
  assert.throws(() => planDependency(db, down, dep), blocked)
  assert.equal(db.prepare('SELECT * FROM work_item_dependencies').get(), undefined)
  assert.throws(() => planDependency(db, down, { ...dep, projectId: other }), { code: 'PROJECT_SCOPE' })
  await host.run(projectId, itemId)
  human(db, projectId, itemId, 'verify')
  human(db, projectId, itemId, 'accept')
  const requiredArtifactId = String(db.prepare('SELECT artifactId FROM artifacts').get()!.artifactId)
  assert.throws(() => planDependency(db, down, { ...dep, requiredArtifactId, requiredArtifactVersion: 2 }), blocked)
  assert.equal(planDependency(db, down, dep).requiredArtifactId, requiredArtifactId)
  planDependency(db, second, { ...dep, requiredArtifactId, requiredArtifactVersion: 1 })
  await host.run(projectId, down)
  human(db, projectId, down, 'submit')
  db.exec('UPDATE artifacts SET version=2')
  await assert.rejects(host.run(projectId, second), blocked)
  assert.throws(() => human(db, projectId, down, 'accept'), blocked)
  planDependency(db, second, { ...dep, requiredArtifactId, requiredArtifactVersion: 2 })
  human(db, projectId, down, 'replan')
  planDependency(db, down, dep)
  await host.run(projectId, down)
  human(db, projectId, down, 'submit')
  human(db, projectId, itemId, 'reopen')
  assert.throws(() => host.startRun(projectId, second), blocked)
  assert.throws(() => human(db, projectId, down, 'accept'), blocked)
  assert.equal(db.prepare('SELECT count(*) n FROM runs').get()!.n, 1)
})

test('self never starts an adapter, disabled executors queue, review and human decisions stay distinct', async t => {
  const adapter = new Pending()
  const { host, db, projectId, itemId, other } = fixture(t, adapter)
  const self = host.createItem(projectId, '本人', 'self').itemId
  await host.run(projectId, self)
  assert.equal(adapter.calls.length, 0)
  assert.equal(db.prepare('SELECT * FROM runs').get(), undefined)
  host.patchBot('ziyan', { projectId, member: true })
  const disabled = host.createItem(projectId, '待安排', 'single_bot', 'ziyan').itemId
  await assert.rejects(host.run(projectId, disabled), { code: 'DISABLED' })
  const result = host.run(projectId, itemId)
  adapter.release()
  await result
  const rows = board(db, projectId)
  assert.equal(rows.queued[0].itemId, disabled)
  assert.equal(rows.review[0].needsIndependentReview, true)
  assert.equal(host.getBotQueue('fdeer', projectId)[0].column, 'review')
  assert.throws(() => human(db, projectId, itemId, 'accept'))
  const artifactId = String(db.prepare('SELECT artifactId FROM artifacts').get()!.artifactId)
  const review = { reviewerId: 'ziyan', artifactId, targetArtifactVersion: 1,
    checks: [{ item: '核对', status: 'verified' as const, evidenceRefs: ['原件'] }] }
  assert.throws(() => submitReview(db, projectId, review))
  assert.equal(host.bots().find(x => x.botId === 'ziyan')!.active, 0)
  host.patchBot('ziyan', { active: true })
  assert.equal(board(db, projectId).review[0].needsHumanDecision, false)
  submitReview(db, projectId, review)
  assert.equal(board(db, projectId).review[0].needsIndependentReview, false)
  assert.equal(board(db, projectId).review[0].needsHumanDecision, true)
  human(db, projectId, itemId, 'accept')
  assert.equal(board(db, projectId).done[0].itemId, itemId)
  assert.throws(() => human(db, other, self, 'permission'))
  human(db, projectId, self, 'permission')
  assert.equal(board(db, projectId).queued.find(x => x.itemId === self)!.decision, 'permission')
  assert.throws(() => db.exec('DELETE FROM work_item_transitions'))
  assert.throws(() => db.exec("UPDATE work_item_transitions SET detail='改写'"))
  assert.throws(() => db.exec('INSERT OR REPLACE INTO work_item_transitions SELECT * FROM work_item_transitions'))
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON work_item_transitions BEGIN SELECT RAISE(ABORT,'disk'); END")
  assert.throws(() => human(db, projectId, self, 'replan'), /disk/)
  assert.equal(host.items(projectId, self)[0].decision_reason, 'permission')
})

test('actual failed run requires attention until replanned', async t => {
  const { host, db, projectId, itemId } = fixture(t, new ScriptedAdapter('fail'))
  await assert.rejects(host.run(projectId, itemId), { code: 'EXECUTION_FAILED' })
  assert.equal(controlRoom(db).groups[2].items[0].reason, 'failed')
  human(db, projectId, itemId, 'replan')
  assert.equal(controlRoom(db).count, 0)
})

test('a bot cannot clear a human dispute and stale reviews cannot release a replacement output', async t => {
  const { db, host, projectId, itemId } = fixture(t)
  host.patchBot('ziyan', { active: true })
  host.patchBot('ziyan', { projectId, member: true })
  await host.run(projectId, itemId)
  const artifactId = String(db.prepare('SELECT artifactId FROM artifacts').get()!.artifactId)
  const review = { artifactId, reviewerId: 'ziyan', targetArtifactVersion: 1,
    checks: [{ item: '核对', status: 'verified' as const, evidenceRefs: ['原件'] }] }
  human(db, projectId, itemId, 'disputed')
  submitReview(db, projectId, review)
  assert.equal(controlRoom(db).groups[2].items[0].reason, 'disputed')
  assert.throws(() => human(db, projectId, itemId, 'accept'))
  human(db, projectId, itemId, 'replan')
  await host.run(projectId, itemId)
  submitReview(db, projectId, review)
  assert.equal(board(db, projectId).review[0].needsIndependentReview, true)
  assert.throws(() => human(db, projectId, itemId, 'accept'))
})
