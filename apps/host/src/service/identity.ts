import { type DB, bot, membership, transaction } from '../db/index.ts'
import { check, fields, required } from '../errors.ts'

export function updateProfile(db: DB, botId: string, patch: { name?: string, role?: string }) {
  if ('name' in patch) db.prepare('UPDATE bots SET name=? WHERE botId=?').run(required(patch.name), botId)
  if ('role' in patch) {
    db.prepare('UPDATE bots SET role=?,roleRev=roleRev+1 WHERE botId=? AND role IS NOT ?')
      .run(required(patch.role), botId, patch.role!)
  }
}

export function soulHistory(db: DB, botId: string) {
  bot(db, botId)
  return db.prepare('SELECT * FROM bot_soul_versions WHERE botId=? ORDER BY version DESC').all(botId)
}

export function appendSoul(db: DB, botId: string, input: { content: string, updatedBy: string } |
  { version: number, updatedBy: string }) {
  return transaction(db, () => {
    bot(db, botId)
    const rollback = 'version' in input
    fields(input, [rollback ? 'version' : 'content', 'updatedBy'])
    const read = db.prepare('SELECT * FROM bot_soul_versions WHERE botId=? AND version=?')
    if (rollback) check(Number.isSafeInteger(input.version) && input.version > 0)
    const content = rollback ? read.get(botId, input.version)?.content : input.content
    const next = db.prepare('SELECT coalesce(max(version),0)+1 AS n FROM bot_soul_versions WHERE botId=?')
      .get(botId)!.n
    db.prepare('INSERT INTO bot_soul_versions VALUES(?,?,?,?,?,?)')
      .run(botId, next, required(content), Date.now(), required(input.updatedBy), rollback ? input.version : null)
    return read.get(botId, next)!
  })
}

export function getBotQueue(db: DB, botId: string, projectId: string) {
  membership(db, projectId, botId)
  return db.prepare(`SELECT w.*,r.runId,r.status AS runStatus,r.fencing_token FROM work_items w
    LEFT JOIN runs r ON r.projectId=w.projectId AND r.itemId=w.itemId AND r.botId=w.botId
      AND r.fencing_token=(SELECT max(fencing_token) FROM runs
        WHERE projectId=w.projectId AND itemId=w.itemId AND botId=w.botId)
    WHERE w.projectId=? AND w.botId=? ORDER BY w.rowid`).all(projectId, botId)
}
