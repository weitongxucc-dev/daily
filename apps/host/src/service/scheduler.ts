import { randomUUID } from 'node:crypto'
import { type DB, bot, item, membership, transaction } from '../db/index.ts'
import { notify } from './events.ts'
import { recordCost } from './economics.ts'
import { verifyDependencies } from './dependencies.ts'
import { check, denied, HostError, required } from '../errors.ts'
import type { HarnessAdapter, Step, WorkMode } from '../harness/index.ts'
import { claimWrite } from './approvals.ts'
import { preflight, requireWrite, resolve } from '../settings/policy.ts'
import { appendStep, runRecord } from './traces.ts'

export type RunOptions = { workMode?: WorkMode, approvalId?: string, estimates?: number[], requestId?: string, leaseTtlMs?: number }
export type Lease = { projectId: string, runId: string, fencingToken: number }
type Result = 'completed' | 'failed' | 'cancelled' | 'paused'

function expiry(now: number, ttlMs: number) {
  check(Number.isSafeInteger(ttlMs) && ttlMs > 0 && Number.isSafeInteger(now + ttlMs))
  return now + ttlMs
}

export function renewLease(db: DB, runId: string, fencingToken: number, ttlMs?: number, scope?: string) {
  const row = db.prepare('SELECT projectId FROM runs WHERE runId=?').get(required(runId)) ?? denied()
  const projectId = String(row.projectId)
  if (scope !== undefined && projectId !== scope) denied()
  check(Number.isSafeInteger(fencingToken) && fencingToken > 0)
  return guarded(db, { projectId, runId, fencingToken }, run => {
    const expiresAt = Math.max(Number(run.lease_expires_at), expiry(Date.now(), ttlMs === undefined ? run.leaseTtlMs : ttlMs))
    const updated = db.prepare('UPDATE runs SET lease_expires_at=? WHERE projectId=? AND runId=?')
      .run(expiresAt, projectId, runId)
    check(updated.changes === 1)
    notify(db, { type: 'run.heartbeat', projectId, runId, leaseExpiresAt: expiresAt })
    return { runId, fencingToken, leaseExpiresAt: expiresAt }
  })
}

