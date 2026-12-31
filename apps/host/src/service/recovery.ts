import { type DB, transaction } from '../db/index.ts'
import { check } from '../errors.ts'
import { settle } from './scheduler.ts'

export function recoverOnStartup(db: DB, nowMs = Date.now()) {
  check(Number.isSafeInteger(nowMs) && nowMs >= 0)
  return transaction(db, () => {
    db.exec(`UPDATE utterances SET status='pending_review' WHERE status='interim'
      AND meetingId IN (SELECT meetingId FROM meetings WHERE status='recording')`)
    const meetings = Number(db.prepare("UPDATE meetings SET status='paused' WHERE status='recording'").run().changes)
    const unknown = db.prepare("UPDATE tool_attempts SET status='unknown' WHERE status='pending'").run().changes
    const rows = db.prepare(`SELECT projectId,runId,lease_expires_at FROM runs r WHERE status='running'
      AND (coalesce(lease_expires_at,0)<=? OR EXISTS (
        SELECT 1 FROM tool_attempts a WHERE a.runId=r.runId AND a.status='unknown'))`).all(nowMs)
    for (const row of rows) {
      settle(db, String(row.projectId), String(row.runId), 'paused',
        Number(row.lease_expires_at) <= nowMs ? 'lease_expired_recovered' : 'reconciliation_required')
    }
    return { paused: rows.length, unknown, ...(meetings ? { meetings } : {}), runIds: rows.map(row => String(row.runId)) }
  })
}
