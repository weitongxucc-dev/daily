import { randomUUID } from 'node:crypto'
import { type DB, project, transaction } from '../db/index.ts'
import { check, denied, fields, publicText, redact, required, sensitiveKey } from '../errors.ts'
import { normalized } from './growth.ts'
import { manualLabel, parseFile } from './parser.ts'

type Location = { scope: 'personal' | 'project', projectId?: string | null }
type Input = Location & { title?: string, filename?: string, content?: string | Uint8Array, fileBase64?: string }
const columns = 'documentId,projectId,scope,title,parseStatus,outboundAllowed,createdAt'

function location(db: DB, input: Location) {
  if (input.scope === 'project') return project(db, required(input.projectId))
  check(input.scope === 'personal' && input.projectId == null)
  return null
}

function metadata(row: Record<string,unknown>) {
  return { ...row, outboundAllowed: Boolean(row.outboundAllowed),
    label: row.parseStatus === 'parsed' ? '已解析' : manualLabel }
}

// Also guard chunks indexed by older versions at every read boundary.
export function sensitiveAnchor(anchor: unknown) {
  const pointer = String(anchor).normalize('NFKC').replace(/\p{Cf}/gu, '')
  return pointer.startsWith('#/') && pointer.slice(2).split('/').some(sensitiveKey)
}

function read(db: DB, projectId: string | null, id: string) {
  const row = db.prepare('SELECT ' + columns + ' FROM documents WHERE projectId IS ? AND documentId=?')
    .get(projectId, required(id)) ?? denied()
  const chunks = db.prepare('SELECT anchor,content FROM document_chunks WHERE documentId=? ORDER BY chunkId').all(id)
  return { ...metadata(row), documentId: id,
    chunks: chunks.map(({ anchor, content }) => ({ anchor, content: sensitiveAnchor(anchor) ? '【已隐藏】' : redact(String(content)) })) }
}

export function documents(db: DB, input: Location, id?: string) {
  fields(input, ['projectId','scope'])
  const projectId = location(db, input)
  if (id !== undefined) return read(db, projectId, id)
  return db.prepare('SELECT ' + columns + ' FROM documents WHERE projectId IS ? ORDER BY rowid')
    .all(projectId).map(metadata)
}

function original(input: Input) {
  if (input.fileBase64 !== undefined) {
    check(input.content === undefined && input.filename !== undefined)
    const bytes = Buffer.from(required(input.fileBase64), 'base64')
    check(bytes.toString('base64') === input.fileBase64)
    return bytes
  }
  if (input.content instanceof Uint8Array) {
    required(input.filename)
    return input.content
  }
  check(typeof input.content === 'string')
  return Buffer.from(input.content)
}

function save(db: DB, input: Input) {
  const projectId = location(db, input)
  const title = publicText(input.title ?? input.filename)
  check(redact(title) === title)
  const filename = input.filename === undefined ? 'note.txt' : publicText(input.filename)
  check(!/[\\/]/.test(filename))
  const bytes = original(input)
  const { parseStatus, chunks } = parseFile(filename, bytes)
  const id = randomUUID()
  db.prepare(`INSERT INTO documents(documentId,projectId,scope,title,original,parseStatus,createdAt)
    VALUES(?,?,?,?,?,?,?)`).run(id, projectId, input.scope, title, bytes, parseStatus, Date.now())
  const insert = db.prepare('INSERT INTO document_chunks(documentId,anchor,content) VALUES(?,?,?)')
  let privateKey = false
  for (const { anchor, content } of chunks) {
    check(!/^\s*at .+:\d+:\d+/im.test(content))
    // Preserve the original privately. Individual key fragments and JSON values lose their
    // identifying context when sliced, so keep them out of both the chunk and search tables.
    if (/-----BEGIN .*PRIVATE KEY/i.test(content)) privateKey = true
    const sensitive = privateKey || sensitiveAnchor(anchor)
    insert.run(id, publicText(anchor), sensitive ? '【已隐藏】' : required(content))
    if (/-----END .*PRIVATE KEY/i.test(content)) privateKey = false
  }
  return read(db, projectId, id)
}

export function createDocument(db: DB, input: Input) {
  fields(input, ['scope','projectId','title','filename','content','fileBase64'])
  return transaction(db, () => save(db, input))
}

export function copySanitizedExcerptToProject(db: DB, id: string, input: { projectId: string, excerpt: string }) {
  fields(input, ['projectId','excerpt'])
  return transaction(db, () => {
    const projectId = project(db, input.projectId)
    const excerpt = publicText(input.excerpt)
    check(redact(excerpt) === excerpt)
    const source = db.prepare(`SELECT anchor,content FROM documents JOIN document_chunks USING(documentId)
      WHERE scope='personal' AND projectId IS NULL AND documentId=? AND instr(content,?)>0`)
    let visible = false
    for (const row of source.iterate(required(id), excerpt)) {
      if (!sensitiveAnchor(row.anchor) && redact(String(row.content)).includes(excerpt)) { visible = true; break }
    }
    if (!visible) denied()
    // Match identifiers locally. No source title, neighboring text or entity names leave this check.
    const text = normalized(excerpt)
    publicText(excerpt.normalize('NFKC').replace(/\p{Cf}/gu, ''))
    for (const { name } of db.prepare('SELECT name FROM projects UNION SELECT name FROM graph_entities').iterate()) {
      check(!text.includes(normalized(String(name))), '选段含有客户信息，请先脱敏。')
    }
    return save(db, { scope: 'project', projectId, title: '脱敏摘录', content: excerpt })
  })
}
