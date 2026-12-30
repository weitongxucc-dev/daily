import { randomUUID } from 'node:crypto'
import { type DB, bot, transaction } from '../db/index.ts'
import { check, HostError, required } from '../errors.ts'
import { type HarnessAdapter, ScriptedAdapter } from '../harness/index.ts'
import { resolve, type Policy } from '../settings/policy.ts'
import { runRecord } from './traces.ts'
import { claim, commitStep, guarded, renewLease, settle, type RunOptions } from './scheduler.ts'
import { recoverOnStartup } from './recovery.ts'
import { executeExternalAction, reconcileToolAttempt, toolAttempts,
  type ExternalAction, type Executor, type Reconciliation } from './reconcile.ts'

export type { RunOptions }
type RunRef = { projectId: string, itemId: string, botId: string, runId: string }
type NewRun = Extract<ReturnType<typeof claim>, { kind: 'new' }>

function tightened(previous: Policy, next: Policy) {
  if (previous.permissions.some(p => !next.permissions.includes(p))) return true
  let inherited = Infinity
  for (const scope of ['global', 'project', 'bot', 'task'] as const) {
    const old = previous.limits[scope] ?? inherited
    if ((next.limits[scope] ?? Infinity) < old) return true
    inherited = Math.min(inherited, old)
  }
  return false
}

export class Runner {
  readonly db: DB
  readonly adapter: HarnessAdapter
  private owner = randomUUID()
  private controllers = new Map<string, AbortController>()

  constructor(db: DB, adapter: HarnessAdapter = new ScriptedAdapter()) {
    this.db = db
    this.adapter = adapter
  }

  settings(target: Parameters<typeof resolve>[1]) {
    return resolve(this.db, target, this.adapter.capabilities)
  }

  // Apply the change and fence late results in one transaction. Abort only after commit.
  protected change<T>(projectId: string | undefined, write: () => T) {
    const db = this.db
    const stopped: string[] = []
    const result = transaction(db, () => {
      const projects = projectId === undefined
        ? db.prepare('SELECT projectId FROM projects').all().map(row => String(row.projectId)) : [required(projectId)]
      const running = projects.flatMap(id => db.prepare(`SELECT projectId,itemId,botId,runId FROM runs
        WHERE projectId=? AND status='running'`).all(id) as RunRef[])
      const previous = running.map(ref => this.settings({ projectId: ref.projectId, itemId: ref.itemId }))
      const value = write()
      running.forEach((ref, i) => {
        const { projectId, itemId, botId } = ref
        const active = db.prepare('SELECT active FROM project_memberships WHERE projectId=? AND botId=?')
          .get(projectId, botId)?.active
        if (!active || !bot(db, botId).active || tightened(previous[i], this.settings({ projectId, itemId }))) {
          settle(db, projectId, ref.runId, 'paused', 'settings_changed')
          stopped.push(ref.runId)
        }
      })
      return value
    })
    for (const id of stopped) this.controllers.get(id)?.abort()
    return result
  }

  recoverOnStartup(nowMs = Date.now()) {
    const { runIds, ...counts } = recoverOnStartup(this.db, nowMs)
    for (const id of runIds) this.controllers.get(id)?.abort()
    return counts
  }

  toolAttempts(projectId: string, status?: string) {
    return toolAttempts(this.db, projectId, status)
  }

  reconcileToolAttempt(projectId: string, id: string, input: Reconciliation) {
    return reconcileToolAttempt(this.db, projectId, id, input)
  }

  async executeExternalAction(action: ExternalAction, execute: Executor) {
    try {
      return await executeExternalAction(this.db, action, execute)
    } finally {
      const controller = this.controllers.get(action.runId)
      if (controller && runRecord(this.db, action.projectId, action.runId).status !== 'running') controller.abort()
    }
  }

