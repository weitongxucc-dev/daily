import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { HostError, denied, required } from '../errors.ts'

export type DB = DatabaseSync

export function transaction<T>(db: DB, write: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = write()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

export function openDatabase(path: string) {
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL')
    transaction(db, () => {
      db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, appliedMs INTEGER NOT NULL) STRICT')
      const versions = db.prepare('SELECT version FROM schema_migrations').all()
      if (!versions.length) {
        db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
        db.prepare('INSERT INTO schema_migrations VALUES(1,?)').run(Date.now())
      } else if (versions.length !== 1 || versions[0].version !== 1) {
        throw new HostError('SCHEMA_VERSION', '暂时无法打开这个版本的数据，请先更新应用。')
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
