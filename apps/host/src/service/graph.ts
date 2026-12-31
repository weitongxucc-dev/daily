import { notify } from './events.ts'
import { randomUUID } from 'node:crypto'
import { type DB, bot, item, membership, project, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, required } from '../errors.ts'

type Author = { actor: 'human' | 'ai', botId?: string, humanLocked?: boolean }
type Fact = Author & { blockId?: string, section: string, confirmationTier: string, content: string, provenanceRefs: string[] }
type Change = Author & { status: string, validFrom?: number, validTo?: number, evidenceRefs: string[] }
type Entity = Change & { entityId?: string, name: string, kind: string, description?: string }
type Edge = Change & { edgeId?: string, fromEntityId: string, toEntityId?: string, itemId?: string, relation: string }
type Slice = { validAt?: number, recordedAt?: number }
const authors = ['actor', 'botId', 'humanLocked']
const changes = [...authors, 'validFrom', 'validTo', 'status', 'evidenceRefs']

function authorize(db: DB, projectId: string, input: Author) {
  project(db, projectId)
  if (input.actor === 'ai') {
    membership(db, projectId, required(input.botId))
    if (!bot(db, input.botId!).active) denied()
  } else check(input.actor === 'human' && input.botId === undefined)
  check(input.humanLocked === undefined || typeof input.humanLocked === 'boolean')
}

function refs(values: string[]) {
  check(Array.isArray(values) && values.length > 0)
  return JSON.stringify(values.map(v => required(v)))
}

// Return a sentinel so the conflict flag commits before the caller receives a rejection.
function write<T>(db: DB, action: () => T | null) {
  const result = transaction(db, action)
  if (!result) throw new HostError('HUMAN_LOCKED', '原内容已锁定，新信息请人工核对。', 409)
  return result
}

export function facts(db: DB, projectId: string) {
  return db.prepare('SELECT * FROM fact_overview_blocks WHERE projectId=?').all(project(db, projectId))
    .map(row => ({ ...row, provenance_refs: JSON.parse(String(row.provenance_refs)) }))
}

export function saveFact(db: DB, projectId: string, input: Fact) {
  fields(input, [...authors, 'blockId', 'section', 'confirmationTier', 'content', 'provenanceRefs'])
  return write(db, () => {
    authorize(db, projectId, input)
    notify(db, { type: 'home.updated', projectId })
    const { actor, blockId, section, confirmationTier, content, provenanceRefs } = input
    const id = blockId === undefined ? randomUUID() : required(blockId)
    const read = db.prepare('SELECT * FROM fact_overview_blocks WHERE projectId=? AND blockId=?')
    const old = blockId === undefined ? undefined : read.get(projectId, id) ?? denied()
    if (actor === 'ai' && old?.human_locked) {
      db.prepare('UPDATE fact_overview_blocks SET conflict_pending=1 WHERE projectId=? AND blockId=?').run(projectId, id)
      return null
    }
    check(['basics','org','process','systems','signals'].includes(section))
    const low = ['raw_record','ai_summary','hypothesis']
    if (actor === 'ai' && (input.humanLocked !== undefined || !low.includes(confirmationTier)
        || (old && !low.includes(String(old.confirmation_tier))))) denied()
    check([...low,'confirmed_fact','frozen_decision'].includes(confirmationTier))
    db.prepare(`INSERT INTO fact_overview_blocks(blockId,projectId,section,confirmation_tier,content,
      provenance_refs,human_locked,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(blockId) DO UPDATE SET section=excluded.section,confirmation_tier=excluded.confirmation_tier,
        content=excluded.content,provenance_refs=excluded.provenance_refs,human_locked=excluded.human_locked,
        updated_by=excluded.updated_by,updated_at=excluded.updated_at,conflict_pending=0`)
      .run(id, projectId, section, confirmationTier, required(content), refs(provenanceRefs),
        Number(input.humanLocked ?? old?.human_locked ?? false), input.botId ?? actor, Date.now())
    const row = read.get(projectId, id)!
    return { ...row, blockId: id, provenance_refs: provenanceRefs }
  })
}

function time(n: number) {
  check(Number.isSafeInteger(n) && n >= 0)
  return n
}

