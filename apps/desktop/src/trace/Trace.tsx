import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Group, Panel, Separator, type Layout } from 'react-resizable-panels'
import { Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Search, X } from 'lucide-react'
import { Empty, Read } from '../Common.tsx'
import { engineNames, useData } from '../lib/bridge.ts'
import type { TraceData } from '../../electron/transport.ts'
import { Badge, duration, groupSteps, roles, seconds, Timeline, type Span } from './Timeline.tsx'
import { Detail } from './Detail.tsx'
import './trace.css'

type Link = { project: string, openChat: (id: string) => void }
export function Trace({run, ...link}: Link & {run: string}) {
  const path = link.project && run ? '/traces/' + run + '?projectId=' + link.project : ''
  const source = useData<TraceData>(path)
  if (!path) return <Empty>从看板打开已启动的任务，查看执行轨迹。</Empty>
  return <Read source={source} error="暂时无法读取执行轨迹。">{data => data.spans.length
    ? <Viewer key={path} data={data} {...link}/>
    : <Empty>本次任务还没有执行记录。</Empty>}</Read>
}

function Viewer({data, ...link}: Link & {data: TraceData}) {
  const {run, spans} = data
  const [term, search] = useState('')
  const [role, filter] = useState('')
  const [expanded, expand] = useState(true)
  const [folded, fold] = useState(new Set<number>())
  const [selected, choose] = useState<string>()
  const [width, resize] = useState(0)
  const container = useRef<HTMLDivElement>(null)
  const listing = useRef<HTMLDivElement>(null)
  const scroll = useRef(0)
  const layout = useRef<Layout>(undefined)
  const rounds = new Set(spans.map(s => s.roundIndex))
  const total = spans.reduce((end, s) => Math.max(end, s.endMs), run.endMs ?? run.startMs) - run.startMs
  const query = term.trim().toLowerCase()
  const matching = spans.filter(s => !query || [s.title, ...s.detail.tabs.map(t => t.content),
    ...s.detail.metadata.map(m => m.value)].some(value => value.toLowerCase().includes(query)))
  const filtered = matching.filter(s => !role || role === s.role)
  const groups = groupSteps(filtered, s => s.roundIndex)
  const index = filtered.findIndex(s => s.id === selected)
  const current = filtered[index]
  const split = !!current && width >= 500
  const allFolded = [...rounds].every(n => folded.has(n))
  const foldLabel = allFolded ? '展开所有轮次' : '收起所有轮次'
  function select(s: Span) {
    choose(s.id)
    fold(old => { const next = new Set(old); next.delete(s.roundIndex); return next })
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width))
    observer.observe(container.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented || document.querySelector('dialog[open]')) return
      const target = event.target
      if (target instanceof Element && target.closest('[role=menu],[role=dialog]')) return
      if (event.key === 'Escape' && current) {
        event.stopPropagation()
        event.preventDefault()
        choose(undefined)
        return
      }
      if (!['ArrowUp','ArrowDown'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey ||
        target instanceof Element && target.closest('main,nav,input,textarea,select,[role=listbox],[role=separator],[role=tablist],[contenteditable]')) return
      const next = filtered[current ? index + (event.key === 'ArrowDown' ? 1 : -1) : 0]
      if (next) { event.preventDefault(); select(next) }
    }
    document.addEventListener('keydown', keys)
    return () => document.removeEventListener('keydown', keys)
  })
  // The split and single views mount separate lists. Restore the reading offset before revealing a step.
  useLayoutEffect(() => {
    const list = listing.current
    if (!list) return
    list.scrollTop = scroll.current
    const row = list.querySelector<HTMLElement>('[aria-pressed=true]')
    if (row) {
      const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top
      if (top < 36 || top + row.offsetHeight > list.clientHeight) list.scrollTop += top - list.clientHeight / 2
    }
    scroll.current = list.scrollTop
  }, [current?.id, split])

  const list = <div className="trace-list" ref={listing} aria-label="执行步骤"
    onScroll={e => { scroll.current = e.currentTarget.scrollTop }}>
    {!filtered.length && <div className="quiet"><p>没有找到对应步骤。</p>
      <button onClick={() => { search(''); filter('') }}>清除筛选</button></div>}
    {Array.from(groups, ([n, rows]) => <section key={n}>
      <button className="trace-round" aria-expanded={!folded.has(n)} onClick={() => {
        const next = new Set(folded)
        if (next.has(n)) next.delete(n)
        else next.add(n)
        fold(next)
      }}>
        {folded.has(n) ? <ChevronRight/> : <ChevronDown/>}第 {n} 轮<small className="end">{rows.length} 步</small>
      </button>
      {!folded.has(n) && rows.map(s => <button key={s.id} className="trace-event"
        aria-pressed={current === s} onClick={() => select(s)}>
        <small>第 {s.stepIndex + 1} 步</small><Badge span={s}/>
        <span className="clip" title={s.title}>{s.title}</span>
        <small className="row">{s.status === 'done' && <Check/>}{duration(s)}</small>
      </button>)}
    </section>)}
  </div>
  const detail = current && <Detail key={current.id} span={current} start={run.startMs} {...link}
    previous={filtered[index - 1]} next={filtered[index + 1]} select={select} close={() => choose(undefined)}/>
  return <section ref={container} className="trace-view" aria-label="执行轨迹">
    <div className="trace-overview">
      <div className="row wrap between">
        <div className="row wrap">
          <button className="trace-summary" aria-label="切换时间轴" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {expanded ? <ChevronDown/> : <ChevronRight/>}{rounds.size} 轮 · {spans.length} 步 · 用时 {seconds(total)}
          </button>
          <small>{run.adapter === 'scripted' ? '本次为离线演练。' : engineNames[run.adapter] ?? '本机执行'}</small>
        </div>
        <div className="row trace-tools">
          <div className="row trace-search"><Search/>
            <input aria-label="搜索步骤" placeholder="搜索步骤…" value={term} onChange={e => search(e.target.value)}/>
            {term && <button aria-label="清空搜索" onClick={() => search('')}><X/></button>}
          </div>
          <button title={foldLabel} aria-label={foldLabel} onClick={() => fold(allFolded ? new Set() : rounds)}>
            {allFolded ? <ChevronsUpDown/> : <ChevronsDownUp/>}
          </button>
        </div>
      </div>
      <div className="row wrap trace-filters">
        {[['','全部'], ...roles].map(([key, name]) =>
          <button key={key} aria-pressed={role === key} onClick={() => filter(key)}>
            {key && <i data-role={key}/>}{name} <small>{matching.filter(s => !key || s.role === key).length}</small>
          </button>)}
      </div>
      {expanded && <Timeline data={data} total={total} active={current} width={width}
        visible={new Set(filtered.map(s => s.id))} select={select}/>}
    </div>
    <div className="trace-body">
      {split ? <Group orientation="horizontal" defaultLayout={layout.current} onLayoutChanged={l => { layout.current = l }}>
        <Panel id="steps" defaultSize="55%" minSize="40%">{list}</Panel>
        <Separator className="trace-divider" aria-label="调整步骤详情宽度"/>
        <Panel id="detail" defaultSize="45%" minSize="40%">{detail}</Panel>
      </Group> : detail || list}
    </div>
  </section>
}
