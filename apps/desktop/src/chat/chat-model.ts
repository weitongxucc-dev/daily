import type { Bot, Message, ProjectDocument, Skill } from '../lib/bridge.ts'

export type Binding = { kind: 'member' | 'document' | 'skill' | 'quote', id: string }
export type Source = Binding & { label: string, detail: string }
export type Draft = { text: string, refs: Binding[] }
export const drafts = new Map<string, Draft>()
export const same = (a: Binding, b: Binding) => a.kind === b.kind && a.id === b.id
export const nameOf = (bots: Bot[], id: string | null) =>
  id ? bots.find(b => b.botId === id)?.name ?? '助手' : '我'

export function catalog(bots: Bot[], documents: ProjectDocument[], skills: Skill[], messages: Message[]) {
  const sources: Source[] = [
    ...bots.map(({botId, name}): Source => ({
      kind: 'member', id: botId, label: name, detail: botId === 'fdeer' ? '首席幕僚' : '助手'
    })),
    ...documents.map(({documentId, title}): Source => ({
      kind: 'document', id: documentId, label: title, detail: '项目资料'
    })),
    ...skills.map(({name, description}): Source => ({
      kind: 'skill', id: name, label: name, detail: description
    }))
  ]
  const index = new Map(sources.map(s => [s.kind + s.id, s]))
  for (const m of messages) {
    const author = nameOf(bots, m.botId)
    index.set('quote' + m.messageId, { kind: 'quote', id: m.messageId,
      label: author + ' · ' + m.content.slice(0, 32), detail: m.content })
  }
  return { sources, lookup: (r: Binding) => index.get(r.kind + r.id) }
}
export type Catalog = ReturnType<typeof catalog>

// The host stores plain messages only. Keep local links by opaque identity, never store message or document text.
const key = (conversation: string, message: string) => 'daily.refs.' + conversation + '.' + message
const unsaved = new Map<string, Binding[]>()
export function saveLinks(conversation: string, message: string, refs: Binding[]) {
  if (!refs.length) return
  const id = key(conversation, message)
  try { localStorage.setItem(id, JSON.stringify(refs.map(({kind, id}) => ({kind, id})))) }
  catch { unsaved.set(id, refs) }
}

export function readLinks(conversation: string, message: string): { refs: Binding[], warning?: string } {
  const id = key(conversation, message)
  const refs = unsaved.get(id)
  if (refs) return { refs, warning: '消息已发送，引用仅在本次打开期间可见。' }
  try {
    const entries = JSON.parse(localStorage.getItem(id) ?? '[]')
    if (Array.isArray(entries) && entries.every(r =>
      r && ['quote','document','member','skill'].includes(r.kind) && typeof r.id === 'string')) {
      return { refs: entries }
    }
  } catch { return { refs: [], warning: '暂时无法读取本机引用。' } }
  return { refs: [], warning: '引用记录不完整。' }
}
