import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../src/db/index.ts'
import { Host } from '../src/service/host.ts'
import { fixture } from './fixture.ts'

function legacy(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'daily-v1-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'old.sqlite')
  const db = new DatabaseSync(path)
  db.exec(readFileSync(new URL('../src/db/schema.sql', import.meta.url), 'utf8'))
  db.exec(`CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, appliedMs INTEGER NOT NULL) STRICT;
    INSERT INTO schema_migrations VALUES(1,10);
    INSERT INTO projects VALUES('p','甲');
    INSERT INTO project_memberships VALUES('p','fdeer',1);
    INSERT INTO work_items VALUES('i','p','核对样例数据','single_bot','fdeer','running');
    INSERT INTO assignments VALUES('a','req','p','i','fdeer',1,'running');
    INSERT INTO runs VALUES('r','p','a','i','fdeer','running',1,NULL,'scripted','{}',0);
    INSERT INTO work_steps VALUES('s','p','r',1,'步骤','done');
    INSERT INTO tool_attempts VALUES('x','p','r','s','key','local','核对','succeeded','receipt');`)
  return { db, path }
}

test('migrate populated v1, recover legacy live run, retain tool receipt, split board state, reopen', t => {
  const { db, path } = legacy(t)
  db.close()
  const next = openDatabase(path)
  const host = new Host(next)
  assert.deepEqual(next.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(x => x.version), [1, 2, 3])
  assert.deepEqual(next.prepare('PRAGMA foreign_key_check').all(), [])
  assert.equal(host.searchItems('p', '核对')[0].itemId, 'i')
  assert.equal(host.searchItems('p', '对样例')[0].itemId, 'i')
  assert.equal(host.items('p')[0].board_status, 'in_progress')
  assert.deepEqual(host.recoverOnStartup(), { paused: 1, unknown: 0 })
  assert.equal(host.items('p')[0].status, 'paused')
  assert.equal(next.prepare('SELECT checkpoint_step FROM runs').get()!.checkpoint_step, 1)
  assert.throws(() => next.exec("UPDATE work_items SET status='nonsense'"))
  next.close()
  const again = openDatabase(path)
  t.after(() => again.close())
  const tool = again.prepare('SELECT * FROM tool_attempts').get()!
  assert.equal(tool.receiptRef, 'receipt')
  assert.equal(tool.idempotency_key, 'key')
  assert.equal(tool.idempotencyKey, 'key')
  assert.equal(tool.target_system, 'local')
  assert.equal(tool.action_kind, '核对')
  assert.equal(again.prepare('SELECT count(*) n FROM schema_migrations').get()!.n, 3)
})

test('populated v2 upgrades atomically, retains its lease and refuses user_version 4', t => {
  const { db, path } = legacy(t)
  db.exec(readFileSync(new URL('../src/db/v2.sql', import.meta.url), 'utf8'))
  db.exec(`INSERT INTO schema_migrations VALUES(2,20);
    UPDATE runs SET fencing_token=73, spent_cents=250;
    CREATE TRIGGER stop BEFORE INSERT ON schema_migrations BEGIN SELECT RAISE(ABORT,'disk'); END`)
  db.close()
  assert.throws(() => openDatabase(path), /disk/)
  const old = new DatabaseSync(path)
  assert.equal(old.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 2)
  assert.equal(old.prepare('SELECT * FROM bots').get()!.role, undefined)
  assert.equal(old.prepare("SELECT 1 FROM sqlite_schema WHERE name='graph_entities'").get(), undefined)
  old.exec('DROP TRIGGER stop')
  old.close()
  const next = openDatabase(path)
  assert.equal(next.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 3)
  assert.deepEqual(next.prepare('PRAGMA foreign_key_check').all(), [])
  const run = next.prepare('SELECT * FROM runs').get()!
  assert.equal(run.fencing_token, 73)
  assert.equal(run.spent_cents, 250)
  assert.equal(next.prepare('SELECT receiptRef FROM tool_attempts').get()!.receiptRef, 'receipt')
  next.exec('PRAGMA user_version=4')
  next.close()
  const before = readFileSync(path)
  assert.throws(() => openDatabase(path), { code: 'SCHEMA_VERSION' })
  assert.deepEqual(readFileSync(path), before)
})