  private stop(projectId: string, runId: string, status: 'paused' | 'cancelled') {
    const db = this.db
    transaction(db, () => {
      const run = runRecord(db, projectId, runId)
      const newer = db.prepare('SELECT 1 FROM runs WHERE projectId=? AND itemId=? AND fencing_token>?')
        .get(projectId, run.itemId, run.fencingToken)
      if (newer || (status === 'paused' && (run.status !== 'running' || Number(run.lease_expires_at) <= Date.now()))) {
        throw new HostError('STALE_LEASE', '请操作最近一次工作。', 409)
      }
      if (status === 'cancelled' && run.status === 'paused') {
        db.prepare("UPDATE runs SET status='cancelled',pause_reason=NULL WHERE runId=?").run(runId)
        db.prepare("UPDATE assignments SET status='cancelled' WHERE assignmentId=?").run(run.assignmentId)
        db.prepare("UPDATE work_items SET status='cancelled' WHERE itemId=?").run(run.itemId)
      } else {
        settle(db, projectId, runId, status, status === 'paused' ? 'manual' : undefined)
      }
    })
    this.controllers.get(runId)?.abort()
    return runRecord(db, projectId, runId)
  }

  renewLease(runId: string, fencingToken: number, ttlMs?: number) {
    return renewLease(this.db, runId, fencingToken, ttlMs)
  }

  pauseRun(projectId: string, runId: string) {
    return this.stop(projectId, runId, 'paused')
  }

  cancel(projectId: string, runId: string) {
    return this.stop(projectId, runId, 'cancelled')
  }

  private admit(projectId: string, itemId: string, options: RunOptions, resumeId?: string, asyncOnly = false) {
    return transaction(this.db, () => {
      const result = claim(this.db, this.adapter, this.owner, projectId, itemId, options, resumeId)
      if (asyncOnly) check(result.kind !== 'self', '请先为这项工作选择助手。')
      return result
    })
  }

  async run(projectId: string, itemId: string, options: RunOptions = {}) {
    const result = this.admit(projectId, itemId, options)
    if (result.kind === 'self') return result
    if (result.kind === 'prior') return runRecord(this.db, projectId, result.runId)
    return this.drive(result)
  }

  startRun(projectId: string, itemId: string, options: RunOptions = {}, resumeId?: string) {
    const result = this.admit(projectId, itemId, options, resumeId, true)
    check(result.kind !== 'self')
    if (result.kind === 'prior') return runRecord(this.db, projectId, result.runId)
    const receipt = runRecord(this.db, projectId, result.ref.runId)
    void this.drive(result).catch(error => {
      // The asynchronous caller already has a receipt. Keep provider/storage text private.
      console.error('Daily run stopped', receipt.runId, error instanceof HostError ? error.code : 'STORAGE_ERROR')
    })
    return receipt
  }

  resumeRun(projectId: string, runId: string, options: RunOptions = {}) {
    const run = runRecord(this.db, projectId, runId)
    return this.startRun(projectId, String(run.itemId), options, runId)
  }

  private async drive({ ref, title }: NewRun) {
    const db = this.db
    const { projectId, runId } = ref
    const controller = new AbortController()
    this.controllers.set(runId, controller)
    const { signal } = controller
    let writeFailure: unknown
    try {
      const output = await this.adapter.execute({ ...ref, title, signal }, step => {
        signal.throwIfAborted()
        if (writeFailure) throw writeFailure
        try {
          if (step.role === 'tool' && !this.adapter.requiredPermissions.includes('tool')) {
            throw new HostError('PERMISSION_DENIED', '这项操作尚未授权。', 403)
          }
          if (!commitStep(db, ref, step)) controller.abort()
        } catch (error) {
          if (error instanceof HostError && error.code === 'STALE_LEASE') controller.abort()
          else writeFailure = error
          throw error
        }
        signal.throwIfAborted()
      })
      if (writeFailure) throw writeFailure
      guarded(db, ref, () => settle(db, projectId, runId, 'completed', undefined, output))
    } catch (error) {
      const cancelled = signal.aborted || (error instanceof Error && error.name === 'AbortError')
      try {
        guarded(db, ref, () => settle(db, projectId, runId, cancelled ? 'cancelled' : 'failed'))
      } catch (failure) {
        if (!(failure instanceof HostError && failure.code === 'STALE_LEASE')) throw failure
      }
      if (writeFailure) throw writeFailure
      if (runRecord(db, projectId, runId).status === 'failed') {
        throw new HostError('EXECUTION_FAILED', '这次工作未能完成，请查看执行记录。', 500, { runId })
      }
    } finally {
      this.controllers.delete(runId)
    }
    return runRecord(db, projectId, runId)
  }
}
