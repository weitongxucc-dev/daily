import { randomUUID } from 'node:crypto'
import { type DB, bot, membership, project, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, publicText, redact, required, sanitizedText } from '../errors.ts'
import type { Host } from './host.ts'
import { confirmedFacts } from './context.ts'

const sections = ['background','facts','problem','causes','goals','options','consensus','disputes',
  'risks','validation','metrics','recommendation']
const verdicts = ['counter_evidence','insufficient_evidence','alternative_exists','no_material_objection']
type Team = { participantBotIds?: string[], authorBotId?: string }
type Start = Team & { scope: 'project' | 'free', projectId?: string | null, title?: string, message?: string }
type Scoped = { projectId: string }

function authorize(db: DB, projectId: string | null, botId: string) {
  if (!bot(db, botId).active) denied()
  if (projectId !== null) membership(db, projectId, botId)
  return botId
}

function revision(db: DB, projectId: string) {
  return Number(db.prepare('SELECT rev FROM confirmed_revisions WHERE projectId=?').get(projectId)?.rev ?? 0)
}

function read(db: DB, id: string, projectId: string | null) {
  return db.prepare(`SELECT c.*,d.authorBotId,d.version,d.lastSyncedFactRev,d.pending_independent_review,d.frozenAt
    FROM conversations c LEFT JOIN proposal_drafts d USING(conversationId)
    WHERE conversationId=? AND projectId IS ?`).get(required(id), projectId) ?? denied()
}

function editable(db: DB, id: string, projectId: string) {
  const row = read(db, id, required(projectId))
  if (row.frozenAt !== null) throw new HostError('FROZEN', '立项基线已冻结，无法再修改。', 409)
  return row
}

function participants(db: DB, id: string) {
  return db.prepare('SELECT botId FROM conversation_participants WHERE conversationId=?').all(id)
    .map(r => String(r.botId))
}

function team(db: DB, id: string, projectId: string | null, input: Team) {
  const { participantBotIds = [], authorBotId = 'fdeer' } = input
  check(Array.isArray(participantBotIds))
  const members = new Set([...participants(db, id), ...participantBotIds, authorBotId])
  if (projectId) members.add('fdeer')
  const add = db.prepare('INSERT INTO conversation_participants VALUES(?,?) ON CONFLICT DO NOTHING')
  for (const member of members) add.run(id, authorize(db, projectId, required(member)))
  if (!projectId) return
  db.prepare('INSERT INTO proposal_drafts(conversationId,authorBotId,lastSyncedFactRev) VALUES(?,?,?)')
    .run(id, authorBotId, revision(db, projectId))
  const insert = db.prepare('INSERT INTO proposal_draft_blocks(conversationId,section) VALUES(?,?)')
  for (const section of sections) insert.run(id, section)
}

function blocks(db: DB, id: string) {
  return db.prepare('SELECT section,content,human_locked FROM proposal_draft_blocks WHERE conversationId=? ORDER BY rowid')
    .all(id)
}

function detail(db: DB, id: string, projectId: string | null) {
  const row = read(db, id, projectId)
  const messages = db.prepare('SELECT * FROM conversation_messages WHERE conversationId=? ORDER BY rowid').all(id)
  const chat = { ...row, conversationId: id, participantBotIds: participants(db, id), messages }
  if (!projectId) return chat
  const factRev = revision(db, projectId)
  return { ...chat, blocks: blocks(db, id), factRev, factDeltaPending: factRev > Number(row.lastSyncedFactRev),
    conflicts: db.prepare('SELECT * FROM proposal_conflicts WHERE conversationId=?').all(id),
    dissents: db.prepare('SELECT * FROM dissent_resolutions WHERE conversationId=? ORDER BY rowid').all(id),
    reviews: db.prepare('SELECT * FROM proposal_reviews WHERE conversationId=?').all(id) }
}

export function conversations(db: DB, projectId: string | null, id?: string) {
  return transaction(db, () => {
    if (projectId !== null) project(db, projectId)
    if (id !== undefined) return detail(db, id, projectId)
    return db.prepare('SELECT conversationId FROM conversations WHERE projectId IS ? ORDER BY rowid').all(projectId)
      .map(row => detail(db, String(row.conversationId), projectId))
  }, 'read')
}

function append(db: DB, id: string, content: string, botId?: string) {
  db.prepare('INSERT INTO conversation_messages VALUES(?,?,?,?,?)')
    .run(randomUUID(), id, botId ?? null, publicText(content), Date.now())
}

