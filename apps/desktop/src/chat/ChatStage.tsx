import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, ListFilter, MessageSquare, Plus, Search, X } from 'lucide-react'
import { Read, useAction } from '../Common.tsx'
import { api, refresh, useData, type Project, type ProjectDocument, type Bot, type Conversation,
  type Load, type Skill } from '../lib/bridge.ts'
import { catalog, drafts, nameOf, saveLinks, type Binding, type Draft } from './chat-model.ts'
import { Discussion, Grant } from './Discussion.tsx'
import { Stream } from './Stream.tsx'
import { Composer } from './Composer.tsx'
import './chat.css'

type Navigate = (page: '全部会话' | '讨论' | '看板', project?: string, id?: string) => void
const fresh = () => '+' + crypto.randomUUID()
function unfinished(project: string) {
  return Array.from(drafts.keys()).reverse().find(key => key.startsWith(project + ':+'))?.slice(project.length + 1)
}

export function Conversations({ chats, selected, go }: {chats: Load<Conversation[]>, selected?: string, go: Navigate}) {
  const [query, filter] = useState<string>()
  return <div className="free-list">
    <div className="row">
      <button onClick={() => go('全部会话', '', unfinished('') ?? chats.data?.at(-1)?.conversationId)}>全部会话</button>
      <button className="end" aria-label="筛选会话" onClick={() => filter(query == null ? '' : undefined)}><ListFilter/></button>
      <button title="新建会话" aria-label="新建会话" onClick={() => go('全部会话', '', fresh())}><Plus/></button>
    </div>
    {query != null && <input autoFocus aria-label="筛选会话" placeholder="查找会话" value={query}
      onChange={e => filter(e.target.value)} onKeyDown={e => {
        if (e.key === 'Escape') { e.stopPropagation(); filter(undefined) }
      }}/>}
    <div className="scroll"><Read source={chats} error="无法读取会话。">{rows => {
      const items = rows.filter(c => c.title.toLowerCase().includes(query?.toLowerCase() ?? ''))
      return items.length ? items.reverse().map(c =>
        <button key={c.conversationId} className="wide" title={c.title} aria-pressed={selected === c.conversationId}
          onClick={() => go('全部会话','', c.conversationId)}><MessageSquare/><span className="clip">{c.title}</span></button>)
        : query && <small>没有匹配的会话</small>
    }}</Read></div>
  </div>
}

function Promote({ projects, chat, go }: {projects: Project[], chat: Conversation, go: Navigate}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [project, choose] = useState('')
  const {run, busy, notice} = useAction()
  const members = useData<Bot[]>(project ? '/bots?projectId=' + project : '')
  const missing = [...chat.participantBotIds,'fdeer'].some(id => !members.data?.some(b => b.botId === id && b.active && b.member))
  function move(discussion: boolean) {
    void run(async () => {
      const result = await api<{itemId?:string}>('/conversations/' + chat.conversationId +
        (discussion ? '/promote-discussion' : '/promote-task'), 'POST', {projectId:project})
      refresh('/conversations')
      if (modal.current?.open) go(discussion ? '讨论' : '看板', project, discussion ? chat.conversationId : result.itemId)
    })
  }
  return <>
    <button aria-label="转入项目" title="转入项目" onClick={() => modal.current?.showModal()}><ArrowUpRight/></button>
    <dialog ref={modal} aria-label="转入项目" onCancel={e => { if (busy) e.preventDefault() }}>
      <div className="row between"><h2>转入项目</h2>
        <button aria-label="取消" disabled={busy} onClick={() => modal.current?.close()}><X/></button></div>
      {projects.length ? <select aria-label="目标项目" disabled={busy} value={project} onChange={e => choose(e.target.value)}>
        <option value="">选择项目</option>
        {projects.map(p => <option value={p.projectId} key={p.projectId}>{p.name}</option>)}
      </select> : <p>请先在侧栏新建项目。</p>}
      {project && <Read source={members}>{bots => <>
        <p>升格后，完整会话将移入项目。转为任务卡会保留原会话，由你负责。</p>
        {missing && <><p>升格前请确保会话助手已启用并获项目授权。</p><Grant project={project} bots={bots}/></>}
        <button disabled={busy || missing} onClick={() => move(true)}>升格为项目讨论</button>
        <button disabled={busy} onClick={() => move(false)}>转为任务卡</button>
      </>}</Read>}
      {notice}
    </dialog>
  </>
}

