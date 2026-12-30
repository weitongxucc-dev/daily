import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync, existsSync } from 'node:fs'
import { openDatabase } from '../src/db/index.ts'
import { Host } from '../src/service/host.ts'
import { ScriptedAdapter, probe } from '../src/harness/index.ts'
import { traces, originalMessage } from '../src/service/traces.ts'
import { fixture, Pending } from './fixture.ts'

test('WAL, FTS5, foreign keys, migrations, independent roster switches and restart', t => {
  const { host, db, reopen, path } = fixture(t)
  assert.equal(db.prepare('PRAGMA journal_mode').get()!.journal_mode, 'wal')
  assert.equal(db.prepare('PRAGMA foreign_keys').get()!.foreign_keys, 1)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  assert.equal(db.prepare("SELECT * FROM work_search WHERE work_search MATCH '核对'").all().length, 1)
  assert.deepEqual(host.bots().map(b => b.name), ['Fdeer', '知微', '明远', '行之', '紫烟'])
  assert.throws(() => host.patchBot('fdeer', { hidden: true, active: false }), { code: 'ALWAYS_ACTIVE' })
  assert.throws(() => host.deleteBot('fdeer'), { code: 'ALWAYS_ACTIVE' })
  assert.throws(() => db.exec("DELETE FROM bots WHERE botId='fdeer'"))
  assert.throws(() => db.exec("UPDATE bots SET active=0 WHERE botId='fdeer'"))
  assert.equal(host.bots()[0].hidden, 0)
  host.patchBot('zhiwei', { active: true, hidden: true })
  host.patchBot('ziyan', { active: true })
  host.patchBot('ziyan', { active: false })
  const again = reopen()
  assert.deepEqual(again.bots().filter(b => b.active).map(b => b.name), ['Fdeer', '知微'])
  assert.equal(again.bots()[1].hidden, 1)
  assert.equal(again.db.prepare('SELECT version FROM schema_migrations').get()!.version, 1)
  again.db.exec('INSERT INTO schema_migrations VALUES(99,0)')
  assert.throws(() => openDatabase(path), { code: 'SCHEMA_VERSION' })
  assert.equal(again.bots().length, 5)
})

test('self starts nothing, single_bot persists E4, tools and artifact with original identity', async t => {
  const adapter = new Pending()
  const { db, host, projectId, itemId, reopen } = fixture(t, adapter)
  const manual = host.createItem(projectId, '自己做', 'self')
  await host.run(projectId, manual.itemId)
  assert.equal(adapter.calls.length, 0)
  for (const table of ['assignments', 'runs', 'work_steps', 'artifacts']) {
    assert.equal(db.prepare('SELECT * FROM ' + table).all().length, 0)
  }
  const start = Date.now()
  const service = new Host(db, new ScriptedAdapter('tool'))
  const options = { requestId: 'same-request' }
  const run = await service.run(projectId, itemId, options)
  assert.ok('runId' in run)
  const runId = String(run.runId)
  assert.equal(run.status, 'completed')
  assert.deepEqual(await service.run(projectId, itemId, options), run)
  const end = Date.now()
  const again = reopen()
  const { spans, artifacts } = traces(again.db, projectId, runId)
  assert.equal(again.db.prepare('SELECT * FROM assignments').all().length, 1)
  assert.equal(again.db.prepare('SELECT status FROM tool_attempts').get()!.status, 'succeeded')
  assert.equal(again.items(projectId, itemId)[0].status, 'review')
  assert.equal(artifacts[0].content, '离线演练已完成。')
  assert.equal(artifacts[0].stepId, spans.at(-1)!.stepId)
  assert.equal(spans.at(-1)!.endMs, run.endMs)
  assert.deepEqual(spans.map(s => s.lane), ['input', 'tool', 'model'])
  for (const span of spans) {
    assert.ok(start <= Number(span.startMs) && Number(span.startMs) <= Number(span.endMs) && Number(span.endMs) <= end)
    assert.equal(span.detail.id, span.id)
    const msg = originalMessage(again.db, projectId, runId, String(span.messageId))
    assert.equal(msg.content, span.detail.tabs[0].content)
  }
  for (const id of [undefined, null, '', 'stale']) {
    assert.throws(() => originalMessage(again.db, projectId, runId, id), { message: '找不到原消息' })
  }
})

