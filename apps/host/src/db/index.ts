import { DatabaseSync } from 'node:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import { HostError, denied, required } from '../errors.ts'

export type DB = DatabaseSync

const callbacks = new WeakMap<DB, (() => void)[]>()

export function afterCommit(db: DB, notify: () => void) {
  const pending = callbacks.get(db)
  if (pending) pending.push(notify)
  else if (!db.isTransaction) notify()
}

export function transaction<T>(db: DB, action: () => T, mode: 'write' | 'read' = 'write'): T {
  db.exec(mode === 'read' ? 'BEGIN' : 'BEGIN IMMEDIATE')
  const pending: (() => void)[] = []
  callbacks.set(db, pending)
  let result: T
  try {
    result = action()
    db.exec('COMMIT')
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  } finally {
    callbacks.delete(db)
  }
  for (const notify of pending) notify()
  return result
}

const migrations = ['./schema.sql', './v2.sql', './v3.sql', './v4.sql', './v5.sql', './v6.sql', './v7.sql', './v8.sql', './v9.sql', './v10.sql']
export const LATEST_VERSION = migrations.length

export function version(db: DB) {
  const present = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='schema_migrations'").get()
  const rows = present ? db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() : []
  if (Number(db.prepare('PRAGMA user_version').get()!.user_version) > LATEST_VERSION ||
      rows.length > LATEST_VERSION || rows.some((r, i) => r.version !== i + 1)) {
    throw new HostError('SCHEMA_VERSION', '暂时无法打开这个版本的数据，请先更新应用。')
  }
  return rows.length
}

export function openDatabase(path: string) {
  // Closing even an unused writable connection may checkpoint a future version's WAL.
  if (existsSync(path)) {
    const reader = new DatabaseSync(path, { readOnly: true })
    try {
      reader.exec('PRAGMA busy_timeout=5000')
      version(reader)
    } finally {
      reader.close()
    }
  }
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL')
    transaction(db, () => {
      const current = version(db)
      db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, appliedMs INTEGER NOT NULL) STRICT')
      for (let i = current; i < LATEST_VERSION; i++) {
        db.exec(readFileSync(new URL(migrations[i], import.meta.url), 'utf8'))
        db.prepare('INSERT INTO schema_migrations VALUES(?,?)').run(i + 1, Date.now())
      }
    })
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function project(db: DB, projectId: string) {
  if (!db.prepare('SELECT 1 FROM projects WHERE projectId=?').get(required(projectId))) denied()
  return projectId
}

export function item(db: DB, projectId: string, itemId: string) {
  return db.prepare('SELECT * FROM work_items WHERE projectId=? AND itemId=?')
    .get(required(projectId), required(itemId)) ?? denied()
}

export function bot(db: DB, botId: string) {
  const row = db.prepare('SELECT * FROM bots WHERE botId=?').get(required(botId))
  if (!row) throw new HostError('BOT_MISSING', '找不到这位助手。', 404)
  return row
}

export function membership(db: DB, projectId: string, botId: string) {
  const row = db.prepare('SELECT active FROM project_memberships WHERE projectId=? AND botId=?')
    .get(required(projectId), required(botId))
  if (!row?.active) throw new HostError('NOT_MEMBER', '请先授权这位助手参与当前项目。', 403)
}
