import { type DB, bot, membership, transaction } from '../db/index.ts'
import { check, denied, fields, publicText, required } from '../errors.ts'
import { confirmedFacts, evidence } from './context.ts'
import { type Model, runStructuredPrompt } from '../harness/llm-caller.ts'
import { snapshotGraph } from './graph.ts'
import { meeting, type Scope } from './meeting.ts'

type Request = Scope & { botId: string, mention?: string }
type Finding = { utteranceId: string, kind: 'risk' | 'reply' | 'action' | 'dispute' | 'consensus' | 'open_question',
  text: string, evidenceId?: string }
type Batch = ReturnType<typeof prepare>
export type Reviewer = (batch: NonNullable<Batch>) => Finding[] | Promise<Finding[]>

const kinds = ['risk','reply','action','dispute','consensus','open_question']
export function createModelReviewer(model?: Model): Reviewer | undefined {
  if (!model || ('id' in model && model.id === 'scripted')) return
  return batch => runStructuredPrompt(model,
    '根据会议原话研判，格式 {"suggestions":[{"utteranceId":"原话编号","kind":"risk","text":"建议","evidenceId":"证据编号"}]}。' +
    '无建议返回空数组。kind 仅限 ' + kinds.join(',') + '。仅点名时可回复。风险必须引用事实或图谱编号，其他建议可省略证据。' +
    evidence(batch), value => {
      fields(value, ['suggestions'])
      check(Array.isArray(value.suggestions) && value.suggestions.length <= 100)
      return value.suggestions.map((row: unknown) => {
        fields(row, ['utteranceId','kind','text','evidenceId'])
        const kind = required(row.kind) as Finding['kind']
        check(kinds.includes(kind))
        const finding: Finding = { utteranceId: required(row.utteranceId), text: publicText(row.text), kind }
        if (kind === 'risk' || row.evidenceId !== undefined) finding.evidenceId = required(row.evidenceId)
        return finding
      })
    })
}

function authorize(db: DB, projectId: string | null, botId: string) {
  if (!bot(db, botId).active) denied()
  if (projectId !== null) membership(db, projectId, botId)
}

function prepare(db: DB, id: string, input: Request) {
  const { projectId, botId, mention } = input
  const { mode } = meeting(db, id, projectId)
  authorize(db, projectId, botId)
  // Mentions are explicit composer tokens, never inferred from speech or free text.
  if (mention !== undefined) check(mention === '@' + botId)
  if (mode === 'mention_only' && !mention) return
  const ready = db.prepare(`SELECT utteranceId,startMs,endMs,speakerId,speakerLabel,text
    FROM utterances WHERE meetingId=? AND status='final'
      AND (? OR NOT EXISTS(SELECT 1 FROM json_each(reviewed_by) WHERE value=?))
    ORDER BY startMs,rowid`).all(id, Number(Boolean(mention)), botId)
  if (!ready.length) return
  const start = Number(ready[0].startMs)
  const utterances = mention ? ready : ready.filter(u => Number(u.startMs) < start + 60_000)
  const speakers = new Set(utterances.map(u => u.speakerId ?? u.speakerLabel))
  if (!mention && speakers.size < 2 && !ready.some(u => Number(u.endMs) >= start + 45_000)) return
  const facts = projectId === null ? [] : confirmedFacts(db, projectId)
  const graph = projectId === null ? { entities: [], edges: [] } : snapshotGraph(db, projectId, {}, true)
  return { meetingId: id, projectId, botId, mention, mode, utterances, facts, ...graph }
}

// Review outside the SQLite transaction. Recheck authorization and the exact batch before publishing.
export async function reviewBatch(db: DB, id: string, input: Request, reviewer?: Reviewer) {
  fields(input, ['projectId','botId','mention'])
  const batch = transaction(db, () => prepare(db, id, input), 'read')
  if (!batch) return { suggestions: [] }
  if (!reviewer) return { suggestions: [], unavailable: true }
  const snapshot = JSON.stringify(batch)
  const results = await reviewer(structuredClone(batch))
  check(Array.isArray(results))
  return transaction(db, () => {
    const current = prepare(db, id, input)
    // New speech can arrive while the reviewer is working. Leave it for the next window.
    const ids = new Set(batch.utterances.map(u => u.utteranceId))
    if (current) current.utterances = current.utterances.filter(u => ids.has(u.utteranceId))
    check(snapshot === JSON.stringify(current), '会议内容已更新，请重新核对。')
    const evidence = new Set([...batch.facts.map(f => f.blockId), ...batch.entities.map(e => e.entityId),
      ...batch.edges.map(e => e.edgeId)])
    const suggestions = results.map(result => {
      fields(result, ['utteranceId','kind','text','evidenceId'])
      const line = batch.utterances.find(u => u.utteranceId === result.utteranceId)
      check(line && kinds.includes(result.kind))
      if (result.kind === 'reply') check(batch.mention)
      if (result.kind === 'risk' || result.evidenceId !== undefined) check(evidence.has(required(result.evidenceId)))
      return { ...result, text: required(result.text), status: 'draft', startMs: line.startMs }
    })
    if (!batch.mention) {
      const mark = db.prepare(`UPDATE utterances SET reviewed_by=json_insert(reviewed_by,'$[#]',?)
        WHERE meetingId=? AND utteranceId=?`)
      for (const line of batch.utterances) check(mark.run(input.botId, id, line.utteranceId).changes === 1)
    }
    return { suggestions }
  })
}
