import { randomUUID } from 'node:crypto'
import { type DB, bot, item, membership, transaction } from '../db/index.ts'
import { check, denied, HostError, required } from '../errors.ts'
import { type HarnessAdapter, ScriptedAdapter } from '../harness/index.ts'
import { preflight, resolve, type Policy } from '../settings/policy.ts'
import { appendStep, runRecord } from './traces.ts'

type RunRef = { projectId: string, itemId: string, botId: string, runId: string }
type Result = 'completed' | 'failed' | 'cancelled' | 'paused'
export type RunOptions = { estimates?: number[], requestId?: string }

function settle(db: DB, ref: RunRef, status: Result, output?: string) {
  const { projectId, runId, itemId } = ref
  const run = db.prepare("SELECT assignmentId FROM runs WHERE projectId=? AND runId=? AND status='running'")
    .get(projectId, runId)
  if (!run) return
  const title = { completed: '已交出成果', failed: '执行失败', paused: '已暂停', cancelled: '已取消' }[status]
  const { stepId, endMs } = appendStep(db, projectId, runId, 'assistant', title, output ?? title,
    status === 'failed' ? 'error' : 'done')
  db.prepare('UPDATE runs SET status=?,endMs=? WHERE projectId=? AND runId=?')
    .run(status, endMs, projectId, runId)
  if (status === 'completed') {
    db.prepare('INSERT INTO artifacts(artifactId,projectId,runId,stepId,version,content) VALUES(?,?,?,?,1,?)')
      .run(randomUUID(), projectId, runId, stepId, required(output))
  }
  db.prepare('UPDATE assignments SET status=? WHERE projectId=? AND assignmentId=?')
    .run(status, projectId, run.assignmentId)
  db.prepare('UPDATE work_items SET status=? WHERE projectId=? AND itemId=?')
    .run(status === 'completed' ? 'review' : status, projectId, itemId)
}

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
          settle(db, ref, 'paused')
          stopped.push(ref.runId)
        }
      })
      return value
    })
    for (const id of stopped) this.controllers.get(id)?.abort()
    return result
  }

  cancel(projectId: string, runId: string) {
    const db = this.db
    transaction(db, () => {
      const ref = db.prepare('SELECT * FROM runs WHERE projectId=? AND runId=?')
        .get(required(projectId), required(runId)) as RunRef | undefined
      if (!ref) denied()
      settle(db, ref, 'cancelled')
    })
    this.controllers.get(runId)?.abort()
    return runRecord(db, projectId, runId)
  }

  private claim(projectId: string, itemId: string, options: RunOptions) {
    const db = this.db
    const row = item(db, projectId, itemId)
    if (row.executorMode === 'self') {
      db.prepare("UPDATE work_items SET status='in_progress' WHERE projectId=? AND itemId=?").run(projectId, itemId)
      return { kind: 'self' as const, itemId, status: 'in_progress' }
    }
    const requestId = options.requestId === undefined ? randomUUID() : required(options.requestId)
    const prior = db.prepare(`SELECT r.runId,r.itemId FROM assignments a JOIN runs r USING(projectId,assignmentId)
      WHERE a.projectId=? AND a.requestId=?`).get(projectId, requestId)
    if (prior) {
      check(prior.itemId === itemId)
      return { kind: 'prior' as const, runId: String(prior.runId) }
    }
    if (row.status === 'running') throw new HostError('BUSY', '这项工作正在进行中。', 409)
    const botId = String(row.botId)
    const member = bot(db, botId)
    if (!member.active) throw new HostError('DISABLED', '这位助手已停用，请重新选择。', 409)
    membership(db, projectId, botId)
    const policy = this.settings({ projectId, itemId })
    const reserved = preflight(db, { projectId, itemId, botId }, policy,
      options.estimates === undefined ? [0] : options.estimates, [...this.adapter.requiredPermissions])
    const assignmentId = randomUUID(), runId = randomUUID(), now = Date.now()
    db.prepare("INSERT INTO assignments VALUES(?,?,?,?,?,?,'running')")
      .run(assignmentId, requestId, projectId, itemId, botId, now)
    db.prepare("INSERT INTO runs VALUES(?,?,?,?,?,'running',?,NULL,?,?,?)")
      .run(runId, projectId, assignmentId, itemId, botId, now, this.adapter.id,
        JSON.stringify({ ...policy, roleRev: member.roleRev }), reserved)
    db.prepare("UPDATE work_items SET status='running' WHERE projectId=? AND itemId=?").run(projectId, itemId)
    const title = String(row.title)
    appendStep(db, projectId, runId, 'user', '工作要求', title)
    return { kind: 'new' as const, ref: { projectId, itemId, botId, runId }, title }
  }

  async run(projectId: string, itemId: string, options: RunOptions = {}) {
    const db = this.db
    const claim = transaction(db, () => this.claim(projectId, itemId, options))
    if (claim.kind === 'self') return claim
    if (claim.kind === 'prior') return runRecord(db, projectId, claim.runId)
    const { ref, title } = claim
    const { runId } = ref
    const controller = new AbortController()
    this.controllers.set(runId, controller)
    const { signal } = controller
    let writeFailure: unknown
    try {
      const output = await this.adapter.execute({ ...ref, title, signal }, step => {
        signal.throwIfAborted()
        if (step.role === 'tool' && !this.adapter.requiredPermissions.includes('tool')) {
          throw new HostError('PERMISSION_DENIED', '这项操作尚未授权。', 403)
        }
        try {
          transaction(db, () => {
            if (runRecord(db, projectId, runId).status !== 'running') throw new DOMException('Stopped', 'AbortError')
            appendStep(db, projectId, runId, step.role, step.title, step.content)
          })
        } catch (error) {
          writeFailure = error
          throw error
        }
      })
      if (writeFailure) throw writeFailure
      transaction(db, () => settle(db, ref, 'completed', output))
    } catch (error) {
      const cancelled = signal.aborted || (error instanceof Error && error.name === 'AbortError')
      transaction(db, () => settle(db, ref, cancelled ? 'cancelled' : 'failed'))
      if (writeFailure) throw writeFailure
      if (!cancelled) throw new HostError('EXECUTION_FAILED', '这次工作未能完成，请查看执行记录。', 500, { runId })
    } finally {
      this.controllers.delete(runId)
    }
    return runRecord(db, projectId, runId)
  }
}