test('project fence rejects foreign rows, settings, traces, messages and links', async t => {
  const { db, host, projectId, itemId, other } = fixture(t)
  const run = await host.run(projectId, itemId)
  assert.ok('runId' in run)
  const runId = String(run.runId)
  const message = String(traces(db, projectId, runId).spans[0].messageId)
  const denied = { code: 'PROJECT_SCOPE' }
  for (const read of [
    () => host.items(other, itemId), () => host.items('missing'),
    () => host.settings({ projectId: other, itemId }), () => traces(db, other, runId),
    () => originalMessage(db, other, runId, message), () => host.cancel(other, runId)
  ]) assert.throws(read, denied)
  await assert.rejects(host.run(other, itemId), denied)
  assert.throws(() => db.prepare("INSERT INTO decisions VALUES('id',?,?,'a','yes',1)").run(other, itemId))
  const second = await host.run(projectId, itemId)
  assert.ok('runId' in second)
  assert.throws(() => originalMessage(db, projectId, String(second.runId), message), { message: '找不到原消息' })
})

test('disabled, absent and revoked membership block before assignment', async t => {
  const { host, db, projectId } = fixture(t)
  const { itemId } = host.createItem(projectId, '核对', 'single_bot', 'zhiwei')
  await assert.rejects(host.run(projectId, itemId), { code: 'DISABLED' })
  host.patchBot('zhiwei', { active: true })
  await assert.rejects(host.run(projectId, itemId), { code: 'NOT_MEMBER' })
  host.patchBot('zhiwei', { projectId, member: true })
  host.patchBot('zhiwei', { projectId, member: false })
  await assert.rejects(host.run(projectId, itemId), { code: 'NOT_MEMBER' })
  assert.equal(db.prepare('SELECT * FROM assignments').all().length, 0)
})

test('write failures roll back admission and never publish a partial success', async t => {
  const { host, db, projectId, itemId } = fixture(t)
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON runs BEGIN SELECT RAISE(ABORT,'write failed'); END")
  await assert.rejects(host.run(projectId, itemId), /write failed/)
  assert.equal(db.prepare('SELECT * FROM assignments').all().length, 0)
  assert.equal(host.items(projectId)[0].status, 'todo')
  db.exec("DROP TRIGGER fail; CREATE TRIGGER fail BEFORE INSERT ON artifacts BEGIN SELECT RAISE(ABORT,'disk'); END")
  await assert.rejects(host.run(projectId, itemId))
  assert.equal(db.prepare('SELECT status FROM runs').get()!.status, 'failed')
  assert.equal(db.prepare('SELECT * FROM artifacts').all().length, 0)
  assert.equal(db.prepare("SELECT * FROM work_steps WHERE title='已交出成果'").all().length, 0)
})

test('adapter exceptions, scripted cancellation and explicit stop are durable', async t => {
  const adapter = new Pending()
  const { db, host, projectId, itemId, reopen } = fixture(t, adapter)
  await assert.rejects(new Host(db, new ScriptedAdapter('fail')).run(projectId, itemId), { code: 'EXECUTION_FAILED' })
  const cancelled = await new Host(db, new ScriptedAdapter('cancel')).run(projectId, itemId)
  assert.equal(cancelled.status, 'cancelled')
  const pending = host.run(projectId, itemId)
  host.cancel(projectId, adapter.calls[0].runId)
  assert.equal(adapter.calls[0].signal.aborted, true)
  adapter.release()
  assert.equal((await pending).status, 'cancelled')
  const again = reopen()
  assert.deepEqual(again.db.prepare('SELECT status FROM runs ORDER BY rowid').all().map(r => r.status),
    ['failed', 'cancelled', 'cancelled'])
  assert.equal(again.db.prepare('SELECT * FROM artifacts').all().length, 0)
})

test('probe detects only executable files without launching them', t => {
  const { dir } = fixture(t)
  const marker = join(dir, 'executed')
  writeFileSync(join(dir, 'claude'), '#!/bin/sh\ntouch "' + marker + '"', { mode: 0o700 })
  writeFileSync(join(dir, 'codex'), '', { mode: 0o600 })
  assert.deepEqual(probe({ PATH: dir }).filter(x => x.available), [{ engine: 'claude', available: true }])
  assert.equal(existsSync(marker), false)
})
