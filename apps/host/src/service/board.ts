import { notify } from './events.ts'
import { type DB, item, project, transaction } from '../db/index.ts'
import { check, fields, HostError, required } from '../errors.ts'
import { verifyDependencies } from './dependencies.ts'
import { settle } from './scheduler.ts'

const blockers = ['changed','failed','rejected','disputed','permission','approval','budget','escalated','conflict']
type Decision = { projectId: string, actor: 'human', decision: string, detail: string }

// Home deliberately omits titles, content and drafts. Every projection uses the same current run.
type Projection = { now?: number, home?: boolean, botId?: string, itemId?: string }
export function projectWork(db: DB, projectId?: string, options: Projection = {}) {
  const { now = Date.now(), home, botId, itemId } = options
  if (projectId !== undefined) project(db, projectId)
  const sources = !home && !botId
  const rows = db.prepare(`SELECT ${home ? 'w.projectId,w.itemId,w.status,w.needs_independent_review' : 'w.*'},
    ${sources ? `l.meetingId,l.utteranceId,l.actionIndex,l.confirmed_snapshot confirmedSnapshot,
      l.snapshot_owner_id snapshotOwnerId,l.snapshot_due_at snapshotDueAt,l.snapshot_feedback_at snapshotFeedbackAt,
      l.source_removed sourceRemoved,m.title meetingTitle,
      coalesce(l.confirmed_snapshot<>u.text,0) unsynced,` : ''}
    r.runId,r.status runStatus,r.fencing_token,
    CASE
      WHEN w.decision_reason IS NOT NULL THEN w.decision_reason
      WHEN w.status='failed' THEN 'failed'
      WHEN w.status='paused' AND r.pause_reason='budget_exhausted' THEN 'budget'
      WHEN w.status='paused' AND r.pause_reason IN ('peer_escalated','peer_unanswered') THEN 'escalated'
      WHEN w.status='running' AND EXISTS(SELECT 1 FROM agent_messages m WHERE m.projectId=w.projectId
        AND m.runId=r.runId AND m.status='escalated') THEN 'escalated'
      WHEN w.status IN ('todo','paused','running') AND w.botId IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM project_memberships m JOIN bots b USING(botId)
        WHERE m.projectId=w.projectId AND m.botId=w.botId AND m.active=1 AND b.active=1) THEN 'permission'
      WHEN w.status='review' AND w.needs_independent_review=1 AND NOT EXISTS(
        SELECT 1 FROM project_memberships m JOIN bots b USING(botId)
        WHERE m.projectId=w.projectId AND m.botId IS NOT w.botId AND m.active=1 AND b.active=1) THEN 'independent'
      WHEN w.status='review' AND w.needs_independent_review=0 THEN 'confirmation'
      WHEN w.status NOT IN ('done','cancelled') AND (w.due_at<=? OR w.feedback_at<=?) THEN 'due'
    END AS reason,
    coalesce((SELECT t.attemptId FROM tool_attempts t JOIN runs x USING(projectId,runId)
      WHERE x.projectId=w.projectId AND x.itemId=w.itemId AND t.status='unknown' ORDER BY t.rowid LIMIT 1),
      (SELECT g.attemptId FROM delivery_git_attempts g JOIN delivery_packages p USING(projectId,deliveryId)
        WHERE p.projectId=w.projectId AND p.upstreamId=w.itemId AND g.status='unknown' LIMIT 1)) attemptId
    FROM work_items w LEFT JOIN runs r ON r.projectId=w.projectId AND r.itemId=w.itemId
      AND r.fencing_token=(SELECT max(fencing_token) FROM runs WHERE projectId=w.projectId AND itemId=w.itemId)
    ${sources ? `LEFT JOIN meeting_task_links l ON l.projectId=w.projectId AND l.itemId=w.itemId
      LEFT JOIN meetings m ON m.meetingId=l.meetingId AND m.projectId=w.projectId
      LEFT JOIN utterances u ON u.meetingId=m.meetingId AND u.utteranceId=l.utteranceId` : ''}
    WHERE (? IS NULL OR w.projectId=?) AND (? IS NULL OR w.botId=?) AND (? IS NULL OR w.itemId=?) ORDER BY w.rowid`)
    .all(now, now, projectId ?? null, projectId ?? null, botId ?? null, botId ?? null, itemId ?? null, itemId ?? null)
  return rows.map(row => {
    const decision = row.attemptId ? 'unknown' : row.reason
    const column = row.status === 'done' || row.status === 'cancelled' ? 'done'
      : row.status === 'todo' || (row.status === 'paused' && decision === 'permission') ? 'queued'
      : row.status === 'review' || (decision && decision !== 'due') ? 'review' : 'active'
    return { ...row, projectId: String(row.projectId), itemId: String(row.itemId), column, decision,
      runId: row.runId, runStatus: row.runStatus, attemptId: row.attemptId, title: row.title,
      needsHumanDecision: decision !== null, needsIndependentReview: Boolean(row.needs_independent_review) }
  })
}

