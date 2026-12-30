import { notify } from './events.ts'
import { randomUUID } from 'node:crypto'
import { type DB, bot, item, membership, project, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, required } from '../errors.ts'
import { verifyDependencies } from './dependencies.ts'

export const kinds = ['online_software','offline_artifact','system_update','business_rule','policy_process']
type Manifest = {
  upstreamId: string, reviewerId: string, clientId: string, sourceItemId: string, issue: string, scope: string,
  items: { itemId: string, kind: string, digest: string }[],
  clauses: { clauseId: string, criterion: string }[], roles: string[]
}
type Package = {
  deliveryId: string, projectId: string, upstreamId: string, reviewItemId: string, previousId: string | null,
  authorId: string, reviewerId: string, version: number, stage: string, stale: number, clientId: string,
  artifactId: string | null, artifactVersion: number | null, manifestDigest: string | null, frozenAt: number | null,
  issue: string, scope: string, sourceItemId: string
}
export function gate(ok: unknown, message: string): asserts ok {
  if (!ok) throw new HostError('DELIVERY_BLOCKED', message, 409)
}

export function record(db: DB, projectId: string, id: string) {
  const row = db.prepare('SELECT * FROM delivery_packages WHERE projectId=? AND deliveryId=?')
    .get(required(projectId), required(id)) as Package | undefined
  if (!row) denied()
  const items = db.prepare(`SELECT i.*, (SELECT detail FROM delivery_events e WHERE e.deliveryId=i.deliveryId
    AND action IN ('test','testing') AND json_extract(detail,'$.itemId')=i.itemId ORDER BY seq DESC LIMIT 1) latestTest
    FROM delivery_items i WHERE deliveryId=? ORDER BY itemId`).all(id)
    .map(r => ({ itemId: String(r.itemId), kind: String(r.kind), digest: String(r.digest),
      latestTest: r.latestTest ? JSON.parse(String(r.latestTest)) : null,
      proof: r.proof ? JSON.parse(String(r.proof)) : null }))
  const clauses = db.prepare('SELECT * FROM delivery_clauses WHERE deliveryId=? ORDER BY clauseId').all(id)
  const handovers = db.prepare('SELECT * FROM delivery_handovers WHERE deliveryId=? ORDER BY role').all(id)
  const attempts = db.prepare('SELECT * FROM delivery_git_attempts WHERE deliveryId=? ORDER BY rowid').all(id)
  return { ...row, items, clauses, handovers, attempts }
}
export type Delivery = ReturnType<typeof record>

export function event(db: DB, id: string, action: string, detail: unknown) {
  check(db.prepare('INSERT INTO delivery_events(deliveryId,action,detail,recordedAt) VALUES(?,?,?,?)')
    .run(id, action, JSON.stringify(detail), Date.now()).changes === 1)
  const row = db.prepare('SELECT projectId FROM delivery_packages WHERE deliveryId=?').get(id)!
  notify(db, { type: 'delivery.updated', projectId: String(row.projectId), deliveryId: id })
}

export function deliveries(db: DB, projectId: string) {
  return transaction(db, () => db.prepare('SELECT deliveryId FROM delivery_packages WHERE projectId=? ORDER BY createdAt,version')
    .all(project(db, projectId)).map(({ deliveryId }) => {
      const d = record(db, projectId, String(deliveryId))
      const signatures = db.prepare('SELECT * FROM delivery_signatures WHERE deliveryId=? ORDER BY signedAt').all(deliveryId)
      const outcomes = db.prepare('SELECT * FROM delivery_outcomes WHERE deliveryId=? ORDER BY seq').all(deliveryId)
      const events = db.prepare('SELECT * FROM delivery_events WHERE deliveryId=? ORDER BY seq').all(deliveryId)
        .map(r => ({ ...r, detail: JSON.parse(String(r.detail)) }))
      const source = db.prepare('SELECT * FROM meeting_task_links WHERE projectId=? AND itemId=?').get(projectId, d.sourceItemId)
      const transitions = db.prepare(`SELECT * FROM work_item_transitions WHERE projectId=? AND itemId IN (?,?)
        ORDER BY transitionId`).all(projectId, d.upstreamId, d.reviewItemId)
      const outcome = outcomes.at(-1)?.state ?? 'pending_observation'
      // Business progress is derived. Never write observations back into the signed snapshot.
      return { ...d, stage: outcome === 'improved_on_target' ? 'improved' : d.stage,
        signatures, outcomes, outcome, events, source, transitions }
    }), 'read')
}

function latest(db: DB, projectId: string, upstreamId: string) {
  return db.prepare(`SELECT artifactId,version FROM artifacts a JOIN runs r USING(projectId,runId)
    WHERE r.projectId=? AND r.itemId=? AND r.status='completed' ORDER BY r.fencing_token DESC,a.rowid DESC LIMIT 1`)
    .get(projectId, upstreamId)
}

export function available(db: DB, d: Delivery) {
  gate(!d.frozenAt && !d.stale, '请使用最新的未签收版本。')
  gate(!d.attempts.some(a => a.status === 'unknown'), '请先人工核对之前的操作结果。')
  const task = item(db, d.projectId, d.upstreamId)
  const pinned = latest(db, d.projectId, d.upstreamId)
  gate(task.status === 'done' && !task.decision_reason && (pinned?.artifactId ?? null) === d.artifactId &&
    (pinned?.version ?? null) === d.artifactVersion, '上游成果已变更，请重新验收。')
  verifyDependencies(db, d.projectId, d.reviewItemId)
}

