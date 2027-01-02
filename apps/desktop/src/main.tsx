import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { ArrowUpRight, Box, ChevronRight, CircleCheck, Folder, House, Layers, Mic, Moon,
  PanelLeft, PanelRight, Plus, Search, Settings, Sun, Users } from 'lucide-react'
import { api, refresh, useData, type Project, type HomeData, type AudioCheck, type Engine, type Load } from './lib/bridge.ts'
import { subscribeEvents } from './lib/sse.ts'
import { Read, Inline } from './Common.tsx'
import { Board, Facts, Deliveries } from './Projects.tsx'
import { MeetingRoom } from './Meeting.tsx'
import { Bots } from './Bots.tsx'
import { Dock, type Tool } from './Dock.tsx'
import './style.css'
import { ChatStage, Conversations } from './chat/ChatStage.tsx'
import type { Conversation } from './lib/bridge.ts'

const pages = ['首页', '快捷会议', '助手与能力'] as const
const tabs = ['事实', '讨论', '看板', '交付'] as const
type Page = typeof pages[number] | typeof tabs[number] | '全部会话'
type Go = (page: Page, project?: string, item?: string) => void
const reasons: Record<string, string> = {
  conflict: '事实待核对', approval: '等待审批', failed: '任务未完成', permission: '需要授权',
  budget: '需要确认预算', due: '已到约定时间', independent: '需要独立复核', confirmation: '等待验收',
  growth: '成长提案待审', unknown: '结果待核对'
}
function Home({ home, projects, go, create }: {
  home: Load<HomeData>, projects: Project[], go: Go, create: () => void
}) {
  const last = projects.at(-1)
  const [all, expand] = useState(false)
  return <div className="page home">
    <div className="date">{new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}</div>
    <Read source={home}>{data => <>
      <h1>{data.count ? '等你拍板 · ' + data.count : '今天没有待你确认的事'}</h1>
      {data.count === 0 && <p>项目需要你做决定时，会在这里提醒。</p>}
      {data.groups.flatMap(g => g.items).slice(0, all ? undefined : 5).map((entry, i) =>
        <button className="line wide" key={i} onClick={() =>
          go(entry.reason === 'conflict' ? '事实' : entry.reason === 'growth' ? '助手与能力' : '看板',
            entry.reason === 'growth' ? undefined : entry.projectId, entry.itemId)}>
          <CircleCheck/>{reasons[entry.reason] ?? '需要你确认'}
          <small className="end">{projects.find(p => p.projectId === entry.projectId)?.name}</small><ChevronRight/>
        </button>)}
      {data.count > 5 && <button onClick={() => expand(!all)}>{all ? '收起' : '查看全部'}</button>}
    </>}</Read>
    <div className="shortcuts">
      <button className="wide" onClick={() => go('快捷会议')}><Mic/>发起快捷会议<ArrowUpRight className="end"/></button>
      <button className="wide" onClick={() => last ? go('事实', last.projectId) : create()}>
        {last ? <><Folder/>继续项目<span className="clip">{last.name}</span></> : <><Plus/>新建企业项目</>}
        <ArrowUpRight className="end"/>
      </button>
    </div>
  </div>
}

function Status() {
  const health = useData<{ ok: boolean }>('/health', 15000)
  const engines = useData<Engine[]>('/engines/probe', 60000)
  const audio = useData<AudioCheck>('/audio/preflight', 60000)
  const checks = [
    ['工作台', health.data?.ok, health.error],
    ['引擎', engines.data?.some(e => e.engine !== 'git' && e.available), engines.error],
    ['麦克风', audio.data && audio.data.mic.deviceAvailable && audio.data.mic.configured
      && audio.data.mic.permission === 'authorized', audio.error]
  ] as const
  return <div className="lights">{checks.map(([name, good, error]) => {
    const label = name + (error ? '无法检查' : good == null ? '检查中' : good ? '已就绪' : '待检查')
    return <small key={name} title={label} aria-label={label} className={good ? 'good' : ''}>{name}</small>
  })}</div>
}

