import { createHash, randomUUID } from 'node:crypto'
import { type DB, item, project, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, publicText, required } from '../errors.ts'
import { boundRepo, writeDenied } from '../harness/worktree.ts'
import { notify } from './events.ts'

type Request = { itemId?: string, action: string, summary: string, requestId?: string, expiresAt?: number }
type Decision = { projectId: string, actor: string, decision: 'approve' | 'reject', reason?: string }

function scope(db: DB, projectId: string, input: Request) {
  const { itemId, action, summary } = input
  const row = itemId === undefined ? null : item(db, projectId, itemId)
  const repo = action === 'workspace_write' ? boundRepo(db, projectId) : undefined
  if (repo) check(row?.botId)
  const inputRevision = repo?.revision ?? '1'
  const scopeHash = createHash('sha256').update(JSON.stringify([projectId, itemId, action, summary,
    row?.botId, row?.title, repo?.bindingId, inputRevision])).digest('hex')
  return { inputRevision, scopeHash, repo }
}

export function approvals(db: DB, projectId: string) {
  return db.prepare(`SELECT a.*,w.botId,r.status AS executionStatus FROM action_approvals a
    LEFT JOIN work_items w ON w.projectId=a.projectId AND w.itemId=a.itemId
    LEFT JOIN runs r ON r.projectId=a.projectId AND r.runId=a.runId
    WHERE a.projectId=? ORDER BY a.rowid DESC`)
    .all(project(db, projectId)).map(row => row.status === 'pending' && Number(row.expiresAt) <= Date.now()
      ? { ...row, status: 'expired' } : row)
}

export function requestApproval(db: DB, projectId: string, input: Request) {
  fields(input, ['itemId','action','summary','requestId','expiresAt'])
  return transaction(db, () => {
    project(db, projectId)
    const now = Date.now(), week = 7 * 86400_000
    const { itemId, action, summary, expiresAt = now + week, requestId = randomUUID() } = input
    check(Number.isSafeInteger(expiresAt) && expiresAt > now && expiresAt <= now + week)
    publicText(action)
    publicText(summary)
    const { inputRevision, scopeHash } = scope(db, projectId, input)
    const approvalId = randomUUID()
    const result = db.prepare(`INSERT INTO action_approvals(approvalId,projectId,itemId,action,summary,
      requestId,scopeHash,inputRevision,createdAt,expiresAt) VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(projectId,requestId) DO NOTHING`)
      .run(approvalId, projectId, itemId ?? null, action, summary, publicText(requestId), scopeHash, inputRevision, now, expiresAt)
    if (!result.changes) throw new HostError('DUPLICATE_REQUEST', '这项申请已提交。', 409)
    notify(db, { type: 'home.updated', projectId })
    return { approvalId, projectId, itemId, action, summary, status: 'pending', requestId, expiresAt }
  })
}

function read(db: DB, projectId: string, approvalId: string) {
  return db.prepare('SELECT * FROM action_approvals WHERE projectId=? AND approvalId=?')
    .get(required(projectId), required(approvalId)) ?? denied()
}

function current(db: DB, row: ReturnType<typeof read>) {
  const state = scope(db, String(row.projectId), { action: String(row.action), summary: String(row.summary),
    itemId: row.itemId === null ? undefined : String(row.itemId) })
  if (state.scopeHash !== row.scopeHash || Number(row.expiresAt) <= Date.now()) {
    throw new HostError('STALE_APPROVAL', '申请已失效，请重新提交。', 409)
  }
  return state.repo
}

export function decideApproval(db: DB, approvalId: string, input: Decision) {
  fields(input, ['projectId','actor','decision','reason'])
  const { actor, projectId, decision, reason } = input
  if (actor !== 'human') denied()
  check(decision === 'approve' || decision === 'reject')
  return transaction(db, () => {
    const row = read(db, projectId, approvalId)
    if (row.status !== 'pending' || Number(row.expiresAt) <= Date.now()) {
      throw new HostError('REVIEWED', '这项申请已结束。', 409)
    }
    if (decision === 'approve') current(db, row)
    check(db.prepare('UPDATE action_approvals SET status=?,decidedAt=?,reason=? WHERE approvalId=?')
      .run(decision === 'approve' ? 'approved' : 'rejected', Date.now(),
        reason === undefined ? null : publicText(reason), approvalId).changes === 1)
    notify(db, { type: 'home.updated', projectId })
    return read(db, projectId, approvalId)
  })
}

// Called in the same transaction as the new run. A failed admission never consumes the grant.
export function claimWrite(db: DB, projectId: string, itemId: string, runId: string, approvalId?: string) {
  if (!approvalId) writeDenied()
  const row = read(db, projectId, approvalId)
  if (row.action !== 'workspace_write' || row.itemId !== itemId || row.status !== 'approved' || row.runId) writeDenied()
  const repo = current(db, row)
  if (!repo) writeDenied()
  check(db.prepare('UPDATE action_approvals SET runId=? WHERE approvalId=? AND runId IS NULL')
    .run(runId, approvalId).changes === 1)
  return repo
}
