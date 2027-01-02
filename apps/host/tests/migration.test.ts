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

function migrateTo(db: DatabaseSync, version: number) {
  for (let i = 2; i <= version; i++) {
    db.exec(readFileSync(new URL('../src/db/v' + i + '.sql', import.meta.url), 'utf8'))
    db.prepare('INSERT INTO schema_migrations VALUES(?,0)').run(i)
  }
}

function rolledBack(db: DatabaseSync, path: string) {
  db.close()
  assert.throws(() => openDatabase(path), /disk/)
  return new DatabaseSync(path)
}

function allowRetry(old: DatabaseSync) {
  old.exec('DROP TRIGGER stop')
  old.close()
}

test('migrate populated v1, recover legacy live run, retain tool receipt, split board state, reopen', t => {
  const { db, path } = legacy(t)
  db.close()
  const next = openDatabase(path)
  const host = new Host(next)
  assert.equal(next.prepare(`SELECT count(*) n FROM pragma_table_list WHERE strict=1 AND name IN
    ('skills','skill_feedback','mcp_connectors','repo_issues','repo_pull_requests')`).get()!.n, 5)
  assert.deepEqual(next.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(x => x.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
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
  assert.equal(again.prepare('SELECT count(*) n FROM schema_migrations').get()!.n, 10)
})

test('populated v2 upgrades atomically, retains its lease and refuses user_version 11', t => {
  const { db, path } = legacy(t)
  migrateTo(db, 2)
  db.exec(`UPDATE runs SET fencing_token=73, spent_cents=250;
    CREATE TRIGGER stop BEFORE INSERT ON schema_migrations BEGIN SELECT RAISE(ABORT,'disk'); END`)
  const old = rolledBack(db, path)
  assert.equal(old.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 2)
  assert.equal(old.prepare('SELECT * FROM bots').get()!.role, undefined)
  assert.equal(old.prepare("SELECT 1 FROM sqlite_schema WHERE name='graph_entities'").get(), undefined)
  allowRetry(old)
  const next = openDatabase(path)
  assert.equal(next.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 10)
  assert.deepEqual(next.prepare('PRAGMA foreign_key_check').all(), [])
  const run = next.prepare('SELECT * FROM runs').get()!
  assert.equal(run.fencing_token, 73)
  assert.equal(run.spent_cents, 250)
  assert.equal(next.prepare('SELECT receiptRef FROM tool_attempts').get()!.receiptRef, 'receipt')
  next.exec('PRAGMA user_version=11')
  next.close()
  const before = readFileSync(path)
  assert.throws(() => openDatabase(path), { code: 'SCHEMA_VERSION' })
  assert.deepEqual(readFileSync(path), before)
})

test('v3 mail and verdict survive a failed v4 migration, upgrade, reopen and future schema refusal', t => {
  const { db, path } = legacy(t)
  migrateTo(db, 3)
  db.exec(`INSERT INTO agent_messages VALUES('m','p','r','user','输入');
    INSERT INTO artifacts VALUES('art','p','r','s',1,'working','初稿');
    INSERT INTO reviews VALUES('v','p','art',1,'zhiwei','待核实','returned');
    CREATE TRIGGER stop BEFORE INSERT ON schema_migrations WHEN NEW.version=4
    BEGIN SELECT RAISE(ABORT,'disk'); END`)
  const old = rolledBack(db, path)
  assert.equal(old.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 3)
  assert.equal(old.prepare('SELECT * FROM reviews').get()!.reviewerId, 'zhiwei')
  assert.equal(old.prepare('SELECT * FROM agent_messages').get()!.origin_ref, undefined)
  assert.equal(old.prepare("SELECT 1 FROM sqlite_schema WHERE name='cost_ledger'").get(), undefined)
  allowRetry(old)
  const next = openDatabase(path)
  assert.equal(next.prepare('PRAGMA busy_timeout').get()!.timeout, 5000)
  assert.equal(next.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 10)
  assert.equal(next.prepare('SELECT * FROM reviews').get()!.author_bot_id, 'fdeer')
  assert.equal(JSON.parse(String(next.prepare('SELECT checks FROM reviews').get()!.checks)), '待核实')
  assert.equal(next.prepare('SELECT * FROM agent_messages').get()!.content, '输入')
  assert.deepEqual(next.prepare('PRAGMA foreign_key_check').all(), [])
  next.close()
  const again = openDatabase(path)
  assert.equal(again.prepare('SELECT * FROM reviews').get()!.verdict, 'returned')
  again.exec('INSERT INTO schema_migrations VALUES(11,0)')
  again.close()
  const before = readFileSync(path)
  assert.throws(() => openDatabase(path), { code: 'SCHEMA_VERSION' })
  assert.deepEqual(readFileSync(path), before)
})

test('v4 rollback removes all v5 changes, then migrates once with original data intact', t => {
  const { db, path } = legacy(t)
  migrateTo(db, 4)
  db.exec(`UPDATE runs SET status='completed';
    UPDATE work_items SET status='review';
    INSERT INTO artifacts VALUES('output','p','r','s',1,'working','原稿');
    INSERT INTO reviews VALUES('first','p','output',1,'zhiwei','fdeer','[]','needs_review');
    INSERT INTO reviews VALUES('last','p','output',1,'zhiwei','fdeer','[]','approved');
    INSERT INTO work_items(itemId,projectId,title,executorMode,botId,status)
      VALUES('waiting','p','等待检查','single_bot','fdeer','review');
    CREATE TRIGGER stop BEFORE INSERT ON schema_migrations BEGIN SELECT RAISE(ABORT,'disk'); END`)
  const old = rolledBack(db, path)
  assert.equal(old.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 4)
  assert.equal(old.prepare("SELECT name FROM sqlite_schema WHERE name='meetings'").get(), undefined)
  assert.equal(old.prepare('SELECT * FROM work_items').get()!.needs_independent_review, undefined)
  allowRetry(old)
  for (let i = 0; i < 2; i++) {
    const next = openDatabase(path)
    assert.equal(next.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 10)
    assert.deepEqual(next.prepare('SELECT * FROM work_items ORDER BY itemId').all()
      .map(row => [row.itemId,row.needs_independent_review,row.decision_reason]), [['i',0,null],['waiting',1,null]])
    assert.equal(next.prepare('SELECT receiptRef FROM tool_attempts').get()!.receiptRef, 'receipt')
    assert.deepEqual(next.prepare('PRAGMA foreign_key_check').all(), [])
    next.close()
  }
})

test('v5 survives v6 failure without partial tables or lost work, then upgrades exactly once', t => {
  const { db, path } = legacy(t)
  migrateTo(db, 5)
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON schema_migrations BEGIN SELECT RAISE(ABORT,'disk'); END")
  const old = rolledBack(db, path)
  assert.equal(old.prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'delivery_%'").get(), undefined)
  assert.equal(old.prepare('SELECT * FROM work_items').get()!.delivery_review, undefined)
  allowRetry(old)
  for (let i = 0; i < 2; i++) {
    const next = openDatabase(path)
    assert.equal(next.prepare('SELECT count(*) n FROM schema_migrations').get()!.n, 10)
    assert.equal(next.prepare('SELECT * FROM work_items').get()!.delivery_review, null)
    assert.equal(next.prepare('SELECT receiptRef FROM tool_attempts').get()!.receiptRef, 'receipt')
    assert.deepEqual(next.prepare('PRAGMA foreign_key_check').all(), [])
    next.close()
  }
})

test('v6 rollback leaves no partial AI tables, then v7 reopens with all three strict tables', t => {
  const { db, path } = legacy(t)
  migrateTo(db, 6)
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON schema_migrations BEGIN SELECT RAISE(ABORT,'disk'); END")
  const old = rolledBack(db, path)
  const tables = `SELECT name,strict FROM pragma_table_list
    WHERE name IN ('project_repos','action_approvals','work_item_plans')`
  assert.deepEqual(old.prepare(tables).all(), [])
  assert.equal(old.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 6)
  allowRetry(old)
  for (let i = 0; i < 2; i++) {
    const next = openDatabase(path)
    assert.deepEqual(next.prepare(tables).all().map(row => row.strict), [1,1,1])
    assert.equal(next.prepare('SELECT count(*) n FROM schema_migrations').get()!.n, 10)
    assert.deepEqual(next.prepare('PRAGMA foreign_key_check').all(), [])
    next.close()
  }
})

test('v7 rollback, retry, backfill and reopen all workspace tables exactly once', t => {
  const { db, path } = legacy(t)
  migrateTo(db, 7)
  db.exec(`INSERT INTO fact_overview_blocks VALUES('b','p','org','confirmed_fact','迁移样例','["a"]',0,0,'human',1);
    CREATE TRIGGER stop BEFORE INSERT ON schema_migrations BEGIN SELECT RAISE(ABORT,'disk'); END`)
  const old = rolledBack(db, path)
  assert.equal(old.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 7)
  assert.equal(old.prepare("SELECT 1 FROM sqlite_schema WHERE name='workspace_fts'").get(), undefined)
  allowRetry(old)
  for (let i = 0; i < 2; i++) {
    const next = openDatabase(path)
    assert.equal(next.prepare('SELECT count(*) n FROM schema_migrations').get()!.n, 10)
    assert.equal(next.prepare(`SELECT count(*) n FROM pragma_table_list WHERE strict=1 AND name IN
      ('conversations','conversation_messages','proposal_drafts','proposal_draft_blocks',
       'proposal_reviews','documents','document_chunks')`).get()!.n, 7)
    assert.equal(next.prepare("SELECT count(*) n FROM workspace_fts WHERE workspace_fts MATCH '迁移样'").get()!.n, 1)
    assert.deepEqual(next.prepare('PRAGMA foreign_key_check').all(), [])
    next.close()
  }
})

test('v9 retries v10 after rollback and preserves open dissent exactly once on reopen', t => {
  const { db, path } = legacy(t)
  migrateTo(db, 9)
  db.exec(`INSERT INTO conversations(conversationId,projectId,scope,title,createdAt) VALUES('c','p','project','讨论',1);
    INSERT INTO proposal_drafts(conversationId,authorBotId,lastSyncedFactRev) VALUES('c','fdeer',0);
    INSERT INTO proposal_reviews VALUES('r','c',1,0,'zhiwei','counter_evidence','分歧',1);
    CREATE TRIGGER stop BEFORE INSERT ON schema_migrations BEGIN SELECT RAISE(ABORT,'disk'); END`)
  const old = rolledBack(db, path)
  assert.equal(old.prepare('SELECT max(version) v FROM schema_migrations').get()!.v, 9)
  assert.equal(old.prepare("SELECT 1 FROM sqlite_schema WHERE name='dissent_resolutions'").get(), undefined)
  allowRetry(old)
  for (let i = 0; i < 2; i++) {
    const next = openDatabase(path)
    assert.equal(next.prepare('SELECT count(*) n FROM schema_migrations').get()!.n, 10)
    assert.deepEqual(next.prepare('SELECT * FROM dissent_resolutions').all().map(r => r.status), ['open'])
    assert.equal(next.prepare(`SELECT count(*) n FROM pragma_table_list WHERE strict=1 AND name IN
      ('dissent_resolutions','project_issues','acceptance_scopes','eval_suites','eval_cases',
       'eval_runs','eval_case_results','delivery_exports')`).get()!.n, 8)
    assert.deepEqual(next.prepare('PRAGMA foreign_key_check').all(), [])
    next.close()
  }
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
  const old = rolledBack(db, path)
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