test('future database refused byte-for-byte without changing journal mode', t => {
  const { db, path } = legacy(t)
  db.exec("PRAGMA journal_mode=DELETE; INSERT INTO schema_migrations VALUES(99,0)")
  db.close()
  const before = readFileSync(path)
  assert.throws(() => openDatabase(path), { code: 'SCHEMA_VERSION' })
  assert.deepEqual(readFileSync(path), before)
})

test('future version in an uncheckpointed WAL is refused without a write on close', t => {
  const { db, path } = legacy(t)
  db.close()
  const child = spawnSync(process.execPath, ['-e', `
    const db = new (require('node:sqlite').DatabaseSync)(process.argv[1])
    db.exec('PRAGMA journal_mode=WAL; INSERT INTO schema_migrations VALUES(99,0)')
    process.exit(0)
  `, path])
  assert.equal(child.status, 0)
  const before = readFileSync(path), wal = readFileSync(path + '-wal')
  assert.throws(() => openDatabase(path), { code: 'SCHEMA_VERSION' })
  assert.deepEqual(readFileSync(path), before)
  assert.deepEqual(readFileSync(path + '-wal'), wal)
})

test('failure at the end of migration rolls back v2 tables, columns and history', t => {
  const { db, path } = legacy(t)
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON schema_migrations BEGIN SELECT RAISE(ABORT,'disk'); END")
  db.close()
  assert.throws(() => openDatabase(path), /disk/)
  const old = new DatabaseSync(path)
  t.after(() => old.close())
  assert.equal(old.prepare('SELECT count(*) n FROM schema_migrations').get()!.n, 1)
  assert.equal(old.prepare('SELECT * FROM runs').get()!.checkpoint_step, undefined)
  assert.equal(old.prepare('SELECT * FROM tool_attempts').get()!.idempotencyKey, 'key')
  assert.equal(old.prepare("SELECT 1 FROM sqlite_schema WHERE name='work_items_fts'").get(), undefined)
})

test('trigram and short Chinese substrings track inserts, updates and deletes within each project', t => {
  const { host, db, projectId, other } = fixture(t)
  const { itemId } = host.createItem(projectId, '核对样例数据', 'self')
  host.createItem(other, '核对样例数据', 'self')
  const matches = (q: string) => host.searchItems(projectId, q).map(row => row.itemId)
  assert.ok(matches('核对').includes(itemId))
  assert.deepEqual(matches('对样例'), [itemId])
  assert.deepEqual(matches('对样'), [itemId])
  assert.deepEqual(matches('" OR *'), [])
  db.prepare('UPDATE work_items SET title=? WHERE itemId=?').run('请复查文档', itemId)
  assert.deepEqual(matches('对样例'), [])
  assert.ok(!matches('核对').includes(itemId))
  assert.deepEqual(matches('复查文'), [itemId])
  db.prepare('DELETE FROM work_items WHERE itemId=?').run(itemId)
  assert.deepEqual(matches('复查文'), [])
  assert.deepEqual(matches('复查'), [])
  assert.equal(host.searchItems(other, '对样例').length, 1)
})

test('equal explicit overrides remain distinguishable from inheritance per field', t => {
  const { host, projectId, itemId } = fixture(t)
  const target = { projectId, itemId }
  host.configure({ projectId }, 'set', { budget: 30 })
  const same = host.configure(target, 'set', { budget: 30, permissions: ['execute', 'tool'] })
  assert.deepEqual(same.isExplicitOverride, { engine: false, budget: true, permissions: true })
  assert.equal(host.configure(target, 'follow').isExplicitOverride.budget, false)
})