export function openConversation(db: DB, input: Start) {
  fields(input, ['scope','projectId','title','message','participantBotIds','authorBotId'])
  const { scope, projectId = null, title, message } = input
  check(scope === 'free' ? projectId === null : scope === 'project' && projectId !== null)
  if (scope === 'free' && message === undefined) return { conversationId: null, scope, projectId }
  return transaction(db, () => {
    if (projectId !== null) project(db, projectId)
    const id = randomUUID()
    db.prepare('INSERT INTO conversations(conversationId,projectId,scope,title,createdAt) VALUES(?,?,?,?,?)')
      .run(id, projectId, scope, publicText(title ?? message), Date.now())
    team(db, id, projectId, input)
    if (message !== undefined) append(db, id, message)
    return detail(db, id, projectId)
  })
}

export function postMessage(db: DB, id: string, input: { projectId: string | null, content: string, botId?: string }) {
  fields(input, ['projectId','content','botId'])
  const { projectId, content, botId } = input
  return transaction(db, () => {
    read(db, id, projectId === null ? null : required(projectId))
    if (botId !== undefined && !participants(db, id).includes(authorize(db, projectId, botId))) denied()
    append(db, id, content, botId)
    return detail(db, id, projectId)
  })
}

function promotable(db: DB, id: string, projectId: string) {
  project(db, projectId)
  const row = read(db, id, null)
  if (db.prepare('SELECT 1 FROM conversation_tasks WHERE conversationId=?').get(id)) {
    throw new HostError('PROMOTED', '会话已转为任务。', 409)
  }
  return row
}

export function promoteDiscussion(db: DB, id: string, input: Scoped & Team) {
  fields(input, ['projectId','participantBotIds','authorBotId'])
  return transaction(db, () => {
    promotable(db, id, input.projectId)
    db.prepare("UPDATE conversations SET scope='project',projectId=? WHERE conversationId=?").run(input.projectId, id)
    team(db, id, input.projectId, input)
    return detail(db, id, input.projectId)
  })
}

export function promoteTask(host: Host, id: string, input: Scoped & { title?: string }) {
  fields(input, ['projectId','title'])
  const { db } = host
  return transaction(db, () => {
    const row = promotable(db, id, input.projectId)
    const task = host.createItem(input.projectId, publicText(input.title ?? row.title), 'self')
    db.prepare('INSERT INTO conversation_tasks VALUES(?,?)').run(id, task.itemId)
    return host.items(input.projectId, task.itemId)[0]
  })
}

export function updateDiscussion(db: DB, id: string, input: Scoped & { actor: string, status?: string,
  decisionNote?: string, factRev?: number }) {
  fields(input, ['projectId','actor','status','decisionNote','factRev'])
  const { projectId, actor, status, decisionNote, factRev } = input
  return transaction(db, () => {
    editable(db, id, projectId)
    check(actor === 'human')
    if (status !== undefined) {
      check(['exploring','debating','deferred','rejected'].includes(status))
      if (status === 'rejected' || status === 'deferred') required(decisionNote)
      db.prepare('UPDATE conversations SET status=?,decisionNote=? WHERE conversationId=?')
        .run(status, decisionNote === undefined ? null : publicText(decisionNote), id)
    } else check(decisionNote === undefined && factRev !== undefined)
    if (factRev !== undefined) {
      check(factRev === revision(db, projectId), '事实已更新，请重新核对。')
      db.prepare(`UPDATE proposal_drafts SET lastSyncedFactRev=?,pending_independent_review=1
        WHERE conversationId=? AND lastSyncedFactRev<>?`).run(factRev, id, factRev)
    }
    return detail(db, id, projectId)
  })
}

export function updateDraftBlock(db: DB, id: string, input: Scoped & {
  section: string, actor: string, botId?: string, content: string }) {
  fields(input, ['projectId','section','actor','botId','content'])
  const { projectId, section, actor, botId, content } = input
  const result = transaction(db, () => {
    const draft = editable(db, id, projectId)
    check(sections.includes(section))
    publicText(content)
    if (actor === 'ai') {
      const author = authorize(db, projectId, botId === undefined ? String(draft.authorBotId) : required(botId))
      if (author !== draft.authorBotId) denied()
      if (db.prepare('SELECT human_locked FROM proposal_draft_blocks WHERE conversationId=? AND section=?')
        .get(id, section)?.human_locked) {
        db.prepare('INSERT INTO proposal_conflicts(conversationId,section,botId,content,createdAt) VALUES(?,?,?,?,?)')
          .run(id, section, author, content, Date.now())
        return null
      }
    } else check(actor === 'human' && botId === undefined)
    db.prepare('UPDATE proposal_draft_blocks SET content=?,human_locked=? WHERE conversationId=? AND section=?')
      .run(content, Number(actor === 'human'), id, section)
    db.prepare('UPDATE proposal_drafts SET version=version+1,pending_independent_review=1 WHERE conversationId=?').run(id)
    return detail(db, id, projectId)
  })
  if (!result) throw new HostError('BLOCK_LOCKED', '此段已由你锁定，新建议已保留供核对。', 409)
  return result
}