const restored = history.state?.chat
function App() {
  const [page, setPage] = useState<Page>(restored?.page ?? '首页')
  const [project, setProject] = useState<string>(restored?.project ?? '')
  const [focus, setFocus] = useState<string | undefined>(restored?.id)
  const [run, setRun] = useState('')
  const [client, setClient] = useState(false)
  const [tool, choose] = useState<Tool>('设置')
  const [dock, show] = useState(false)
  const [left, rail] = useState(true)
  const [adding, add] = useState(false)
  const [search, filter] = useState<string>()
  const [dark, theme] = useState(matchMedia('(prefers-color-scheme: dark)').matches)
  const projects = useData<Project[]>('/projects')
  const free = useData<Conversation[]>(client ? '' : '/conversations', page === '全部会话' ? 4000 : 0)
  const home = useData<HomeData>('/home/control-room')
  const list = projects.data ?? []
  const current = list.find(p => p.projectId === project)
  useEffect(() => subscribeEvents(refresh), [])
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (client || e.isComposing || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') show(false)
      if (!(e.metaKey || e.ctrlKey)) return
      switch (e.key.toLowerCase()) {
        case 'j': case '\\': show(old => !old); break
        case 'b': rail(old => !old); break
        case 'k': rail(true); filter(''); break
        default: return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [client])
  const go: Go = (next, id = '', item) => {
    history.replaceState(next === '全部会话' || next === '讨论'
      ? {chat:{page:next, project:id, id:item}} : null, '')
    if (id !== project || next !== '看板') setRun('')
    setProject(id); setFocus(item); setPage(next); filter(undefined)
  }
  function create() { rail(true); add(true); filter(undefined) }
  function trace(id: string) {
    setRun(id)
    if (id) { choose('轨迹'); show(true) }
  }
  return <div className={'shell' + (dark ? ' dark' : '')}>
    {left && !client && <nav>
      <div className="row brand">
        <button onClick={() => go('首页')}><Layers/>Daily</button>
        <button className="end" title="搜索项目" onClick={() => filter(search == null ? '' : undefined)}><Search/></button>
        <button title="收起侧栏" onClick={() => rail(false)}><PanelLeft/></button>
      </div>
      {pages.map((name, i) => <button key={name} className="wide" aria-pressed={page === name} onClick={() => go(name)}>
        {[<House/>, <Mic/>, <Users/>][i]}{name}
        {i === 0 && !!home.data?.count && <b className="end">{home.data.count}</b>}
      </button>)}
      <div className="row between group"><small>企业项目</small>
        <button aria-label="新建项目" onClick={create}><Plus/></button></div>
      {search != null && <input autoFocus aria-label="搜索项目" placeholder="搜索项目" value={search}
        onChange={e => filter(e.target.value)} onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); filter(undefined) }
        }}/>}
      {adding && <Inline id="project" label="项目名称" cancel={() => add(false)} save={async name => {
        const row = await api<Project>('/projects', 'POST', { name })
        add(false); projects.retry(); go('事实', row.projectId)
      }}/>}
      <div className="scroll">
        <Read source={projects}>{rows => rows.filter(p => p.name.includes(search ?? '')).map(p =>
          <button key={p.projectId} aria-pressed={project === p.projectId}
            className="wide" onClick={() => go('事实', p.projectId)}><Folder/><span className="clip">{p.name}</span></button>
        )}</Read>
      </div>
      <Conversations go={go} chats={free} selected={page === '全部会话' ? focus : undefined}/>
      <Status/>
      <div className="row between foot">
        <button onClick={() => { show(true); choose('设置') }}><Settings/>设置</button>
        <button title={dark ? '浅色模式' : '深色模式'} onClick={() => theme(!dark)}>{dark ? <Sun/> : <Moon/>}</button>
      </div>
    </nav>}
    <Group className="workspace" orientation="horizontal">
      <Panel id="main" minSize="38%">
        <main>
          {!client && <header className="row">
            {!left && <button title="展开侧栏" onClick={() => rail(true)}><PanelLeft/></button>}
            {project && <Box/>}
            <strong className="clip">{project ? current?.name ?? '企业项目' : page}</strong>
            {project && tabs.map(t => <button key={t} onClick={() => go(t, project)} aria-pressed={t === page}>{t}</button>)}
            <button aria-label="右侧工作区" title="右侧工作区" className="end" aria-expanded={dock}
              onClick={() => show(!dock)}><PanelRight/></button>
          </header>}
          <div className="content" key={project + page}>
            {page === '首页' && <Home home={home} projects={list} go={go} create={create}/>}
            {page === '快捷会议' && <MeetingRoom split={dock}/>}
            {page === '助手与能力' && <Bots/>}
            {page === '事实' && <Facts id={project}/>}
            {(page === '全部会话' || page === '讨论') &&
              <ChatStage project={project} projects={list} free={free} id={focus} go={go}/>}
            {page === '看板' && <Board id={project} focus={focus} trace={trace}/>}
            {page === '交付' && <Deliveries id={project} client={client} toggle={() => {
              show(false); setClient(!client)
            }}/>}
          </div>
        </main>
      </Panel>
      {dock && <Separator className="divider"/>}
      {dock && <Panel id="tools" minSize={300} defaultSize="45%">
        <Dock project={project} run={run} tool={tool} choose={choose} close={() => show(false)}
          openChat={id => { go('讨论', project, id); setRun(run) }}/>
      </Panel>}
    </Group>
  </div>
}

createRoot(document.getElementById('root')!).render(<App/>)