export function board(db: DB, scope: string | string[]) {
  const ids = Array.isArray(scope) ? scope : [scope]
  check(ids.length && new Set(ids).size === ids.length)
  return transaction(db, () => {
    const rows = ids.flatMap(id => projectWork(db, required(id)))
    return Object.fromEntries(['queued','active','review','done'].map(key => [key, rows.filter(r => r.column === key)]))
  }, 'read')
}

export function decide(db: DB, itemId: string, input: Decision) {
  fields(input, ['projectId','actor','decision','detail'])
  const { projectId, actor, decision, detail } = input
  check(actor === 'human')
  required(detail, '请说明本次决定的依据。')
  return transaction(db, () => {
    const row = item(db, projectId, itemId)
    check(!row.delivery_review, '请从交付清单逐项复验。')
    const before = projectWork(db, projectId, { itemId })[0]
    if (before.attemptId) throw new HostError('RECONCILE_REQUIRED', '请先核对之前的操作结果。', 409)
    let status: string, reason: string | null = null
    if (decision === 'accept' || decision === 'verify') {
      check(row.status === 'review' && !row.decision_reason)
      verifyDependencies(db, projectId, itemId)
      // A separate, evidenced human check can substitute for an unavailable independent bot.
      check(Boolean(row.needs_independent_review) === (decision === 'verify'), '请先完成独立复核。')
      status = decision === 'accept' ? 'done' : 'review'
    } else if (decision === 'submit') {
      check(row.executorMode === 'self' && row.status === 'in_progress' && !row.decision_reason)
      verifyDependencies(db, projectId, itemId)
      status = 'review'
    } else if (decision === 'reopen' || decision === 'replan') {
      check(decision === 'reopen' ? row.status === 'done' :
        row.status !== 'running' && row.status !== 'done' && (row.status !== 'todo' || before.decision))
      if (before.runStatus === 'paused') {
        notify(db, { type: 'run.cancelled', projectId, runId: String(before.runId) })
        db.prepare("UPDATE runs SET status='cancelled' WHERE runId=?").run(before.runId)
        db.prepare("UPDATE assignments SET status='cancelled' WHERE assignmentId=(SELECT assignmentId FROM runs WHERE runId=?)")
          .run(before.runId)
      }
      status = 'todo'
    } else {
      check(blockers.includes(decision) && !row.decision_reason)
      if (decision === 'rejected') check(row.status === 'done')
      else if (decision === 'disputed') check(row.status === 'review')
      else check(row.status !== 'done' || decision === 'changed')
      if (row.status === 'running') settle(db, projectId, String(before.runId), 'cancelled')
      status = decision === 'permission' ? 'todo' : 'review'
      reason = decision
    }
    check(db.prepare(`UPDATE work_items SET status=?,decision_reason=?,needs_independent_review=0
      WHERE projectId=? AND itemId=?`).run(status, reason, projectId, itemId).changes === 1)
    check(db.prepare(`INSERT INTO work_item_transitions(projectId,itemId,actorId,decision,from_status,to_status,
      previous_reason,detail,decided_at) VALUES(?,?,?,?,?,?,?,?,?)`)
      .run(projectId, itemId, actor, decision, row.status, status, before.decision, detail, Date.now()).changes === 1)
    notify(db, { type: 'home.updated', projectId })
    return projectWork(db, projectId, { itemId })[0]
  })
}