export function independent(db: DB, projectId: string, reviewerId: string, authorId: string) {
  membership(db, projectId, reviewerId)
  gate(reviewerId !== authorId && bot(db, reviewerId).active, '请由另一位已授权的助手独立复核。')
}

export function createDelivery(db: DB, projectId: string, input: Manifest) {
  fields(input, ['upstreamId','reviewerId','clientId','sourceItemId','issue','scope','items','clauses','roles'])
  const { upstreamId, reviewerId, clientId, sourceItemId, issue, scope, items, clauses, roles } = input
  for (const list of [items, clauses, roles]) check(Array.isArray(list) && list.length)
  for (const entry of items) {
    fields(entry, ['itemId','kind','digest'])
    required(entry.itemId)
    check(kinds.includes(entry.kind) && /^[a-f0-9]{64}$/.test(required(entry.digest)))
  }
  for (const clause of clauses) {
    fields(clause, ['clauseId','criterion'])
    required(clause.clauseId)
    required(clause.criterion)
  }
  for (const role of roles) required(role)
  for (const ids of [items.map(i => i.itemId), clauses.map(c => c.clauseId), roles]) {
    check(new Set(ids).size === ids.length, '请删除重复的清单项。')
  }
  return transaction(db, () => {
    const task = item(db, projectId, upstreamId)
    item(db, projectId, sourceItemId)
    gate(task.status === 'done' && !task.decision_reason && !task.delivery_review, '请先验收原任务。')
    verifyDependencies(db, projectId, upstreamId)
    const authorId = String(task.botId ?? task.owner_id ?? 'human')
    independent(db, projectId, reviewerId, authorId)
    check(![authorId, reviewerId, 'fde','human'].includes(required(clientId)))
    const artifact = latest(db, projectId, upstreamId)
    const last = db.prepare('SELECT deliveryId FROM delivery_packages WHERE upstreamId=? AND projectId=? ORDER BY version DESC LIMIT 1')
      .get(upstreamId, projectId)
    const prior = last && record(db, projectId, String(last.deliveryId))
    if (prior) {
      gate(prior.stale || prior.frozenAt, '当前版本仍在处理，请先确认变更。')
      gate(!prior.attempts.some(a => a.status === 'unknown'), '请先人工核对之前的操作结果。')
      if (!prior.frozenAt) {
        gate(prior.authorId === authorId && prior.reviewerId === reviewerId && prior.clientId === clientId &&
          prior.sourceItemId === sourceItemId && prior.issue === issue && prior.scope === scope &&
          prior.items.every(i => items.some(n => n.itemId === i.itemId && n.kind === i.kind)) &&
          prior.clauses.every(c => clauses.some(n => n.clauseId === c.clauseId && n.criterion === c.criterion)) &&
          prior.handovers.every(h => roles.includes(String(h.role))), '补交时请保留原任务、验收标准和交接清单。')
        for (const c of prior.clauses) if (c.defect && !c.greenRef) {
          gate(c.redRef && prior.items.some(i => i.itemId === c.defectItemId &&
            items.some(n => n.itemId === i.itemId && n.digest !== i.digest)),
            '请先复现退回问题，并提交修复后的成果。')
        }
      }
    }
    const id = randomUUID(), reviewItemId = prior && !prior.frozenAt ? prior.reviewItemId : randomUUID()
    if (reviewItemId !== prior?.reviewItemId) {
      check(db.prepare(`INSERT INTO work_items(itemId,projectId,title,executorMode,botId,delivery_review)
        VALUES(?,?,?,'single_bot',?,'needs_review')`).run(reviewItemId, projectId, '独立复验 · ' + task.title, reviewerId).changes === 1)
      db.prepare('INSERT INTO work_item_dependencies(projectId,itemId,dependsOnItemId) VALUES(?,?,?)')
        .run(projectId, reviewItemId, upstreamId)
    }
    check(db.prepare(`INSERT INTO delivery_packages(deliveryId,projectId,upstreamId,reviewItemId,version,previousId,
      artifactId,artifactVersion,authorId,reviewerId,issue,scope,sourceItemId,clientId,createdAt)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, projectId, upstreamId, reviewItemId, (prior?.version ?? 0) + 1,
        prior?.deliveryId ?? null, artifact?.artifactId ?? null, artifact?.version ?? null, authorId, reviewerId,
        required(issue), required(scope), sourceItemId, clientId, Date.now()).changes === 1)
    for (const i of items) check(db.prepare('INSERT INTO delivery_items VALUES(?,?,?,?,NULL)')
      .run(id, i.itemId, i.kind, i.digest).changes === 1)
    for (const c of clauses) {
      const old = prior?.clauses.find(x => x.clauseId === c.clauseId && x.defect && !x.greenRef)
      check(db.prepare(`INSERT INTO delivery_clauses(deliveryId,clauseId,criterion,defect,defectItemId,redRef,redTotal)
        VALUES(?,?,?,?,?,?,?)`).run(id, c.clauseId, c.criterion, old?.defect ?? null, old?.defectItemId ?? null,
          old?.redRef ?? null, old?.redTotal ?? null).changes === 1)
    }
    for (const role of roles) check(db.prepare('INSERT INTO delivery_handovers VALUES(?,?,NULL,NULL)').run(id, role).changes === 1)
    event(db, id, 'produced', input)
    return record(db, projectId, id)
  })
}
