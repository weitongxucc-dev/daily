import { randomUUID } from 'node:crypto'
import { type DB } from '../db/index.ts'
import { denied, HostError, required } from '../errors.ts'
import type { Policy } from '../settings/policy.ts'

type Span = {
  id: string, stepId: string, roundIndex: number, stepIndex: number, role: string, lane: string,
  title: string, status: string, startMs: number, endMs: number, messageId: string | null, detail: string
}

export function runRecord(db: DB, projectId: string, runId: string) {
  const row = db.prepare('SELECT * FROM runs WHERE projectId=? AND runId=?')
    .get(required(projectId), required(runId)) ?? denied()
  return { ...row, runId, projectId, adapter: String(row.adapter), status: String(row.status),
    itemId: String(row.itemId), botId: String(row.botId), assignmentId: String(row.assignmentId),
    leaseTtlMs: Number(row.lease_ttl_ms), lease_expires_at: row.lease_expires_at,
    spent_cents: Number(row.spent_cents), reservedCents: Number(row.reservedCents),
    fencingToken: Number(row.fencing_token), checkpointStep: Number(row.checkpoint_step),
    startMs: Number(row.startMs), endMs: row.endMs === null ? null : Number(row.endMs),
    settings: JSON.parse(String(row.settings)) as Policy & { roleRev: number, workMode?: import('../harness/index.ts').WorkMode } }
}

export function appendStep(db: DB, projectId: string, runId: string,
  role: 'user' | 'assistant' | 'tool' | 'peer', title: string, content: string, status: 'done' | 'error' | 'pending' = 'done') {
  const last = db.prepare(`SELECT max(stepIndex) AS idx,max(endMs) AS endMs FROM work_steps
    JOIN trace_spans USING(projectId,runId,stepId) WHERE projectId=? AND runId=?`).get(projectId, runId)!
  const startMs = Number(last.endMs ?? db.prepare('SELECT startMs FROM runs WHERE projectId=? AND runId=?')
    .get(projectId, runId)!.startMs)
  const endMs = Math.max(startMs, Date.now())
  const id = randomUUID(), messageId = randomUUID(), stepId = randomUUID()
  const lane = role === 'assistant' ? 'model' : role === 'user' ? 'input' : role
  const detail = { id, metadata: [{ label: '步骤', value: title }],
    tabs: [{ key: 'content', label: '内容', format: 'text', content }] }
  db.prepare('INSERT INTO work_steps VALUES(?,?,?,?,?,?)')
    .run(stepId, projectId, runId, Number(last.idx ?? -1) + 1, title, status)
  db.prepare('INSERT INTO agent_messages(messageId,projectId,runId,role,content) VALUES(?,?,?,?,?)')
    .run(messageId, projectId, runId, role, content)
  db.prepare('INSERT INTO trace_spans VALUES(?,?,?,?,1,?,?,?,?,?,?)')
    .run(id, projectId, runId, stepId, role, lane, messageId, startMs, endMs, JSON.stringify(detail))
  if (role === 'tool' && status === 'done') {
    db.prepare(`INSERT INTO tool_attempts(attemptId,projectId,runId,stepId,idempotency_key,
      target_system,action_kind,status,receiptRef,fencing_token)
      SELECT ?,projectId,runId,?,?,'local',?,'succeeded',?,fencing_token FROM runs WHERE projectId=? AND runId=?`)
      .run(randomUUID(), stepId, randomUUID(), title, messageId, projectId, runId)
  }
  return { stepId, endMs, messageId }
}

export function traces(db: DB, projectId: string, runId: string) {
  const run = runRecord(db, projectId, runId)
  const rows = db.prepare(`SELECT id,stepId,roundIndex,stepIndex,role,lane,title,status,startMs,endMs,messageId,detail
    FROM trace_spans JOIN work_steps USING(projectId,runId,stepId)
    WHERE projectId=? AND runId=? ORDER BY stepIndex`).all(projectId, runId) as Span[]
  const spans = rows.map(row => ({ ...row, detail: JSON.parse(row.detail) }))
  const artifacts = db.prepare('SELECT * FROM artifacts WHERE projectId=? AND runId=?').all(projectId, runId)
  return { run, spans, artifacts }
}

export function originalMessage(db: DB, projectId: string, runId: string, messageId?: string | null) {
  runRecord(db, projectId, runId)
  const message = messageId && db.prepare(`SELECT m.* FROM agent_messages m
    JOIN trace_spans USING(projectId,runId,messageId) WHERE projectId=? AND runId=? AND messageId=?`)
    .get(projectId, runId, messageId)
  if (!message) throw new HostError('MISSING_MESSAGE', '找不到原消息', 404)
  return message
}
