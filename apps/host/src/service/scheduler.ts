import { randomUUID } from 'node:crypto'
import { type DB, bot, item, membership, transaction } from '../db/index.ts'
import { check, HostError, required } from '../errors.ts'
import type { HarnessAdapter, Step } from '../harness/index.ts'
import { preflight, resolve } from '../settings/policy.ts'
import { appendStep, runRecord } from './traces.ts'

export type RunOptions = { estimates?: number[], requestId?: string }
export type Lease = { projectId: string, runId: string, fencingToken: number }
type Result = 'completed' | 'failed' | 'cancelled' | 'paused'
const ttl = 60_000

// Caller holds BEGIN IMMEDIATE throughout admission, including budget reservations.
export function claim(db: DB, adapter: HarnessAdapter, owner: string, projectId: string, itemId: string,
  options: RunOptions, resumeId?: string) {
  const row = item(db, projectId, itemId)
  if (row.executorMode === 'self') {
    db.prepare("UPDATE work_items SET status='in_progress' WHERE projectId=? AND itemId=?").run(projectId, itemId)
    return { kind: 'self' as const, itemId, status: 'in_progress' }
  }
  const requestId = options.requestId === undefined ? randomUUID() : required(options.requestId)
  const prior = db.prepare(`SELECT r.runId,r.itemId,r.resumed_from_run_id FROM assignments a JOIN runs r USING(projectId,assignmentId)
    WHERE a.projectId=? AND a.requestId=?`).get(projectId, requestId)
  if (prior) {
    check(prior.itemId === itemId && prior.resumed_from_run_id === (resumeId ?? null))
    return { kind: 'prior' as const, runId: String(prior.runId) }
  }
  const last = db.prepare(`SELECT * FROM runs WHERE projectId=? AND itemId=? ORDER BY fencing_token DESC LIMIT 1`)
    .get(projectId, itemId)
  if (last?.status === 'running') throw new HostError('BUSY', '这项工作正在进行中。', 409)
  if (resumeId ? last?.runId !== resumeId || last.status !== 'paused' || last.adapter !== adapter.id
    : last?.status === 'paused') {
    throw new HostError('INVALID_RESUME', '请从最近一次暂停的工作继续。', 409)
  }
  if (db.prepare(`SELECT 1 FROM tool_attempts JOIN runs USING(projectId,runId)
    WHERE projectId=? AND itemId=? AND tool_attempts.status IN ('pending','unknown')`).get(projectId, itemId)) {
    throw new HostError('RECONCILE_REQUIRED', '请先核对之前的操作结果。', 409)
  }
  const botId = String(row.botId)
  const member = bot(db, botId)
  if (!member.active) throw new HostError('DISABLED', '这位助手已停用，请重新选择。', 409)
  membership(db, projectId, botId)
  const policy = resolve(db, { projectId, itemId }, adapter.capabilities)
  const checkpointStep = resumeId ? Number(last!.checkpoint_step) : 0
  const spent = resumeId ? Number(last!.spent_cents) : 0
  const minimum = resumeId ? Math.max(spent, Number(last!.required_cents)) : 0
  const reserved = preflight(db, { projectId, itemId, botId }, policy,
    options.estimates === undefined ? [0] : options.estimates, [...adapter.requiredPermissions], undefined, minimum)
  const assignmentId = randomUUID(), runId = randomUUID(), now = Date.now()
  const fencingToken = Number(last?.fencing_token ?? 0) + 1
  db.prepare("INSERT INTO assignments VALUES(?,?,?,?,?,?,'running')")
    .run(assignmentId, requestId, projectId, itemId, botId, now)
  db.prepare(`INSERT INTO runs(runId,projectId,assignmentId,itemId,botId,status,startMs,adapter,settings,
    reservedCents,fencing_token,lease_owner,lease_expires_at,checkpoint_step,spent_cents,resumed_from_run_id)
    VALUES(?,?,?,?,?,'running',?,?,?,?,?,?,?,?,?,?)`)
    .run(runId, projectId, assignmentId, itemId, botId, now, adapter.id,
      JSON.stringify({ ...policy, roleRev: member.roleRev }), reserved, fencingToken, owner, now + ttl,
      checkpointStep, spent, resumeId ?? null)
  db.prepare("UPDATE work_items SET status='running' WHERE projectId=? AND itemId=?").run(projectId, itemId)
  const title = String(row.title)
  appendStep(db, projectId, runId, 'user', '工作要求', title)
  return { kind: 'new' as const, ref: { projectId, itemId, botId, runId, fencingToken, checkpointStep }, title }
}

