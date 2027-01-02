import { sensitiveAnchor } from './documents.ts'
import { type DB, project } from '../db/index.ts'
import { check, fields, HostError, publicText, redact, required } from '../errors.ts'

type Query = { q: string, scope?: string, projectId?: string }

// Match stable keys, then resolve scope and anchors from the current source, never from cached metadata.
const sources = [
  ['fact_overview_blocks', 'fact_overview_blocks b', 'b.blockId', 'b.projectId', 'b.blockId', 'b.section'],
  ['utterances', 'utterances u JOIN meetings m USING(meetingId)', 'u.utteranceId', 'm.projectId',
    'u.utteranceId', "m.meetingId || '#' || u.startMs"],
  ['conversation_messages', 'conversation_messages a JOIN conversations c USING(conversationId)',
    'a.messageId', 'c.projectId', 'a.messageId', 'c.conversationId'],
  ['document_chunks', 'document_chunks k JOIN documents d USING(documentId)',
    'k.chunkId', 'd.projectId', 'd.documentId', 'k.anchor']
]

export function search(db: DB, input: Query) {
  fields(input, ['q','scope','projectId'])
  const { q, scope = 'all', projectId } = input
  required(q, '请输入要查找的内容。')
  check(['all','project','personal'].includes(scope))
  if (projectId !== undefined) {
    project(db, projectId)
    if (scope === 'personal') return []
  }
  const short = [...q].length < 3
  const term = short ? q : '"' + q.replaceAll('"', '""') + '"'
  const tables = scope === 'personal' ? sources.filter(([name]) => name === 'document_chunks') : sources
  const branches = tables.map(([name, from, key, parent, record, anchor]) =>
    `SELECT e.source sourceType,${parent} projectId,${record} recordId,${anchor} anchor,e.content body
       FROM ${from} JOIN hits e ON ${key}=e.key WHERE e.source='${name}'`)
  if (scope !== 'personal') branches.push(`SELECT 'work_items',w.projectId,w.itemId,'title',w.title
    FROM work_items_fts JOIN work_items w USING(projectId,itemId)
    WHERE ${short ? 'instr(lower(w.title),lower($term))>0' : 'work_items_fts MATCH $term'}`)
  const fence = projectId !== undefined ? 'projectId=$projectId' : scope === 'project' ? 'projectId IS NOT NULL'
    : scope === 'personal' ? 'projectId IS NULL' : '1'
  const rows = db.prepare(`WITH hits AS (
    SELECT e.* FROM search_entries e ${short ? 'WHERE instr(lower(e.content),lower($term))>0' :
      'JOIN workspace_fts ON workspace_fts.rowid=e.entryId WHERE workspace_fts MATCH $term'}
    ) SELECT * FROM (${branches.join(' UNION ALL ')}) WHERE ${fence}`)
    .iterate(projectId !== undefined ? { $term: term, $projectId: projectId } : { $term: term })
  const results = []
  for (const { body, ...hit } of rows) {
    if (hit.sourceType === 'document_chunks' && sensitiveAnchor(hit.anchor)) continue
    // Older work items, facts and utterances can predate publicText. Validate before truncating.
    try {
      const text = publicText(body)
      if (redact(text) !== text) continue
      const start = Math.max(0, text.toLowerCase().indexOf(q.toLowerCase()) - 40)
      results.push({ ...hit, snippet: text.slice(start, start + Math.max(160, q.length + 80)) })
    } catch (error) {
      if (!(error instanceof HostError) || error.code !== 'INVALID_INPUT') throw error
    }
  }
  return results
}
