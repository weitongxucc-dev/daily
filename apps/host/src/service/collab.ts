import { type DB, membership, project, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, required } from '../errors.ts'
import { appendStep, runRecord } from './traces.ts'

type Ask = { kind: 'ask', runId: string, toBotId: string, content: string }
type Reply = { kind: 'reply' | 'status_only', parentId: string, content: string, evidenceRefs?: string[] }
type Envelope = { fromBotId: string, threadId: string, originRef: string,
  hopCount: number, messageId: string, runId: string }
const select = `SELECT m.messageId,m.projectId,m.runId,m.content,m.kind,m.status,m.from_bot_id fromBotId,
  m.to_bot_id toBotId,m.thread_id threadId,m.parent_id parentId,m.hop_count hopCount,m.origin_ref originRef,
  m.evidence_refs evidenceRefs,m.evidence_grade evidenceGrade,t.id traceId
  FROM agent_messages m JOIN trace_spans t USING(projectId,runId,messageId)
  WHERE m.projectId=? AND m.kind IS NOT NULL`

function decode(row: Record<string, unknown>) {
  const envelope = row as Envelope & { parentId: string | null, status: string, toBotId: string,
    evidenceGrade: string | null, traceId: string }
  return { ...envelope, evidenceRefs: JSON.parse(String(row.evidenceRefs)) as string[], wake: row.kind === 'reply' }
}

function authorize(db: DB, projectId: string, botId: string) {
  membership(db, projectId, botId)
  if (!db.prepare('SELECT active FROM bots WHERE botId=?').get(botId)?.active) denied()
}

export function messages(db: DB, projectId: string, botId?: string) {
  project(db, projectId)
  if (botId === undefined) return db.prepare(select + ' ORDER BY m.rowid').all(projectId).map(decode)
  authorize(db, projectId, botId)
  return db.prepare(select + ' AND (m.to_bot_id=? OR m.from_bot_id=?) ORDER BY m.rowid')
    .all(projectId, botId, botId).map(decode)
}

// A refusal is durable even when no in-scope run exists to attach a span to.
// Never copy the rejected payload (possibly another customer's data) into the audit.
export function auditDenial(db: DB, projectId: string, botId: string, reason: string) {
  const saved = db.prepare('INSERT INTO mail_audit_log(projectId,botId,reason,recorded_at) VALUES(?,?,?,?)')
    .run(projectId, botId, reason, Date.now())
  check(saved.changes === 1)
}

function cycle(db: DB, projectId: string, from: string, to: string) {
  return db.prepare(`WITH RECURSIVE waiting(botId) AS (
    SELECT ? UNION SELECT m.to_bot_id FROM agent_messages m JOIN waiting w ON m.from_bot_id=w.botId
    WHERE m.projectId=? AND m.status='sent'
  ) SELECT 1 FROM waiting WHERE botId=?`).get(to, projectId, from)
}

function anchors(db: DB, projectId: string, refs: string[] = []) {
  check(Array.isArray(refs))
  const scoped = db.prepare(`SELECT 1 FROM artifacts WHERE projectId=? AND artifactId=?
    UNION ALL SELECT 1 FROM fact_overview_blocks f,json_each(f.provenance_refs) e
      WHERE f.projectId=? AND e.value=?
    UNION ALL SELECT 1 FROM graph_entities g,json_each(g.evidence_refs) e
      WHERE g.projectId=? AND g.status='confirmed' AND g.superseded_by IS NULL AND e.value=?`)
  for (const ref of refs) {
    if (!scoped.get(projectId, required(ref), projectId, ref, projectId, ref)) denied()
  }
  return refs
}

