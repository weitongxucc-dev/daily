import { randomUUID } from 'node:crypto'
import { type DB, bot, transaction } from '../db/index.ts'
import { check, HostError, required } from '../errors.ts'
import { assembleContext } from './context.ts'
import type { MemoryAdapter } from './memory.ts'
import { withWorktree } from '../harness/worktree.ts'
import type { HarnessAdapter, Step } from '../harness/index.ts'
import { EngineRegistry } from '../harness/registry.ts'
import { eventsFor, notify, type EventBus } from './events.ts'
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
  readonly events: EventBus
  private adapters: HarnessAdapter | EngineRegistry
  memory?: MemoryAdapter
  private closing = false
  private active = new Set<Promise<void>>()
  private owner = randomUUID()
  private controllers = new Map<string, AbortController>()

  constructor(db: DB, adapters: HarnessAdapter | EngineRegistry = new EngineRegistry()) {
    this.db = db
    this.events = eventsFor(db)
    this.adapters = adapters
  }

  settings(target: Parameters<typeof resolve>[1]) {
    if (!(this.adapters instanceof EngineRegistry)) return resolve(this.db, target, this.adapters.capabilities)
    const defaults = this.adapters.resolve().capabilities
    const policy = resolve(this.db, target, defaults)
    const { capabilities } = this.adapters.resolve(policy.engine)
    return defaults.length === capabilities.length && defaults.every(p => capabilities.includes(p))
      ? policy : resolve(this.db, target, capabilities)
  }

  modelAdapter(target: Parameters<typeof resolve>[1]) {
    const policy = this.settings(target)
    if (policy.engine === 'scripted') return
    if (!policy.permissions.includes('execute') || !policy.budget) {
      throw new HostError('PERMISSION_DENIED', '请先核对助手的执行权限和预算。', 403)
    }
    const adapter = this.adapters instanceof EngineRegistry ? this.adapters.resolve(policy.engine) : this.adapters
    if (adapter.id === policy.engine) return adapter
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
        notify(db, { type: 'run.cancelled', projectId, runId })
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
    check(!this.closing, '工作台正在关闭。')
    return transaction(this.db, () => {
      const adapter = this.adapters instanceof EngineRegistry
        ? this.adapters.resolve(resumeId ? runRecord(this.db, projectId, resumeId).adapter
          : this.settings({ projectId, itemId }).engine)
        : this.adapters
      const result = claim(this.db, adapter, this.owner, projectId, itemId, options, resumeId)
      if (asyncOnly) check(result.kind !== 'self', '请先为这项工作选择助手。')
      return result.kind === 'new' ? { ...result, adapter } : result
    })
  }

  async shutdown() {
    this.closing = true
    for (const controller of this.controllers.values()) controller.abort()
    await Promise.all(this.active)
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

  private async drive({ ref, title, adapter, workMode, repo }: NewRun & { adapter: HarnessAdapter }) {
    const db = this.db
    const { projectId, runId } = ref
    const controller = new AbortController()
    const done = Promise.withResolvers<void>()
    this.active.add(done.promise)
    this.controllers.set(runId, controller)
    const unsubscribe = this.events.subscribe(event => {
      if ((event.type === 'run.paused' || event.type === 'run.cancelled') && event.runId === runId) controller.abort()
    }, projectId)
    const { signal } = controller
    let writeFailure: unknown
    try {
      const dbPath = String(db.prepare('PRAGMA database_list').get()!.file)
      const leaseTtlMs = runRecord(db, projectId, runId).leaseTtlMs
      const brief = assembleContext(db, projectId, ref.botId, ref.itemId, this.memory)
      const prompt = typeof brief === 'string' ? brief : await brief
      signal.throwIfAborted()
      const emit = (step: Step) => {
        signal.throwIfAborted()
        if (writeFailure) throw writeFailure
        try {
          if (step.role === 'tool' && !adapter.requiredPermissions.includes('tool')) {
            throw new HostError('PERMISSION_DENIED', '这项操作尚未授权。', 403)
          }
          if (!commitStep(db, ref, step)) controller.abort()
        } catch (error) {
          if (error instanceof HostError && error.code === 'STALE_LEASE') controller.abort()
          else writeFailure = error
          throw error
        }
        signal.throwIfAborted()
      }
      const execute = (workspaceDir?: string) => adapter.execute({
        ...ref, title, prompt, signal, dbPath, leaseTtlMs, workMode, workspaceDir, protectedRepo: repo?.root,
        renewLease: (id, token) => this.renewLease(id, token)
      }, emit)
      let output: string
      if (repo) {
        const result = await withWorktree(repo, execute)
        emit({ role: 'tool', title: '文件变更统计', content: result.summary, artifact: result.summary,
          costBucket: 'local', costCents: 0 })
        output = result.output
      } else output = await execute()
      if (writeFailure) throw writeFailure
      signal.throwIfAborted()
      guarded(db, ref, () => settle(db, projectId, runId, 'completed', undefined, output))
    } catch (error) {
      const cancelled = signal.aborted || (error instanceof Error && error.name === 'AbortError')
      try {
        guarded(db, ref, () => this.closing
          ? settle(db, projectId, runId, 'paused', 'host_shutdown')
          : settle(db, projectId, runId, cancelled ? 'cancelled' : 'failed'))
      } catch (failure) {
        if (!(failure instanceof HostError && failure.code === 'STALE_LEASE')) throw failure
      }
      if (writeFailure) throw writeFailure
      if (runRecord(db, projectId, runId).status === 'failed') {
        throw new HostError('EXECUTION_FAILED', '这次工作未能完成，请查看执行记录。', 500, { runId })
      }
    } finally {
      unsubscribe()
      this.controllers.delete(runId)
      this.active.delete(done.promise)
      done.resolve()
    }
    return runRecord(db, projectId, runId)
  }
}