function artifact(db: DB, projectId: string, runId: string, stepId: string, output?: string) {
  db.prepare('INSERT INTO artifacts(artifactId,projectId,runId,stepId,version,content) VALUES(?,?,?,?,1,?)')
    .run(randomUUID(), projectId, runId, stepId, required(output))
}

// Called only within a writer transaction. Administrative stops revoke any in-flight intent too.
export function settle(db: DB, projectId: string, runId: string, status: Result, reason?: string, output?: string) {
  const run = runRecord(db, projectId, runId)
  if (run.status !== 'running') return
  const pending = db.prepare(`UPDATE tool_attempts SET status='unknown'
    WHERE projectId=? AND runId=? AND status='pending'`).run(projectId, runId)
  if (pending.changes && status !== 'cancelled') {
    status = 'paused'
    reason ??= 'reconciliation_required'
  }
  const title = { completed: '已交出成果', failed: '执行失败', paused: '已暂停', cancelled: '已取消' }[status]
  const { stepId, endMs } = appendStep(db, projectId, runId, 'assistant', title, output ?? title,
    status === 'failed' ? 'error' : 'done')
  db.prepare(`UPDATE runs SET status=?,endMs=?,pause_reason=?,lease_owner=NULL,lease_expires_at=NULL
    WHERE projectId=? AND runId=?`).run(status, endMs, reason ?? null, projectId, runId)
  if (status === 'completed') artifact(db, projectId, runId, stepId, output)
  db.prepare('UPDATE assignments SET status=? WHERE projectId=? AND assignmentId=?')
    .run(status, projectId, run.assignmentId)
  db.prepare('UPDATE work_items SET status=? WHERE projectId=? AND itemId=?')
    .run(status === 'completed' ? 'review' : status, projectId, run.itemId)
}

type Run = ReturnType<typeof runRecord>
export function guarded<T>(db: DB, lease: Lease, write: (run: Run) => T) {
  const { projectId, runId, fencingToken } = lease
  const result = transaction(db, () => {
    const run = runRecord(db, projectId, runId)
    if (run.status !== 'running' || run.fencingToken !== fencingToken) return
    if (Number(run.lease_expires_at) <= Date.now()) {
      settle(db, projectId, runId, 'paused', 'lease_expired_recovered')
      return
    }
    return { value: write(run) }
  })
  // Commit expiry before rejecting the late writer.
  if (!result) throw new HostError('STALE_LEASE', '这次工作已停止，请查看最新进度。', 409)
  return result.value
}

export function debit(db: DB, run: Run, costCents = 0) {
  check(Number.isSafeInteger(costCents) && costCents >= 0)
  const { projectId, runId } = run
  const spent = Number(run.spent_cents) + costCents
  const target = { projectId, botId: String(run.botId), itemId: String(run.itemId) }
  try {
    // Exclude our own reservation, then replace it with the higher of estimate and actual usage.
    preflight(db, target, run.settings, [0], [], runId, Math.max(Number(run.reservedCents), spent))
  } catch (error) {
    if (!(error instanceof HostError && error.code === 'BUDGET_EXCEEDED')) throw error
    db.prepare('UPDATE runs SET required_cents=? WHERE runId=?').run(spent, runId)
    settle(db, projectId, runId, 'paused', 'budget_exhausted')
    return false
  }
  db.prepare('UPDATE runs SET spent_cents=?,reservedCents=max(reservedCents,?) WHERE projectId=? AND runId=?')
    .run(spent, spent, projectId, runId)
  return true
}

export function checkpoint(db: DB, projectId: string, runId: string) {
  db.prepare(`UPDATE runs SET checkpoint_step=checkpoint_step+1,lease_expires_at=?
    WHERE projectId=? AND runId=? AND status='running'`).run(Date.now() + ttl, projectId, runId)
}

export function commitStep(db: DB, lease: Lease, step: Step) {
  return guarded(db, lease, run => {
    const { projectId, runId } = run
    if (db.prepare("SELECT 1 FROM tool_attempts WHERE runId=? AND status='pending'").get(runId)) {
      throw new HostError('BUSY', '请等待当前操作结束。', 409)
    }
    if (!debit(db, run, step.costCents)) return false
    const { stepId } = appendStep(db, projectId, runId, step.role, step.title, step.content)
    if (step.artifact !== undefined) artifact(db, projectId, runId, stepId, step.artifact)
    checkpoint(db, projectId, runId)
    return true
  })
}