type Table = 'graph_entities' | 'graph_edges'
function key(table: Table) {
  return table === 'graph_entities' ? 'entityId' : 'edgeId'
}

// Rank before checking expiry/status. A superseded row must never reappear after its successor expires.
// Only expose end dates and successor versions known at the requested recording time.
function slice(db: DB, table: Table, projectId: string, validAt: number, recordedAt: number, confirmed: boolean) {
  const id = key(table)
  return db.prepare(`WITH known AS (
    SELECT *,lead(valid_from) OVER history AS next_start,lead(version) OVER history AS successor
    FROM ${table} WHERE projectId=? AND recorded_at<=?
    WINDOW history AS (PARTITION BY ${id} ORDER BY version)
  ), ranked AS (
    SELECT *,row_number() OVER (PARTITION BY ${id} ORDER BY version DESC) AS pos
    FROM known WHERE valid_from<=?
  ) SELECT * FROM ranked WHERE pos=1 AND (valid_to IS NULL OR valid_to>?)
    AND status<>'retired' AND (?=0 OR status='confirmed')`)
    .all(projectId, recordedAt, validAt, validAt, Number(confirmed))
    .map(({ pos, next_start, successor, root, ...row }) => {
      if (next_start !== null && (row.valid_to === null || Number(next_start) < Number(row.valid_to))) row.valid_to = next_start
      row.superseded_by = successor
      return { ...row, evidence_refs: JSON.parse(String(row.evidence_refs)) } as Record<string, unknown>
    })
}

export function snapshotGraph(db: DB, projectId: string, options: Slice = {}, confirmedOnly = false) {
  function read() {
    fields(options, ['validAt', 'recordedAt'])
    project(db, projectId)
    const now = Date.now()
    const { validAt = now, recordedAt = now } = options
    const entities = slice(db, 'graph_entities', projectId, time(validAt), time(recordedAt), confirmedOnly)
      .filter(row => !confirmedOnly || !row.conflict_pending)
    const visible = new Set(entities.map(row => row.entityId))
    const edges = slice(db, 'graph_edges', projectId, validAt, recordedAt, confirmedOnly)
      .filter(e => visible.has(e.fromEntityId) && (e.itemId || visible.has(e.toEntityId)))
    return { entities, edges }
  }
  // Entity and edge queries must share one SQLite snapshot, including during propagation.
  return db.isTransaction ? read() : transaction(db, read, 'read')
}

function latest(db: DB, table: Table, projectId: string, id: string) {
  return db.prepare(`SELECT * FROM ${table} WHERE projectId=? AND ${key(table)}=? AND superseded_by IS NULL`)
    .get(projectId, required(id)) ?? denied()
}

function supersede(db: DB, table: Table, projectId: string, id: string, version: number) {
  if (version > 1) db.prepare(`UPDATE ${table} SET superseded_by=? WHERE projectId=? AND ${key(table)}=? AND version=?`)
    .run(version, projectId, id, version - 1)
  return latest(db, table, projectId, id)
}

function revision(input: Change, now: number, old?: Record<string, unknown>) {
  if (input.actor === 'ai' && (old || input.humanLocked !== undefined || input.status !== 'draft')) denied()
  check(['draft','confirmed','rejected','needs_review'].includes(input.status))
  const { validFrom = now, validTo } = input
  time(now)
  time(validFrom)
  if (validTo !== undefined) check(time(validTo) > validFrom)
  if (old) check(now >= Number(old.recorded_at))
  return { validFrom, validTo: validTo ?? null, version: Number(old?.version ?? 0) + 1 }
}

