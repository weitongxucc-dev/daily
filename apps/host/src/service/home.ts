import { type DB, transaction } from '../db/index.ts'
import { projectWork } from './board.ts'

const order = ['reconciliation','approval','blocker','action','growth'] as const
type Category = typeof order[number]
type Attention = { projectId: string, category: Category, reason: string, id: string, itemId?: string }

function category(reason: string): Category {
  if (reason === 'unknown') return 'reconciliation'
  if (['approval','permission','budget','independent'].includes(reason)) return 'approval'
  if (['due','confirmation'].includes(reason)) return 'action'
  return 'blocker'
}

// Count a task once even when it is both due and blocked. Standalone proposals and
// knowledge conflicts have their own identities. Never load customer text into Home.
export function controlRoom(db: DB, projectId?: string, now = Date.now()) {
  return transaction(db, () => {
    const work = projectWork(db, projectId, { now, home: true })
    const items: Attention[] = []
    for (const row of work) {
      if (!row.needsHumanDecision) continue
      const reason = String(row.decision)
      items.push({ projectId: row.projectId, itemId: row.itemId, id: String(row.attemptId ?? row.itemId),
        category: category(reason), reason })
    }
    const scope = projectId ?? null
    const approvals = db.prepare(`SELECT projectId,approvalId,itemId FROM action_approvals
      WHERE status='pending' AND expiresAt>? AND (? IS NULL OR projectId=?)`).all(now, scope, scope)
    for (const a of approvals) items.push({ projectId: String(a.projectId), id: String(a.approvalId),
      ...(a.itemId ? { itemId: String(a.itemId) } : {}), category: 'approval', reason: 'approval' })
    const proposals = db.prepare(`SELECT projectId,proposalId,review_status FROM bot_growth_proposals
      WHERE (? IS NULL OR projectId=?) ORDER BY rowid`).all(scope, scope)
    for (const p of proposals) if (p.review_status === 'pending') {
      items.push({ projectId: String(p.projectId), id: String(p.proposalId), category: 'growth', reason: 'growth' })
    }
    const conflicts = db.prepare(`SELECT projectId, blockId id FROM fact_overview_blocks
      WHERE conflict_pending=1 AND (? IS NULL OR projectId=?)
      UNION ALL SELECT projectId,entityId FROM graph_entities WHERE conflict_pending=1
      AND superseded_by IS NULL AND (? IS NULL OR projectId=?)
      UNION ALL SELECT projectId,impactId FROM change_impact_links WHERE status='pending_review'
      AND (? IS NULL OR projectId=?)`).all(scope, scope, scope, scope, scope, scope)
    for (const c of conflicts) {
      items.push({ projectId: String(c.projectId), id: String(c.id), category: 'blocker', reason: 'conflict' })
    }
    const groups = order.map((key, i) => {
      const rows = items.filter(item => item.category === key)
      return { category: key, priority: i + 1, count: rows.length, items: rows }
    })
    const total = work.length + approvals.length + proposals.length + conflicts.length
    const quiet = total - items.length
    return { groups, total, count: items.length, quiet, noiseReductionRatio: total ? quiet / total : 0 }
  }, 'read')
}