type Props = { projects: Project[], project: string, id?: string, go: Navigate, free: Load<Conversation[]> }
export function ChatStage(props: Props) {
  const {project, id, free} = props
  const group = useData<Conversation[]>(project ? '/conversations?projectId=' + project : '', 4000)
  const list = project ? group : free
  const bots = useData<Bot[]>(project ? '/bots?projectId=' + project : '/bots')
  return <Read source={list} error="无法读取会话。">{rows => {
    const chat = id ? rows.find(c => c.conversationId === id) : rows.at(-1)
    if (id && !id.startsWith('+') && !chat) return <p role="alert">当前列表中没有这段会话。
      <button onClick={list.retry}>重新加载</button>
      <button onClick={() => props.go(project ? '讨论' : '全部会话', project)}>返回</button></p>
    return <Read source={bots} error="无法读取助手。">{members =>
      <Thread {...props} key={chat?.conversationId ?? id ?? 'new'} chat={chat} bots={members}
        rows={rows} list={list}/>
    }</Read>
  }}</Read>
}

function Thread({ project, projects, go, chat, bots, rows, list, id }: Props & {
  chat?: Conversation, bots: Bot[], rows: Conversation[], list: Load<Conversation[]>
}) {
  const quote = useRef<(item: Binding) => void>(() => undefined)
  const active = useRef(true)
  const [search, toggle] = useState(false)
  const [sentId, setSentId] = useState<string>()
  const docs = useData<ProjectDocument[]>(project ? '/documents?scope=project&projectId=' + project : '')
  const skills = useData<Skill[]>(project ? '/skills/index?projectId=' + project : '')
  const sources = catalog(bots, docs.data ?? [], skills.data ?? [], chat?.messages ?? [])
  const eligible = bots.filter(b => b.active && (!project || b.member)
    && (!chat || chat.participantBotIds.includes(b.botId))).map(b => b.botId)
  const names = chat?.participantBotIds.map(i => nameOf(bots,i)).join('、')
  const page = project ? '讨论' : '全部会话'
  const title = chat?.title ?? (project ? '新建讨论' : '新建会话')
  useLayoutEffect(() => {
    active.current = true
    if (!id) go(page, project, unfinished(project) ?? chat?.conversationId ?? fresh())
    return () => { active.current = false }
  }, [])
  async function send({text, refs}: Draft) {
    const projectId = project || null
    const content = text.trim()
    const result = chat
      ? await api<Conversation>('/conversations/' + chat.conversationId + '/messages', 'POST', {projectId,content})
      : await api<Conversation>('/conversations', 'POST', {
        projectId, scope: project ? 'project' : 'free', message:content, title:Array.from(content).slice(0,36).join(''),
        participantBotIds:refs.filter(r => r.kind === 'member').map(r => r.id)
      })
    const messageId = result.messages.at(-1)!.messageId
    saveLinks(result.conversationId, messageId, refs)
    if (active.current) {
      list.replace(chat ? rows.map(c => c.conversationId === chat.conversationId ? result : c) : [...rows, result])
      setSentId(messageId)
    }
    list.retry()
    if (!chat && active.current) go(page, project, result.conversationId)
  }
  const pending = chat?.dissents?.filter(d => d.status === 'open').map(d => d.dissentId)
  return <section className="chat">
    <div className="row chat-heading">
      {project && rows.length ? <select aria-label="切换讨论" title={title} value={chat?.conversationId ?? ''}
        onChange={e => go(page, project, e.target.value)}>
        {!chat && <option disabled value="">新建讨论</option>}
        {rows.map(c => <option key={c.conversationId} value={c.conversationId}>{c.title}</option>)}
      </select> : <h2 title={title} className="clip">{title}</h2>}
      {names && <small className="clip" title={names}>{names}</small>}
      <div className="row end">
        {!project && chat && <Promote projects={projects} chat={chat} go={go}/>}
        <button aria-label="查找消息" title="查找消息" aria-expanded={search} onClick={() => toggle(!search)}><Search/></button>
        <button aria-label={project ? '新建讨论' : '另开会话'} title={project ? '新建讨论' : '另开会话'}
          onClick={() => go(page, project, fresh())}><Plus/></button>
      </div>
    </div>
    {project && (chat ? <Discussion key={pending?.join()} chat={chat} bots={bots} retry={list.retry}/>
      : <Grant project={project} bots={bots}/>)}
    {docs.error && <small role="alert">无法读取项目资料。<button onClick={docs.retry}>重新加载</button></small>}
    {skills.error && <small role="alert">无法读取技能。<button onClick={skills.retry}>重新加载</button></small>}
    <Stream chat={chat} sentId={sentId} bots={bots} catalog={sources} search={search} close={() => toggle(false)}
      quote={id => quote.current({kind:'quote', id})}/>
    <Composer draftKey={project + ':' + (chat?.conversationId ?? id ?? '')} project={project} quote={quote}
      catalog={sources} eligible={eligible} send={send} blocked={!chat && !eligible.includes('fdeer')}
      loading={!!project && ((!docs.data && !docs.error) || (!skills.data && !skills.error))}/>
  </section>
}
