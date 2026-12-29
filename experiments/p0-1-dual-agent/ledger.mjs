import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

export class Refusal extends Error {}
export function requireThat(ok, reason) {
  if (!ok) throw new Refusal(reason)
}

export class Ledger {
  constructor(path) {
    this.db = new DatabaseSync(path)
    this.db.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'))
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

  session(sessionId) {
    const row = this.one('SELECT * FROM sessions WHERE sessionId=?', sessionId)
    requireThat(row, 'unknown_session')
    return { ...row, capabilitySnapshot: JSON.parse(row.capabilitySnapshot) }
  }

  evidence(actor, ref) {
    requireThat(actor.capabilitySnapshot.mcpGrants.includes('daily.get_evidence'), 'access_denied')
    const row = this.one('SELECT * FROM evidence WHERE projectId=? AND ref=?', actor.projectId, ref)
    requireThat(row, 'evidence_out_of_scope')
    return { ...row, times: JSON.parse(row.times) }
  }

  trace(actor, title, detail, messageId = null, status = 'done', start = Date.now(),
        bucket = 'local', amount = null) {
    const message = messageId == null ? null : this.one(
      'SELECT origin FROM mail WHERE projectId=? AND messageId=?', actor.projectId, messageId)
    requireThat(messageId == null || message, 'message_not_found')
    const { lastInsertRowid } = this.write('INSERT INTO spans VALUES(NULL,?,?,?,?,?,?,?,?,?,?,?)',
      actor.projectId, actor.sessionId, title, messageId, status, start, Date.now(), detail,
      actor.botId, message?.origin ?? actor.origin, JSON.stringify(actor.capabilitySnapshot))
    this.write('INSERT INTO costs VALUES(?,?,?)', lastInsertRowid, bucket, amount)
  }

  history(projectId) {
    return this.rows(`SELECT s.*, 'tool' AS role, 'tool' AS lane, m.threadId,
      coalesce(m.rowid,0) AS roundIndex, row_number() OVER (PARTITION BY s.messageId ORDER BY s.id) AS stepIndex,
      bucket, coalesce(amount,'unknown') AS amount FROM spans s
      JOIN costs ON spanId=s.id LEFT JOIN mail m ON m.messageId=s.messageId
      WHERE s.projectId=? ORDER BY s.id`, projectId)
  }

  // Host-only confirmation. This experiment accepts forward-effective revisions, including late reports.
  confirm(sessionId, { rule, value, validFrom, recordedAt, evidenceRef, messageId }) {
    return this.transaction(() => {
      const actor = this.session(sessionId)
      const { projectId } = actor
      if (messageId !== undefined) {
        const note = this.one('SELECT * FROM mail WHERE projectId=? AND sender=? AND messageId=?',
          projectId, sessionId, messageId)
        requireThat(note?.evidenceGrade === 'anchored' && JSON.parse(note.evidenceRefs).includes(evidenceRef)
          && note.answer === value, 'unverified_peer_note')
      }
      this.evidence(actor, evidenceRef)
      const old = this.one('SELECT * FROM facts WHERE projectId=? AND rule=? AND validTo IS NULL',
        projectId, rule)
      requireThat(!old || (validFrom > old.validFrom && recordedAt > old.recordedAt), 'non_monotonic')
      const revision = randomUUID()
      this.write('INSERT INTO facts VALUES(?,?,?,?,?,?,NULL,NULL,?)',
        revision, projectId, rule, value, validFrom, recordedAt, evidenceRef)
      if (old) this.write('UPDATE facts SET validTo=?, supersededBy=? WHERE revision=?',
        validFrom, revision, old.revision)
      this.trace(actor, 'confirm', revision, messageId)
      return revision
    })
  }

  factAt(projectId, rule, effective, known) {
    // Hide the future closure itself as well as its contents when looking back.
    return this.one(`SELECT f.revision, f.value, f.validFrom, f.recordedAt, f.evidenceRef,
      CASE WHEN n.recordedAt<=? THEN f.validTo END AS validTo,
      CASE WHEN n.recordedAt<=? THEN f.supersededBy END AS supersededBy
      FROM facts f LEFT JOIN facts n ON n.revision=f.supersededBy
      WHERE f.projectId=? AND f.rule=? AND f.validFrom<=? AND f.recordedAt<=?
      AND (f.validTo IS NULL OR f.validTo>? OR n.recordedAt>?)`,
      known, known, projectId, rule, effective, known, effective, known)
  }

  async externalWrite(sessionId, key, send, timeoutMs = 5000) {
    requireThat(typeof key === 'string' && key.trim(), 'invalid_key')
    const actor = this.session(sessionId)
    const params = [actor.projectId, key]
    const lookup = () => this.one('SELECT * FROM tool_attempts WHERE projectId=? AND idempotencyKey=?', ...params)
    const prior = this.transaction(() => {
      const row = lookup()
      if (row) {
        requireThat(row.sessionId === sessionId, 'attempt_owner')
        this.trace(actor, 'deduplicated', key)
        return row
      }
      this.write("INSERT INTO tool_attempts VALUES(?,?,?,'sandbox','submit','pending',NULL)", ...params, sessionId)
      this.trace(actor, 'intent', key, null, 'pending')
    })
    if (prior) return prior

    let receipt = null
    let reason = 'missing_receipt'
    let timer
    try {
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new DOMException('timeout', 'TimeoutError')), timeoutMs)
      })
      const result = await Promise.race([send(key), deadline])
      if (typeof result === 'string' && result.trim()) receipt = result
    } catch (error) {
      // Transport failures leave remote outcome ambiguous. Never log provider payloads.
      reason = error?.name === 'TimeoutError' ? 'timeout' : 'transport_error'
    } finally {
      clearTimeout(timer)
    }
    return this.transaction(() => {
      this.write(`UPDATE tool_attempts SET status=?,receiptRef=?
        WHERE projectId=? AND idempotencyKey=? AND status='pending'`,
        receipt ? 'succeeded' : 'unknown', receipt, ...params)
      const row = lookup()
      this.trace(actor, row.status === 'unknown' ? 'manual_reconciliation' : 'receipt',
        row.status === 'unknown' ? JSON.stringify({ key, reason }) : key,
        null, row.status === 'unknown' ? 'error' : 'done')
      return row
    })
  }

  // Invoke only after the supervisor confirmed the previous sender is dead.
  recoverAttempts(sessionId) {
    this.transaction(() => {
      const actor = this.session(sessionId)
      for (const row of this.rows(`UPDATE tool_attempts SET status='unknown'
        WHERE projectId=? AND sessionId=? AND status='pending' RETURNING idempotencyKey`,
        actor.projectId, sessionId)) {
        this.trace(actor, 'manual_reconciliation', row.idempotencyKey, null, 'error')
      }
    })
  }
}