function deliver(db: DB, projectId: string, from: string, input: Ask | Reply) {
  authorize(db, projectId, from)
  fields(input, input?.kind === 'ask' ? ['kind','runId','toBotId','content'] : ['kind','parentId','content','evidenceRefs'])
  const { kind, content } = input
  required(content)
  check(['ask','reply','status_only'].includes(kind))
  // Derive the parent on forwards. Omitting it cannot reset either the hop count or the origin.
  const parent = (kind === 'ask'
    ? db.prepare(select + " AND m.runId=? AND m.to_bot_id=? AND m.status='sent'").get(projectId, required(input.runId), from)
    : db.prepare(select + " AND m.messageId=? AND m.to_bot_id=? AND m.status='sent'")
      .get(projectId, required(input.parentId), from) ?? denied()) as Envelope | undefined
  const runId = kind === 'ask' ? input.runId : parent!.runId
  const run = runRecord(db, projectId, runId)
  if (run.status !== 'running' || Number(run.lease_expires_at) <= Date.now()) {
    throw new HostError('STALE_LEASE', '这次工作已停止，请查看最新进度。', 409)
  }
  if (!parent && run.botId !== from) denied()
  const to = kind === 'ask' ? required(input.toBotId) : parent!.fromBotId
  authorize(db, projectId, to)
  const hop = (parent?.hopCount ?? 0) + Number(kind === 'ask')
  const origin = parent?.originRef ?? run.assignmentId
  const deadlock = kind === 'ask' && cycle(db, projectId, from, to)
  if (deadlock || hop > 2) {
    if (parent) {
      const updated = db.prepare(`UPDATE agent_messages SET status='escalated'
        WHERE projectId=? AND thread_id=? AND status='sent'`).run(projectId, parent.threadId)
      check(updated.changes)
      appendStep(db, projectId, runId, 'peer', '需要人工协调', '已停止继续转问。', 'error')
    }
    return new HostError(deadlock ? 'DEADLOCK' : 'HOP_LIMIT', '互问已停止，请人工协调。', 409)
  }
  // The MCP identity is a bot, not an individual session. While answering a
  // pending question it cannot start a fresh chain under its own assignment.
  if (!parent && db.prepare(`SELECT 1 FROM agent_messages WHERE projectId=? AND to_bot_id=?
    AND status='sent'`).get(projectId, from)) denied()
  if (db.prepare(`SELECT 1 FROM agent_messages WHERE projectId=? AND runId=? AND from_bot_id=?
    AND status IN ('sent','escalated')`).get(projectId, runId, from)) {
    throw new HostError('WAITING', '请先处理之前的互问。', 409)
  }
  const refs = kind === 'reply' ? anchors(db, projectId, input.evidenceRefs) : []
  if (kind === 'status_only') check(input.evidenceRefs === undefined)
  const grade = kind === 'ask' ? null : refs.length ? 'anchored' : 'unverified_peer_note'
  const title = { ask: '向同事提问', reply: '回复同事', status_only: '同步进度' }[kind]
  const { messageId } = appendStep(db, projectId, runId, 'peer', title, content)
  const saved = db.prepare(`UPDATE agent_messages SET kind=?,from_bot_id=?,to_bot_id=?,parent_id=?,thread_id=?,
    hop_count=?,origin_ref=?,status=?,evidence_refs=?,evidence_grade=? WHERE projectId=? AND runId=? AND messageId=?`)
    .run(kind, from, to, parent?.messageId ?? null, parent?.threadId ?? messageId, hop, origin,
      kind === 'ask' ? 'sent' : 'replied', JSON.stringify(refs), grade, projectId, runId, messageId)
  check(saved.changes === 1)
  if (kind === 'reply') {
    const closed = db.prepare("UPDATE agent_messages SET status='replied' WHERE projectId=? AND messageId=? AND status='sent'")
      .run(projectId, parent!.messageId)
    check(closed.changes === 1)
  }
  return decode(db.prepare(select + ' AND m.messageId=?').get(projectId, messageId) ?? denied())
}

export function sendMessage(db: DB, projectId: string, fromBotId: string, input: Ask | Reply) {
  const result = transaction(db, () => {
    project(db, projectId)
    required(fromBotId)
    db.exec('SAVEPOINT delivery')
    let refusal: HostError
    try {
      const response = deliver(db, projectId, fromBotId, input)
      if (!(response instanceof HostError)) return response
      refusal = response
    } catch (error) {
      if (!(error instanceof HostError)) throw error
      db.exec('ROLLBACK TO delivery')
      refusal = error
    }
    auditDenial(db, projectId, fromBotId, refusal.code)
    return refusal
  })
  if (result instanceof HostError) throw result
  return result
}