function propagate(db: DB, projectId: string, id: string, version: number, validFrom: number, now: number) {
  const { edges } = snapshotGraph(db, projectId, { validAt: validFrom, recordedAt: now }, true)
  const targets = new Set<string>()
  for (const edge of edges) {
    if (edge.fromEntityId !== id && edge.toEntityId !== id) continue
    const node = edge.fromEntityId === id ? edge.toEntityId : edge.fromEntityId
    const target = JSON.stringify([node, edge.itemId])
    if (!targets.has(target)) {
      db.prepare(`INSERT INTO change_impact_links(impactId,projectId,sourceEntityId,sourceVersion,
        affectedEntityId,itemId) VALUES(?,?,?,?,?,?)`).run(randomUUID(), projectId, id, version,
          node === null ? null : String(node), edge.itemId === null ? null : String(edge.itemId))
      targets.add(target)
    }
    const edgeId = String(edge.edgeId)
    const next = Number(latest(db, 'graph_edges', projectId, edgeId).version) + 1
    db.prepare(`INSERT INTO graph_edges(projectId,edgeId,version,fromEntityId,toEntityId,itemId,relation,
        status,evidence_refs,valid_from,recorded_at)
      SELECT projectId,edgeId,?,fromEntityId,toEntityId,itemId,relation,'retired',evidence_refs,?,?
      FROM graph_edges WHERE projectId=? AND edgeId=? AND version=?`)
      .run(next, validFrom, now, projectId, edgeId, Number(edge.version))
    supersede(db, 'graph_edges', projectId, edgeId, next)
  }
}

export function saveEntity(db: DB, projectId: string, input: Entity, now = Date.now()) {
  fields(input, [...changes, 'entityId', 'kind', 'name', 'description'])
  return write(db, () => {
    authorize(db, projectId, input)
    notify(db, { type: 'home.updated', projectId })
    const id = input.entityId === undefined ? randomUUID() : required(input.entityId)
    const old = input.entityId === undefined ? undefined : latest(db, 'graph_entities', projectId, id)
    if (input.actor === 'ai' && old?.human_locked) {
      db.prepare(`UPDATE graph_entities SET conflict_pending=1 WHERE projectId=? AND entityId=? AND version=?`)
        .run(projectId, id, old.version)
      return null
    }
    const { validFrom, validTo, version } = revision(input, now, old)
    check(!old || old.kind === input.kind)
    db.prepare(`INSERT INTO graph_entities(projectId,entityId,version,kind,name,description,status,evidence_refs,
      human_locked,valid_from,recorded_at,valid_to) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(projectId, id, version, required(input.kind), required(input.name),
        input.description === undefined ? '' : required(input.description), input.status, refs(input.evidenceRefs),
        Number(input.humanLocked ?? old?.human_locked ?? false), validFrom, now, validTo)
    const row = supersede(db, 'graph_entities', projectId, id, version)
    if (old?.status === 'confirmed' && input.status === 'confirmed' && input.kind === 'rule') {
      propagate(db, projectId, id, version, validFrom, now)
    }
    return { ...row, entityId: id, version, evidence_refs: input.evidenceRefs }
  })
}

export function saveEdge(db: DB, projectId: string, input: Edge, now = Date.now()) {
  fields(input, [...changes, 'edgeId', 'fromEntityId', 'toEntityId', 'itemId', 'relation'])
  return transaction(db, () => {
    authorize(db, projectId, input)
    check(input.humanLocked === undefined)
    const { fromEntityId, toEntityId, itemId, edgeId } = input
    check((toEntityId === undefined) !== (itemId === undefined) && fromEntityId !== toEntityId)
    latest(db, 'graph_entities', projectId, fromEntityId)
    if (itemId !== undefined) item(db, projectId, itemId)
    else latest(db, 'graph_entities', projectId, required(toEntityId))
    const id = edgeId === undefined ? randomUUID() : required(edgeId)
    const old = edgeId === undefined ? undefined : latest(db, 'graph_edges', projectId, id)
    const { validFrom, validTo, version } = revision(input, now, old)
    db.prepare(`INSERT INTO graph_edges(projectId,edgeId,version,fromEntityId,toEntityId,itemId,relation,
      status,evidence_refs,valid_from,recorded_at,valid_to) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(projectId, id, version, fromEntityId, toEntityId ?? null, itemId ?? null, required(input.relation),
        input.status, refs(input.evidenceRefs), validFrom, now, validTo)
    const row = supersede(db, 'graph_edges', projectId, id, version)
    return { ...row, edgeId: id, version, evidence_refs: input.evidenceRefs }
  })
}

export function impacts(db: DB, projectId: string) {
  return db.prepare('SELECT * FROM change_impact_links WHERE projectId=?').all(project(db, projectId))
}