// Caller holds BEGIN IMMEDIATE throughout admission, including budget reservations.
export function claim(db: DB, adapter: HarnessAdapter, owner: string, projectId: string, itemId: string,
  options: RunOptions, resumeId?: string) {
  const row = item(db, projectId, itemId)
  const { workMode = 'read_only', approvalId } = options
  check(workMode === 'read_only' || workMode === 'workspace_write')
  if (workMode === 'workspace_write') requireWrite(resolve(db, { projectId, itemId }, adapter.capabilities))
  else check(approvalId === undefined)
  check(!row.delivery_review, '请从交付清单逐项复验。')
  function admitWork() {
    if (row.decision_reason || row.status === 'done') {
      throw new HostError('DECISION_REQUIRED', '请先确认如何重新安排这项工作。', 409)
    }
    verifyDependencies(db, projectId, itemId)
  }
  if (row.executorMode === 'self') {
    check(workMode === 'read_only')
    admitWork()
    check(row.status === 'todo' || row.status === 'in_progress')
    db.prepare("UPDATE work_items SET status='in_progress' WHERE projectId=? AND itemId=?").run(projectId, itemId)
    notify(db, { type: 'home.updated', projectId })
    return { kind: 'self' as const, itemId, status: 'in_progress' }
  }
  const requestId = options.requestId === undefined ? randomUUID() : required(options.requestId)
  const prior = db.prepare(`SELECT r.runId,r.itemId,r.settings,r.resumed_from_run_id FROM assignments a JOIN runs r USING(projectId,assignmentId)
    WHERE a.projectId=? AND a.requestId=?`).get(projectId, requestId)
  if (prior) {
    check(prior.itemId === itemId && prior.resumed_from_run_id === (resumeId ?? null))
    const priorSettings = JSON.parse(String(prior.settings))
    check((priorSettings.workMode ?? 'read_only') === workMode && priorSettings.approvalId === approvalId)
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
  admitWork()
  const botId = String(row.botId)
  const member = bot(db, botId)
  if (!member.active) throw new HostError('DISABLED', '这位助手已停用，请重新选择。', 409)
  membership(db, projectId, botId)
  const policy = resolve(db, { projectId, itemId }, adapter.capabilities)
  if (resumeId) {
    const previous = runRecord(db, projectId, resumeId).settings
    check((previous.workMode ?? 'read_only') === workMode)
    policy.engine = previous.engine
  }
  const checkpointStep = resumeId ? Number(last!.checkpoint_step) : 0
  const spent = resumeId ? Number(last!.spent_cents) : 0
  const minimum = resumeId ? Math.max(spent, Number(last!.required_cents)) : 0
  const reserved = preflight(db, { projectId, itemId, botId }, policy,
    options.estimates === undefined ? [0] : options.estimates, [...adapter.requiredPermissions], undefined, minimum)
  const assignmentId = randomUUID(), runId = randomUUID(), now = Date.now()
  const ttl = options.leaseTtlMs === undefined ? (resumeId ? Number(last!.lease_ttl_ms) : 60_000) : options.leaseTtlMs
  const fencingToken = Number(last?.fencing_token ?? 0) + 1
  db.prepare("INSERT INTO assignments VALUES(?,?,?,?,?,?,'running')")
    .run(assignmentId, requestId, projectId, itemId, botId, now)
  db.prepare(`INSERT INTO runs(runId,projectId,assignmentId,itemId,botId,status,startMs,adapter,settings,
    reservedCents,fencing_token,lease_owner,lease_expires_at,checkpoint_step,spent_cents,resumed_from_run_id,lease_ttl_ms)
    VALUES(?,?,?,?,?,'running',?,?,?,?,?,?,?,?,?,?,?)`)
    .run(runId, projectId, assignmentId, itemId, botId, now, adapter.id,
      JSON.stringify({ ...policy, workMode, approvalId, roleRev: member.roleRev }), reserved, fencingToken, owner, expiry(now, ttl),
      checkpointStep, spent, resumeId ?? null, ttl)
  db.prepare("UPDATE work_items SET status='running',needs_independent_review=0 WHERE projectId=? AND itemId=?")
    .run(projectId, itemId)
  const repo = workMode === 'workspace_write' ? claimWrite(db, projectId, itemId, runId, approvalId) : undefined
  const title = String(row.title)
  notify(db, { type: 'run.started', projectId, runId })
  appendStep(db, projectId, runId, 'user', '工作要求', title)
  return { kind: 'new' as const, ref: { projectId, itemId, botId, runId, fencingToken, checkpointStep }, title, workMode, repo }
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
  const waits = db.prepare(`UPDATE agent_messages SET status='expired'
    WHERE projectId=? AND runId=? AND status='sent'`).run(projectId, runId)
  if (status === 'completed' && (waits.changes || db.prepare(`SELECT 1 FROM agent_messages
    WHERE projectId=? AND runId=? AND status='escalated'`).get(projectId, runId))) {
    status = 'paused'
    reason = waits.changes ? 'peer_unanswered' : 'peer_escalated'
    output = undefined
  }
  const title = { completed: '已交出成果', failed: '执行失败', paused: '已暂停', cancelled: '已取消' }[status]
  const { stepId, endMs } = appendStep(db, projectId, runId, 'assistant', title, output ?? title,
    status === 'failed' ? 'error' : 'done')
  db.prepare(`UPDATE runs SET status=?,endMs=?,pause_reason=?,lease_owner=NULL,lease_expires_at=NULL
    WHERE projectId=? AND runId=?`).run(status, endMs, reason ?? null, projectId, runId)
  notify(db, { type: `run.${status}`, projectId, runId })
  if (status === 'completed') {
    artifact(db, projectId, runId, stepId, output)
    if (!db.prepare('SELECT 1 FROM cost_ledger WHERE projectId=? AND runId=?').get(projectId, runId)) {
      recordCost(db, projectId, runId, stepId, { costBucket: run.adapter === 'scripted' ? 'local' : 'estimated' })
    }
  }
  db.prepare('UPDATE assignments SET status=? WHERE projectId=? AND assignmentId=?')
    .run(status, projectId, run.assignmentId)
  db.prepare('UPDATE work_items SET status=?,needs_independent_review=? WHERE projectId=? AND itemId=?')
    .run(status === 'completed' ? 'review' : status, Number(status === 'completed'), projectId, run.itemId)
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
  db.prepare(`UPDATE runs SET checkpoint_step=checkpoint_step+1,lease_expires_at=max(lease_expires_at,?+lease_ttl_ms)
    WHERE projectId=? AND runId=? AND status='running'`).run(Date.now(), projectId, runId)
}

export function commitStep(db: DB, lease: Lease, step: Step) {
  return guarded(db, lease, run => {
    const { projectId, runId } = run
    if (db.prepare("SELECT 1 FROM tool_attempts WHERE runId=? AND status='pending'").get(runId)) {
      throw new HostError('BUSY', '请等待当前操作结束。', 409)
    }
    if (!debit(db, run, step.costCents ?? undefined)) return false
    const { stepId } = appendStep(db, projectId, runId, step.role, step.title, step.content)
    notify(db, { type: 'run.step', projectId, runId, stepId })
    if (step.artifact !== undefined) artifact(db, projectId, runId, stepId, step.artifact)
    recordCost(db, projectId, runId, stepId, step)
    checkpoint(db, projectId, runId)
    return true
  })
}
