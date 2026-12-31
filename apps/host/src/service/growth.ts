import { notify } from './events.ts'
import { createHash, randomUUID } from 'node:crypto'
import { type DB, bot, membership, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, required } from '../errors.ts'

type Draft = { projectId: string, title: string, abstractDraft: string, triggerTags?: string[] }
type Review = { projectId: string, actor: 'human' | 'ai', decision: 'approve' | 'reject' }
type Patch = { assetId: string, actor: 'human' | 'ai', humanLocked?: boolean,
  action?: 'pause' | 'resume' | 'archive' | 'revoke' }

export function normalized(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{Cf}]/gu, '')
}

// Only recognize structured identifiers. Never copy sensitive matches into diagnostics.
function scan(db: DB, projectId: string, parts: string[]) {
  const text = normalized(parts.join('\n'))
  const names = db.prepare(`SELECT name, 'project' AS category FROM projects WHERE projectId=?
    UNION SELECT name, CASE WHEN kind='stakeholder' THEN 'stakeholder' ELSE 'entity' END
      FROM graph_entities WHERE projectId=?`).all(projectId, projectId)
  const found = new Set<string>()
  for (const row of names) if (text.includes(normalized(String(row.name)))) found.add(String(row.category))
  if (/[^\s@]@[^\s@]+\.[^\s@]+/u.test(text)) found.add('email')
  const compact = text.replace(/[-.()‐‑–—]/gu, '')
  if (/1[3-9]\d{9}/u.test(compact)) found.add('phone')
  if (/\d{8}/u.test(compact)) found.add('long_id')
  if (/[a-z]{2,12}[-_‐‑–—](?=[a-z0-9]*\d)[a-z0-9]{2,}/u.test(text)) found.add('order')
  return [...found]
}

function fingerprint(text: string) {
  const key = normalized(text).replace(/\p{P}/gu, '')
  return createHash('sha256').update(required(key)).digest('hex')
}

function checkBlacklist(db: DB, botId: string, digest: string) {
  const hit = db.prepare(`SELECT 1 FROM bot_growth_proposals p LEFT JOIN bot_growth_assets a USING(botId,proposalId)
    WHERE p.botId=? AND p.fingerprint=? AND (p.review_status='rejected_blocked' OR a.status='revoked')`)
    .get(botId, digest)
  if (hit) throw new HostError('GROWTH_BLOCKED', '这条经验已被驳回或撤销。', 409)
}

function tags(values: string[] = []) {
  check(Array.isArray(values))
  return [...new Set(values.map(value => required(value).trim()))]
}

function proposal(row: Record<string, unknown>) {
  return { ...row, proposalId: String(row.proposalId), sanitization_status: String(row.sanitization_status),
    trigger_tags: JSON.parse(String(row.trigger_tags)) as string[],
    detected_secrets: JSON.parse(String(row.detected_secrets)) as string[] }
}

export function proposals(db: DB, botId: string, projectId: string) {
  membership(db, projectId, botId)
  return db.prepare('SELECT * FROM bot_growth_proposals WHERE projectId=? AND botId=? ORDER BY rowid DESC')
    .all(projectId, botId).map(proposal)
}

