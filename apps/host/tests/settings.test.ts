import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, Pending } from './fixture.ts'
import { ScriptedAdapter } from '../src/harness/index.ts'
import { runRecord } from '../src/service/traces.ts'

test('engine provenance, factory vs follow, pinned bot and Run survive a global change and reopen', async t => {
  const { host, projectId, itemId, botId, reopen } = fixture(t)
  const layer = { projectId, botId }, task = { projectId, itemId }
  host.configure({}, 'set', { engine: 'pi' })
  assert.equal(host.settings(task).sources.engine, '全局默认')
  host.configure({ projectId }, 'set', { engine: 'claude' })
  assert.equal(host.settings(layer).sources.engine, '跟随项目')
  assert.equal(host.configure(layer, 'default').engine, 'scripted')
  assert.equal(host.configure(layer, 'follow').engine, 'claude')
  const pinned = host.configure(layer, 'set', { engine: 'codex' })
  assert.equal(pinned.sources.engine, '单独指定')
  assert.equal(pinned.pinned, true)
  const run = await host.run(projectId, itemId)
  assert.ok('runId' in run)
  host.configure({ projectId }, 'follow')
  host.configure({}, 'set', { engine: 'claude' })
  const again = reopen()
  assert.equal(again.settings(task).engine, 'codex')
  assert.equal(again.configure(task, 'set', { engine: 'pi' }).engine, 'pi')
  assert.equal(again.configure(task, 'follow').engine, 'codex')
  assert.deepEqual(runRecord(again.db, projectId, String(run.runId)), run)
  assert.equal(run.settings.engine, 'codex')
  assert.equal(run.adapter, 'scripted')
})

test('permissions intersect project, bot, task and actual capabilities', async t => {
  const { host, db, projectId, itemId, botId } = fixture(t, new ScriptedAdapter('tool'))
  const layer = { projectId, botId }, task = { projectId, itemId }
  const all = ['execute', 'tool', 'network']
  for (const target of [{}, { projectId }, layer, task]) host.configure(target, 'set', { permissions: all })
  assert.deepEqual(host.settings(task).permissions, ['execute', 'tool'])
  for (const target of [{ projectId }, layer, task]) {
    host.configure(target, 'set', { permissions: ['execute'] })
    assert.deepEqual(host.settings(task).permissions, ['execute'])
    await assert.rejects(host.run(projectId, itemId), { code: 'PERMISSION_DENIED' })
    host.configure(target, 'follow')
  }
  host.configure({ projectId }, 'set', { permissions: [] })
  host.configure(task, 'set', { permissions: all })
  await assert.rejects(host.run(projectId, itemId), { code: 'PERMISSION_DENIED' })
  assert.equal(db.prepare('SELECT * FROM assignments').all().length, 0)
})

test('sum of 25+25+15 blocked before launch, simultaneous caps and atomic reservations', async t => {
  const adapter = new Pending()
  const { host, db, projectId, itemId, botId } = fixture(t, adapter)
  host.configure({}, 'set', { budget: 100 })
  host.configure({ projectId }, 'set', { budget: 70 })
  host.configure({ projectId, itemId }, 'set', { budget: 60 })
  await assert.rejects(host.run(projectId, itemId, { estimates: [25, 25, 15] }), {
    code: 'BUDGET_EXCEEDED', details: { violations: [{ scope: 'task', total: 65, limit: 60, reserved: 0 }] }
  })
  for (const estimates of [[], [-1], [NaN], [0.001]]) {
    await assert.rejects(host.run(projectId, itemId, { estimates }), { code: 'INVALID_INPUT' })
  }
  assert.equal(db.prepare('SELECT * FROM assignments').all().length, 0)
  assert.equal(adapter.calls.length, 0)
  const pending = host.run(projectId, itemId, { estimates: [25, 25, 10] })
  await assert.rejects(host.run(projectId, itemId), { code: 'BUSY' })
  const second = host.createItem(projectId, '第二项', 'single_bot', botId)
  await assert.rejects(host.run(projectId, second.itemId, { estimates: [11] }), { code: 'BUDGET_EXCEEDED' })
  assert.equal(adapter.calls.length, 1)
  adapter.release()
  assert.equal((await pending).status, 'completed')
  assert.equal((await host.run(projectId, second.itemId, { estimates: [11] })).status, 'completed')
})

