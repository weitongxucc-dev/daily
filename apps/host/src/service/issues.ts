import { randomUUID } from 'node:crypto'
import { type DB, project, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, required, sanitizedText } from '../errors.ts'

function evidence(value: unknown) {
  check(Array.isArray(value))
  return value.map(ref => sanitizedText(ref).trim())
}

function issue(row: Record<string, unknown>) {
  return { ...row, problemId: row.issueId, status: String(row.status), evidenceRefs: JSON.parse(String(row.evidenceRefs)) }
}

export function problems(db: DB, projectId: string) {
  return db.prepare('SELECT * FROM project_issues WHERE projectId=? ORDER BY rowid').all(project(db, projectId)).map(issue)
}

export function problem(db: DB, projectId: string, id: string) {
  return issue(db.prepare('SELECT * FROM project_issues WHERE projectId=? AND issueId=?')
    .get(required(projectId), required(id)) ?? denied())
}

export function createProblem(db: DB, projectId: string, input: {
  sourceKey: string, title: string, evidenceRefs?: string[] }) {
  fields(input, ['sourceKey','title','evidenceRefs'])
  const { evidenceRefs = [] } = input
  const source = sanitizedText(input.sourceKey).trim()
  const title = sanitizedText(input.title)
  const refs = evidence(evidenceRefs)
  return transaction(db, () => {
    const id = randomUUID()
    if (db.prepare('SELECT 1 FROM project_issues WHERE projectId=? AND sourceKey=?').get(project(db, projectId), source)) {
      throw new HostError('DUPLICATE_PROBLEM', '这条来源已立为项目问题。', 409)
    }
    db.prepare("INSERT INTO project_issues VALUES(?,?,?,?,?,'draft',?)")
      .run(id, projectId, source, title, JSON.stringify(refs), Date.now())
    return problem(db, projectId, id)
  })
}

export function confirmProblem(db: DB, projectId: string, id: string, input: { evidenceRefs?: string[] }) {
  fields(input, ['evidenceRefs'])
  return transaction(db, () => {
    const current = problem(db, projectId, id)
    if (current.status !== 'draft') throw new HostError('ALREADY_CONFIRMED', '问题已经确认。', 409)
    const refs = evidence(input.evidenceRefs === undefined ? current.evidenceRefs : input.evidenceRefs)
    check(refs.length > 0, '请补充至少一条证据来源。')
    db.prepare("UPDATE project_issues SET evidenceRefs=?,status='confirmed' WHERE projectId=? AND issueId=?")
      .run(JSON.stringify(refs), projectId, id)
    return problem(db, projectId, id)
  })
}

export function scopes(db: DB, projectId: string, id: string) {
  problem(db, projectId, id)
  const rows = db.prepare('SELECT * FROM acceptance_scopes WHERE projectId=? AND issueId=? ORDER BY revision')
    .all(projectId, id)
  return rows.map((row, index) => ({
    ...row, version: 'S-' + String(row.revision).padStart(2, '0'),
    status: index === rows.length - 1 ? 'active' : 'superseded', criteria: JSON.parse(String(row.criteria))
  }))
}

export function createScope(db: DB, projectId: string, id: string, input: { criteria: unknown[] }) {
  fields(input, ['criteria'])
  return transaction(db, () => {
    if (problem(db, projectId, id).status !== 'confirmed') {
      throw new HostError('UNCONFIRMED_PROBLEM', '请先确认项目问题。', 409)
    }
    check(Array.isArray(input.criteria) && input.criteria.length)
    const keys = new Set<string>()
    const criteria = input.criteria.map(entry => {
      fields(entry, ['acId','description','sampleRef'])
      const acId = sanitizedText(entry.acId).trim()
      check(!keys.has(acId))
      keys.add(acId)
      return { acId, description: sanitizedText(entry.description), sampleRef: sanitizedText(entry.sampleRef) }
    })
    db.prepare(`INSERT INTO acceptance_scopes SELECT ?,?,?,coalesce(max(revision),0)+1,?,?
      FROM acceptance_scopes WHERE projectId=? AND issueId=?`)
      .run(randomUUID(), projectId, id, JSON.stringify(criteria), Date.now(), projectId, id)
    return scopes(db, projectId, id).at(-1)!
  })
}