function reviewer(db: DB, id: string, projectId: string, reviewerBotId: string) {
  const draft = editable(db, id, projectId)
  if (reviewerBotId === 'fdeer' || authorize(db, projectId, reviewerBotId) === draft.authorBotId) denied()
  return draft
}

// Isolated first pass. No conversation, previous verdicts or conflict proposals.
export function blindPacket(db: DB, id: string, projectId: string, reviewerBotId: string) {
  return transaction(db, () => {
    const draft = reviewer(db, id, projectId, reviewerBotId)
    const facts = confirmedFacts(db, projectId).map(({ blockId, content }) => ({ blockId, content: redact(String(content)) }))
    const packet = blocks(db, id).map(row => ({ ...row, content: redact(String(row.content)) }))
    return { facts, blocks: packet, version: draft.version, factRev: revision(db, projectId) }
  }, 'read')
}

export function submitBlindReview(db: DB, id: string, input: Scoped & {
  reviewerBotId: string, verdict: string, summary?: string, version: number, factRev: number }) {
  fields(input, ['projectId','reviewerBotId','verdict','summary','version','factRev'])
  const { projectId, reviewerBotId, verdict, summary, version, factRev } = input
  return transaction(db, () => {
    const draft = reviewer(db, id, projectId, reviewerBotId)
    check(verdicts.includes(verdict))
    if (version !== draft.version || factRev !== revision(db, projectId) || factRev !== draft.lastSyncedFactRev) {
      throw new HostError('STALE_REVIEW', '工作稿或事实已有变化，请先核对再审查。', 409)
    }
    const reviewId = randomUUID()
    const rationale = summary === undefined ? null : sanitizedText(summary)
    db.prepare('INSERT INTO proposal_reviews VALUES(?,?,?,?,?,?,?,?)')
      .run(reviewId, id, version, factRev, reviewerBotId, verdict, rationale, Date.now())
    if (verdict !== 'no_material_objection') {
      db.prepare(`INSERT INTO dissent_resolutions
        (dissentId,conversationId,draftId,draftVersion,reviewerBotId,verdict,rationale) VALUES(?,?,?,?,?,?,?)`)
        .run(reviewId, id, id, version, reviewerBotId, verdict, rationale)
    }
    db.prepare('UPDATE proposal_drafts SET pending_independent_review=0 WHERE conversationId=?').run(id)
    return detail(db, id, projectId)
  })
}

export function resolveDissent(db: DB, id: string, dissentId: string, input: Scoped & {
  actor: string, resolution: string, note: string }) {
  fields(input, ['projectId','actor','resolution','note'])
  const { projectId, actor, resolution, note } = input
  return transaction(db, () => {
    if (actor !== 'human') denied()
    const draft = editable(db, id, projectId)
    check(['adopt_dissent','keep_with_rationale','defer_evidence'].includes(resolution))
    const row = db.prepare('SELECT * FROM dissent_resolutions WHERE conversationId=? AND dissentId=?')
      .get(id, required(dissentId)) ?? denied()
    if (row.draftVersion !== draft.version || row.status !== 'open') {
      throw new HostError('STALE_DISSENT', '工作稿已更新或分歧已处理，请刷新后核对。', 409)
    }
    db.prepare("UPDATE dissent_resolutions SET status='resolved',resolution=?,note=?,resolvedAt=? WHERE dissentId=?")
      .run(resolution, sanitizedText(note), Date.now(), dissentId)
    return detail(db, id, projectId)
  })
}

export function freezeDiscussion(db: DB, id: string, input: Scoped & { actor: string }) {
  fields(input, ['projectId','actor'])
  const { projectId } = input
  return transaction(db, () => {
    const draft = editable(db, id, projectId)
    if (input.actor !== 'human') denied()
    if (db.prepare("SELECT 1 FROM dissent_resolutions WHERE draftId=? AND draftVersion=? AND status='open'")
      .get(id, draft.version)) {
      throw new HostError('UNRESOLVED_DISSENT', '请先逐条处理本版工作稿的审查分歧。', 409)
    }
    if (draft.pending_independent_review || draft.lastSyncedFactRev !== revision(db, projectId)) {
      throw new HostError('REVIEW_REQUIRED', '请先核对最新事实，并完成独立审查。', 409)
    }
    const snapshot = blocks(db, id)
    check(snapshot.some(b => b.content), '请先填写立项工作稿。')
    db.prepare('UPDATE proposal_drafts SET frozenAt=?,baseline=? WHERE conversationId=?')
      .run(Date.now(), JSON.stringify(snapshot), id)
    db.prepare("UPDATE conversations SET status='approved' WHERE conversationId=?").run(id)
    return detail(db, id, projectId)
  })
}
