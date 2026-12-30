import { notify } from './events.ts'
import { randomUUID } from 'node:crypto'
import { type DB, project, transaction } from '../db/index.ts'
import { check, denied, HostError, required } from '../errors.ts'
import { checkpoint, debit, guarded, type Lease, settle } from './scheduler.ts'
import { recordCost, type Cost } from './economics.ts'
import { appendStep } from './traces.ts'

export type ExternalAction = Lease & Cost & {
  actionKind: string, targetSystem: string, idempotencyKey: string, payloadDigest: string,
  timeoutMs?: number
}
export type Executor = (key: string, signal: AbortSignal) => Promise<string | null | undefined>
export type Reconciliation = {
  decision: 'confirmed_applied' | 'confirmed_not_applied', reconciledBy: string, note: string, receiptRef?: string
}

export function toolAttempts(db: DB, projectId: string, status = 'unknown') {
  check(['pending', 'unknown', 'failed', 'succeeded'].includes(status))
  return db.prepare('SELECT * FROM tool_attempts WHERE projectId=? AND status=?').all(project(db, projectId), status)
}

function attempt(db: DB, projectId: string, id: string) {
  return db.prepare('SELECT * FROM tool_attempts WHERE projectId=? AND attemptId=?')
    .get(required(projectId), required(id)) ?? denied()
}

function updateStep(db: DB, id: string, applied: boolean) {
  db.prepare('UPDATE work_steps SET status=? WHERE stepId=?').run(applied ? 'done' : 'error', id)
}

export function reconcileToolAttempt(db: DB, projectId: string, id: string, input: Reconciliation) {
  return transaction(db, () => {
    const row = attempt(db, projectId, id)
    if (row.status !== 'unknown') throw new HostError('ALREADY_SETTLED', '这项操作无需再核对。', 409)
    const applied = input.decision === 'confirmed_applied'
    check(applied || input.decision === 'confirmed_not_applied', '请选择操作是否已生效。')
    const actor = required(input.reconciledBy, '请填写核对人。')
    const note = required(input.note, '请填写核对说明。')
    const receipt = input.receiptRef === undefined ? null : required(input.receiptRef)
    check(applied || receipt === null)
    db.prepare(`UPDATE tool_attempts SET status=?,reconciled_by=?,reconciled_at=?,reconcile_note=?,receiptRef=?
      WHERE projectId=? AND attemptId=? AND status='unknown'`)
      .run(applied ? 'succeeded' : 'failed', actor, Date.now(), note, receipt, projectId, id)
    updateStep(db, String(row.stepId), applied)
    notify(db, { type: 'home.updated', projectId })
    // A confirmed effect consumes its step; continuation must skip it even after another restart.
    if (applied) db.prepare(`UPDATE runs SET checkpoint_step=checkpoint_step+1
      WHERE projectId=? AND runId=? AND status='paused'`).run(projectId, row.runId)
    return attempt(db, projectId, id)
  })
}

async function receive(execute: Executor, key: string, timeoutMs: number) {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>(resolve => {
    timer = setTimeout(() => { resolve(null); controller.abort() }, timeoutMs)
  })
  try {
    const receipt = await Promise.race([execute(key, controller.signal), timeout])
    return typeof receipt === 'string' && receipt.trim() ? receipt : null
  } catch {
    // The remote may already have committed. Never persist arbitrary provider errors.
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function executeExternalAction(db: DB, action: ExternalAction, execute: Executor) {
  const { projectId, runId, fencingToken, timeoutMs = 30_000, costCents } = action
  const lease = { projectId, runId, fencingToken }
  const key = required(action.idempotencyKey), digest = required(action.payloadDigest)
  const target = required(action.targetSystem), kind = required(action.actionKind)
  check(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 2_147_483_647)
  const id = randomUUID()
  const stepId = guarded(db, lease, run => {
    if (!run.settings.permissions.includes('tool')) throw new HostError('PERMISSION_DENIED', '这项操作尚未授权。', 403)
    const conflict = db.prepare(`SELECT 1 FROM tool_attempts a JOIN runs r USING(projectId,runId)
      WHERE projectId=? AND (a.idempotency_key=? OR (r.itemId=? AND
        (a.status IN ('pending','unknown') OR (a.status='succeeded' AND a.target_system=?
          AND a.action_kind=? AND a.payload_digest=?))))`).get(projectId, key, run.itemId, target, kind, digest)
    if (conflict) throw new HostError('DUPLICATE_ACTION', '已有这项操作的记录，请先核对结果。', 409)
    if (!debit(db, run, costCents ?? undefined)) return
    const { stepId } = appendStep(db, projectId, runId, 'tool', '外部操作', '已登记操作，等待核对结果。', 'pending')
    const saved = db.prepare(`INSERT INTO tool_attempts(attemptId,projectId,runId,stepId,idempotency_key,
      target_system,action_kind,payload_digest,fencing_token,status) VALUES(?,?,?,?,?,?,?,?,?,'pending')`)
      .run(id, projectId, runId, stepId, key, target, kind, digest, fencingToken)
    if (saved.changes !== 1) throw new HostError('INTENT_MISSING', '未能保存操作记录，已停止执行。', 500)
    notify(db, { type: 'run.step', projectId, runId, stepId })
    recordCost(db, projectId, runId, stepId, action)
    return stepId
  })
  if (!stepId) throw new HostError('BUDGET_EXCEEDED', '可用预算不足，工作已暂停。', 409)

  // Only the executor call is ambiguous. Persistence errors must propagate to the caller.
  const receipt = await receive(execute, key, timeoutMs)
  try {
    guarded(db, lease, () => {
      if (!receipt) {
        settle(db, projectId, runId, 'paused', 'reconciliation_required')
        return
      }
      const updated = db.prepare(`UPDATE tool_attempts SET status='succeeded',receiptRef=?
        WHERE projectId=? AND attemptId=? AND fencing_token=? AND status='pending'`)
        .run(receipt, projectId, id, fencingToken)
      check(updated.changes === 1)
      updateStep(db, stepId, true)
      checkpoint(db, projectId, runId)
    })
  } catch (error) {
    if (!(error instanceof HostError && error.code === 'STALE_LEASE')) throw error
    // A pause, expiry or manual reconciliation won. Only read back the durable outcome.
  }
  return attempt(db, projectId, id)
}