export function proposeGrowth(db: DB, botId: string, input: Draft) {
  fields(input, ['projectId', 'title', 'abstractDraft', 'triggerTags'])
  const { projectId, abstractDraft, title } = input
  return transaction(db, () => {
    membership(db, projectId, botId)
    const digest = fingerprint(required(abstractDraft))
    checkBlacklist(db, botId, digest)
    const triggerTags = tags(input.triggerTags)
    const detected = scan(db, projectId, [required(title), abstractDraft, ...triggerTags])
    const id = randomUUID()
    db.prepare(`INSERT INTO bot_growth_proposals(proposalId,projectId,botId,title,trigger_tags,abstract_draft,
      fingerprint,sanitization_status,detected_secrets,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .run(id, projectId, botId, title, JSON.stringify(triggerTags), abstractDraft, digest,
        detected.length ? 'blocked' : 'passed', JSON.stringify(detected), Date.now())
    notify(db, { type: 'home.updated', projectId })
    return proposal(db.prepare('SELECT * FROM bot_growth_proposals WHERE proposalId=?').get(id)!)
  })
}

const assetColumns = 'assetId,botId,scope,title,content,trigger_tags,human_locked,status'
function asset(row: Record<string, unknown>) {
  return { ...row, assetId: String(row.assetId), content: String(row.content), scope: String(row.scope),
    trigger_tags: JSON.parse(String(row.trigger_tags)) as string[] }
}

export function reviewGrowth(db: DB, proposalId: string, input: Review) {
  fields(input, ['projectId', 'actor', 'decision'])
  const { projectId, actor, decision } = input
  if (actor !== 'human') denied()
  check(decision === 'approve' || decision === 'reject')
  const result = transaction(db, () => {
    const row = db.prepare('SELECT * FROM bot_growth_proposals WHERE projectId=? AND proposalId=?')
      .get(required(projectId), required(proposalId)) ?? denied()
    const botId = String(row.botId)
    membership(db, projectId, botId)
    if (row.review_status !== 'pending') throw new HostError('REVIEWED', '这条经验已经过审阅。', 409)
    if (decision === 'approve') {
      checkBlacklist(db, botId, String(row.fingerprint))
      const detected = scan(db, projectId, [String(row.title), String(row.abstract_draft), ...proposal(row).trigger_tags])
      if (row.sanitization_status === 'blocked' || detected.length) {
        if (detected.length) {
          db.prepare(`UPDATE bot_growth_proposals SET sanitization_status='blocked',
            detected_secrets=? WHERE proposalId=?`).run(JSON.stringify(detected), proposalId)
          notify(db, { type: 'home.updated', projectId })
        }
        return null
      }
    }
    notify(db, { type: 'home.updated', projectId })
    const review_status = decision === 'approve' ? 'approved' : 'rejected_blocked'
    db.prepare('UPDATE bot_growth_proposals SET review_status=?,reviewed_at=? WHERE proposalId=?')
      .run(review_status, Date.now(), proposalId)
    if (decision === 'reject') return { proposalId, review_status }
    const id = randomUUID()
    db.prepare('INSERT INTO bot_growth_assets(assetId,botId,proposalId,title,content,trigger_tags) VALUES(?,?,?,?,?,?)')
      .run(id, botId, proposalId, row.title, row.abstract_draft, row.trigger_tags)
    return asset(db.prepare('SELECT ' + assetColumns + ' FROM bot_growth_assets WHERE assetId=?').get(id)!)
  })
  if (!result) throw new HostError('UNSANITIZED', '仍有敏感信息，请脱敏后重新提交。', 409)
  return result
}

export function patchGrowth(db: DB, botId: string, input: Patch) {
  fields(input, ['assetId', 'actor', 'action', 'humanLocked'])
  const { assetId, actor, action, humanLocked } = input
  check(actor === 'human' || actor === 'ai')
  check(humanLocked === undefined || typeof humanLocked === 'boolean')
  const states = { pause: 'paused', resume: 'active', archive: 'archived', revoke: 'revoked' }
  check(action === undefined ? humanLocked !== undefined : Object.hasOwn(states, required(action)))
  return transaction(db, () => {
    const read = db.prepare('SELECT ' + assetColumns + ' FROM bot_growth_assets WHERE botId=? AND assetId=?')
    const row = read.get(required(botId), required(assetId)) ?? denied()
    if (actor === 'ai' && (row.human_locked || humanLocked !== undefined || action === 'revoke')) denied()
    if (row.status === 'revoked') throw new HostError('REVOKED', '这条经验已撤销。', 409)
    db.prepare('UPDATE bot_growth_assets SET status=?,human_locked=? WHERE botId=? AND assetId=?')
      .run(action ? states[action] : row.status, Number(humanLocked ?? row.human_locked), botId, assetId)
    return asset(read.get(botId, assetId)!)
  })
}

export function growthAssets(db: DB, botId: string, triggerTags: string[] = [], topK = 10) {
  bot(db, botId)
  check(Number.isSafeInteger(topK) && topK > 0 && topK <= 100)
  const terms = tags(triggerTags)
  return db.prepare(`SELECT ${assetColumns}, (SELECT count(*) FROM json_each(trigger_tags)
      WHERE value IN (SELECT value FROM json_each(?))) AS matches
    FROM bot_growth_assets WHERE botId=? AND status='active' AND matches>=?
    ORDER BY matches DESC,rowid DESC LIMIT ?`).all(JSON.stringify(terms), botId, Number(terms.length > 0), topK).map(asset)
}