for (const field of ['permissions', 'budget', 'membership', 'disable', 'restore']) {
  test('immediate pause without automatic restart or late success on ' + field, async t => {
    const adapter = new Pending()
    const { host, db, projectId, itemId, botId, other, reopen } = fixture(t, adapter, 'zhiwei')
    const target = { projectId }
    host.configure(target, 'set', { budget: 10 })
    const backup = host.snapshot(projectId)
    host.configure(target, 'set', { budget: 50 })
    const pending = host.run(projectId, itemId, { estimates: [5] })
    const { signal, runId } = adapter.calls[0]
    const before = runRecord(db, projectId, runId)
    host.configure({}, 'set', { engine: 'pi' })
    host.configure({ projectId, itemId }, 'set', { budget: 55 })
    assert.equal(host.settings({ projectId, itemId }).budget, 50)
    assert.equal(host.settings({ projectId, itemId }).sources.budget, '跟随项目')
    host.configure({ projectId: other }, 'set', { permissions: [] })
    assert.deepEqual(runRecord(db, projectId, runId), before)
    if (field === 'permissions') host.configure(target, 'set', { permissions: ['execute'] })
    if (field === 'budget') host.configure(target, 'set', { budget: 40 })
    if (field === 'membership') host.patchBot(botId, { projectId, member: false })
    if (field === 'disable') host.patchBot(botId, { active: false })
    if (field === 'restore') host.restore(projectId, backup)
    assert.equal(signal.aborted, true)
    assert.equal(host.items(projectId)[0].status, 'paused')
    assert.equal(runRecord(db, projectId, runId).status, 'paused')
    host.configure(target, 'follow')
    host.patchBot(botId, { projectId, member: true })
    host.patchBot(botId, { active: true })
    adapter.release()
    assert.equal((await pending).status, 'paused')
    assert.equal(adapter.calls.length, 1)
    const again = reopen()
    assert.equal(again.items(projectId)[0].status, 'paused')
    assert.equal(again.db.prepare('SELECT * FROM artifacts').all().length, 0)
  })
}

test('scoped frozen snapshot, diff, version rejection, failed restore rollback and restart', t => {
  const { host, db, projectId, itemId, other, reopen } = fixture(t)
  host.configure({ projectId }, 'set', { budget: 25, permissions: ['execute'] })
  host.configure({ projectId, itemId }, 'set', { engine: 'pi' })
  const backup = host.snapshot(projectId)
  assert.ok(Object.isFrozen(backup.entries[0].value.permissions))
  host.configure({ projectId }, 'set', { budget: 30, engine: 'codex' })
  host.configure({ projectId, itemId }, 'follow')
  const current = host.snapshot(projectId)
  assert.equal(host.diff(projectId, backup).length, 2)
  assert.throws(() => host.restore(projectId, { ...backup, version: 99 }), { code: 'SNAPSHOT_VERSION' })
  assert.throws(() => host.restore(other, backup))
  assert.throws(() => host.restore(other, { ...backup, projectId: other }))
  assert.deepEqual(host.snapshot(projectId), current)
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON settings_overrides WHEN NEW.scope='task' BEGIN SELECT RAISE(ABORT,'disk'); END")
  assert.throws(() => host.restore(projectId, backup), /disk/)
  assert.deepEqual(host.snapshot(projectId), current)
  db.exec('DROP TRIGGER fail')
  assert.deepEqual(host.restore(projectId, backup), backup)
  assert.deepEqual(reopen().diff(projectId, backup), [])
})

test('restoring a bot preference never renews revoked membership', async t => {
  const { host, projectId, itemId, botId } = fixture(t)
  const target = { projectId, botId }
  host.configure(target, 'set', { engine: 'pi' })
  const backup = host.snapshot(projectId)
  host.configure(target, 'follow')
  host.patchBot(botId, { projectId, member: false })
  assert.deepEqual(host.restore(projectId, backup), backup)
  assert.equal(host.settings(target).engine, 'pi')
  await assert.rejects(host.run(projectId, itemId), { code: 'NOT_MEMBER' })
})

test('failed pause rolls back settings and does not abort a running adapter', async t => {
  const adapter = new Pending()
  const { host, db, projectId, itemId } = fixture(t, adapter)
  const pending = host.run(projectId, itemId)
  db.exec("CREATE TRIGGER fail BEFORE UPDATE ON runs WHEN NEW.status='paused' BEGIN SELECT RAISE(ABORT,'disk'); END")
  assert.throws(() => host.configure({ projectId }, 'set', { permissions: [] }), /disk/)
  assert.equal(adapter.calls[0].signal.aborted, false)
  assert.equal(host.items(projectId, itemId)[0].status, 'running')
  assert.ok(host.settings({ projectId, itemId }).permissions.includes('execute'))
  adapter.release()
  assert.equal((await pending).status, 'completed')
})
