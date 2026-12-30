import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export function temporaryLedger() {
  const dir = mkdtempSync(fileURLToPath(new URL('./.run-', import.meta.url)))
  const path = join(dir, 'ledger.db')
  const ledger = new Ledger(path)
  return { ledger, path, close() {
    if (ledger.db.isOpen) ledger.db.close()
    rmSync(dir, { recursive: true })
  } }
}

export class Ledger {
  constructor(path) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS messages(
        messageId TEXT PRIMARY KEY, goal TEXT NOT NULL, scope TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS spans(
        id INTEGER PRIMARY KEY, messageId TEXT NOT NULL REFERENCES messages,
        bot TEXT NOT NULL, title TEXT NOT NULL, lane TEXT NOT NULL CHECK(lane IN ('model','tool')),
        status TEXT NOT NULL CHECK(status IN ('done','error')),
        startMs INTEGER NOT NULL, endMs INTEGER NOT NULL CHECK(endMs >= startMs),
        inputTokens INTEGER CHECK(inputTokens >= 0),
        outputTokens INTEGER CHECK(outputTokens >= 0),
        payload TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS costs(
        spanId INTEGER PRIMARY KEY REFERENCES spans,
        bucket TEXT NOT NULL CHECK(bucket IN ('subscription','api_actual','estimated','local')),
        amount INTEGER CHECK(amount >= 0)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS tasks(
        messageId TEXT PRIMARY KEY REFERENCES messages, budget INTEGER NOT NULL CHECK(budget>0),
        used INTEGER NOT NULL DEFAULT 0 CHECK(used BETWEEN 0 AND budget),
        plan TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('active','budget_paused','completed'))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS grants(
        messageId TEXT NOT NULL REFERENCES tasks, budgetDelta INTEGER NOT NULL CHECK(budgetDelta>0),
        actorId TEXT NOT NULL CHECK(length(trim(actorId))>0), at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS watchers(
        messageId TEXT PRIMARY KEY REFERENCES messages, lastCheckedAt INTEGER NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('watching','woken','unknown'))
      ) STRICT;
    `)
    if (this.one('PRAGMA journal_mode').journal_mode !== 'wal') throw Error('WAL required')
  }

  one(sql, ...args) { return this.db.prepare(sql).get(...args) }
  rows(sql, ...args) { return this.db.prepare(sql).all(...args) }
  write(sql, ...args) { return this.db.prepare(sql).run(...args) }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }

  message(id) {
    this.write('INSERT INTO messages VALUES(?,?,?)', id,
      'BX-0681 写入与通知各耗时多少？', 'BX-0681@1 脱敏时间记录，只读')
  }

  record(id, { bot, title, lane = 'model', status = 'done', startMs = 0, endMs = 0,
    inputTokens = lane === 'tool' ? 0 : null, outputTokens = lane === 'tool' ? 0 : null,
    payload, bucket, amount = null }) {
    if (!this.db.isTransaction) throw Error('transaction required')
    const { lastInsertRowid } = this.write('INSERT INTO spans VALUES(NULL,?,?,?,?,?,?,?,?,?,?)',
      id, bot, title, lane, status, startMs, endMs, inputTokens, outputTokens, JSON.stringify(payload))
    this.write('INSERT INTO costs VALUES(?,?,?)', lastInsertRowid, bucket, amount)
  }

  bills(id) {
    return this.rows(`SELECT bucket, count(*) entries, count(*)-count(amount) unknownCount,
      CASE WHEN count(*)=count(amount) THEN sum(amount) ELSE 'unknown' END total
      FROM costs JOIN spans ON spans.id=spanId WHERE messageId=? GROUP BY bucket`, id)
  }

  trace(id) {
    const message = this.one('SELECT * FROM messages WHERE messageId=?', id)
    if (!message) throw Error('找不到原消息')
    return this.rows(`SELECT spans.*, bucket, coalesce(amount,'unknown') amount
      FROM spans JOIN costs ON spans.id=spanId WHERE messageId=? ORDER BY spans.id`, id)
      .map((row, index) => {
        const spanId = String(row.id)
        return { ...row, id: spanId, roundIndex: 1, stepIndex: index + 1,
          role: row.lane === 'model' ? 'assistant' : 'tool', payload: JSON.parse(row.payload),
          detail: { id: spanId, metadata: [{ label: 'Bot', value: row.bot },
            { label: '授权范围', value: message.scope }],
          tabs: [{ key: 'goal', label: '原消息', format: 'text', content: message.goal },
            { key: 'result', label: '执行记录', format: 'json', content: row.payload }] } }
      })
  }
}
