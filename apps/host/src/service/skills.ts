import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { type DB, project, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, publicText, redact, required } from '../errors.ts'
import { normalized } from './growth.ts'

type Scope = 'project' | 'personal' | 'imported' | 'system'
type Proposal = { scope: Scope, projectId?: string, content: string }
const summary = 'skillId,scope,projectId,name,description,status'

function nameOf(value: string) {
  check(/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,63}$/u.test(required(value)), '请使用简短的技能名称。')
  return publicText(value)
}

export function parseSkill(content: string, directoryName?: string) {
  const lines = required(content).replace(/^\uFEFF/, '').replaceAll('\r\n','\n').split('\n')
  check(lines.shift() === '---')
  const end = lines.indexOf('---')
  check(end > 0)
  const metadata = new Map<string,string>()
  for (const line of lines.slice(0,end)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    const i = line.indexOf(':')
    check(i > 0)
    const key = line.slice(0,i).trim()
    let value = line.slice(i + 1).trim()
    if (key !== 'name' && key !== 'description') continue
    check(!metadata.has(key))
    if (value.startsWith('"') || value.startsWith("'")) {
      check(value.length > 1 && value.endsWith(value[0]))
      value = value.slice(1,-1).trim()
    }
    metadata.set(key, value)
  }
  const name = nameOf(required(metadata.get('name')))
  if (directoryName !== undefined) check(nameOf(directoryName) === name, '技能名称与所选目录不一致。')
  const description = publicText(metadata.get('description'))
  const body = publicText(lines.slice(end + 1).join('\n').trim())
  check(description.length <= 256 && redact(description) === description && redact(body) === body)
  return { name, description, body }
}

function draft(db: DB, input: Proposal, directoryName?: string) {
  const { scope, projectId } = input
  check(['project','personal','imported','system'].includes(scope))
  if (scope === 'project') project(db, required(projectId))
  else check(projectId === undefined)
  const { name, description, body } = parseSkill(input.content, directoryName)
  if (scope !== 'project') {
    const text = normalized([name,description,body].join(' '))
    for (const row of db.prepare('SELECT name FROM projects UNION SELECT name FROM graph_entities').iterate()) {
      check(!text.includes(normalized(String(row.name))), '请移除客户信息后再保存。')
    }
  }
  return db.prepare(`INSERT INTO skills(skillId,scope,projectId,name,description,body)
    VALUES(?,?,?,?,?,?) RETURNING ${summary}`).get(randomUUID(), scope, projectId ?? null, name, description, body)!
}

export function proposeSkill(db: DB, input: Proposal) {
  fields(input, ['scope','projectId','content'])
  check(input.scope !== 'imported')
  return draft(db, input)
}

export function importSkill(db: DB, input: { confirmed: boolean, directory: string }) {
  fields(input, ['confirmed','directory'])
  if (input.confirmed !== true) denied()
  const dir = required(input.directory)
  check(isAbsolute(dir) && !dir.split(/[\\/]/).includes('..'))
  const name = nameOf(basename(dir))
  let content: string
  try {
    check(!lstatSync(dir).isSymbolicLink())
    const path = join(realpathSync(resolve(dir)), 'SKILL.md')
    const file = lstatSync(path)
    check(file.isFile() && file.size <= 1024 * 1024)
    content = readFileSync(path, 'utf8')
  } catch {
    throw new HostError('INVALID_SKILL', '无法读取所选技能，请检查内容和目录。')
  }
  return draft(db, { scope: 'imported', content }, name)
}

export function skillFeedback(db: DB, input: {
  projectId: string, messageId: string, rating: string, content: string }) {
  fields(input, ['projectId','messageId','rating','content'])
  const { projectId, messageId, rating, content } = input
  check(['👍','👎'].includes(rating))
  return transaction(db, () => {
    if (!db.prepare(`SELECT 1 FROM conversation_messages JOIN conversations USING(conversationId)
      WHERE projectId=? AND messageId=?`).get(required(projectId), required(messageId))) denied()
    const row = draft(db, { projectId, scope: 'project', content })
    db.prepare('INSERT INTO skill_feedback VALUES(?,?,?)').run(row.skillId, messageId, rating)
    return row
  })
}

export function reviewSkill(db: DB, id: string, input: { projectId?: string, actor: string, decision: string }) {
  fields(input, ['projectId','actor','decision'])
  if (input.actor !== 'human') denied()
  return transaction(db, () => {
    const row = db.prepare('SELECT * FROM skills WHERE skillId=? AND projectId IS ?')
      .get(required(id), input.projectId ?? null) ?? denied()
    const { decision } = input
    check(row.status === 'draft' ? ['approve','reject'].includes(decision) :
      (row.status === 'active' && decision === 'disable') || (row.status === 'disabled' && decision === 'enable'))
    if (decision === 'approve') {
      db.prepare(`UPDATE skills SET status='rejected' WHERE projectId IS ? AND scope=? AND name=?
        AND status IN ('active','disabled')`).run(row.projectId, row.scope, row.name)
    }
    const status = decision === 'reject' ? 'rejected' : decision === 'disable' ? 'disabled' : 'active'
    return db.prepare('UPDATE skills SET status=? WHERE skillId=? RETURNING ' + summary).get(status, id)
  })
}

export function skills(db: DB, projectId?: string, id?: string) {
  if (projectId !== undefined) project(db, projectId)
  if (id !== undefined) return db.prepare('SELECT * FROM skills WHERE skillId=? AND projectId IS ?')
    .get(required(id), projectId ?? null) ?? denied()
  return db.prepare('SELECT ' + summary + ' FROM skills WHERE projectId IS ? OR projectId IS NULL')
    .all(projectId ?? null)
}

// Rank before filtering. A disabled winner reserves its name even if a lower layer is enabled.
const winners = `SELECT skillId,name,description FROM (
    SELECT skillId,name,description,status,row_number() OVER (PARTITION BY name ORDER BY
      CASE scope WHEN 'project' THEN 1 WHEN 'personal' THEN 2 WHEN 'imported' THEN 3 ELSE 4 END) AS priority
    FROM skills WHERE (projectId IS NULL OR projectId=?) AND status IN ('active','disabled')
  ) WHERE priority=1 AND status='active'`

export function skillIndex(db: DB, projectId: string) {
  return db.prepare(`SELECT name, description FROM (${winners}) ORDER BY name`).all(project(db, projectId))
}

export function loadSkill(db: DB, projectId: string, name: string) {
  return db.prepare(`SELECT s.name,s.description,s.body FROM skills s JOIN (${winners}) USING(skillId)
    WHERE s.name=?`).get(project(db, projectId), nameOf(name)) ?? denied()
}
