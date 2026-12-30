import { type DB, project, transaction } from '../db/index.ts'
import { check, HostError } from '../errors.ts'

const buckets = ['subscription', 'api_actual', 'estimated', 'local'] as const
export type Cost = { costBucket?: typeof buckets[number], costCents?: number | null }

// Called in the same transaction as the step and its budget debit. Reservations
// and inherited spent_cents are never bills.
export function recordCost(db: DB, projectId: string, runId: string, stepId: string, usage: Cost) {
  const { costBucket = 'estimated', costCents = null } = usage
  check(db.isTransaction && buckets.includes(costBucket))
  check(costCents === null || (Number.isSafeInteger(costCents) && costCents >= 0))
  const result = db.prepare(`INSERT INTO cost_ledger(projectId,runId,stepId,bucket,cost_cents,recorded_at)
    VALUES(?,?,?,?,?,?)`).run(projectId, runId, stepId, costBucket, costCents, Date.now())
  if (result.changes !== 1) throw new HostError('COST_MISSING', '费用未能保存，工作已停止。', 500)
}

export function summarizeEconomics(db: DB, projectId: string) {
  return transaction(db, () => {
    project(db, projectId)
    const query = db.prepare(`SELECT count(*) entries, count(*)-count(cost_cents) unknownCount,
      CASE WHEN count(*)=count(cost_cents) THEN sum(cost_cents) END totalCents
      FROM cost_ledger WHERE projectId=? AND bucket=?`)
    const byBucket = Object.fromEntries(buckets.map(bucket => [bucket, query.get(projectId, bucket)!]))
    // A legacy or interrupted run without a bill must not silently become free.
    const unmeteredRuns = Number(db.prepare(`SELECT count(*) n FROM runs r WHERE projectId=?
      AND NOT EXISTS(SELECT 1 FROM cost_ledger c WHERE c.runId=r.runId AND c.projectId=r.projectId)`)
      .get(projectId)!.n)
    // Count the latest acceptance per output version, never a peer review or a completed run.
    const acceptedResults = Number(db.prepare(`SELECT count(*) n FROM (
      SELECT decision,row_number() OVER (PARTITION BY artifactId,version ORDER BY decidedAt DESC,rowid DESC) latest
      FROM acceptances WHERE projectId=?) WHERE latest=1 AND decision='accepted'`).get(projectId)!.n)
    const rows = Object.values(byBucket)
    const totalCents = unmeteredRuns || rows.some(row => row.unknownCount) || !rows.some(row => row.entries)
      ? null : rows.reduce((sum, row) => sum + Number(row.totalCents), 0)
    check(totalCents === null || Number.isSafeInteger(totalCents))
    return { byBucket, unmeteredRuns, acceptedResults, totalCents,
      costPerAcceptedResult: acceptedResults && totalCents !== null ? totalCents / acceptedResults : null }
  }, 'read')
}
