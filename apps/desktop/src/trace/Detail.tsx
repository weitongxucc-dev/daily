import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, ChevronUp, Copy, X } from 'lucide-react'
import { api, type Conversation } from '../lib/bridge.ts'
import { Badge, duration, type Span } from './Timeline.tsx'

type Link = { project: string, openChat: (id: string) => void }
function OriginalMessage({messageId, project, openChat}: Link & {messageId: string | null}) {
  const [notice, show] = useState('')
  const [busy, checking] = useState(false)
  const mounted = useRef(false)
  const pending = useRef<{observer: MutationObserver, timer: number} | null>(null)
  const missing = '找不到原消息。这个步骤没有可查看的关联对话。'
  function stopWaiting() {
    if (!pending.current) return
    pending.current.observer.disconnect()
    clearTimeout(pending.current.timer)
    pending.current = null
  }
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; stopWaiting() }
  }, [])
  async function locate() {
    stopWaiting()
    if (!messageId || messageId === '已隐藏敏感内容') return show(missing)
    checking(true)
    show('')
    try {
      // An execution message generally has no counterpart in project discussions.
      const chats = await api<Conversation[]>('/conversations?projectId=' + project)
      if (!mounted.current) return
      const matches = chats.filter(c => c.projectId === project).flatMap(c =>
        c.messages.filter(m => m.messageId === messageId).map(() => c.conversationId))
      const [id] = matches
      if (matches.length !== 1 || !id || id === '已隐藏敏感内容') { show(missing); checking(false); return }
      function reveal() {
        if (!pending.current) return
        const selected = document.querySelector<HTMLSelectElement>('main .chat-heading select')
        const stream = document.querySelector('main .chat-scroll')
        const target = document.getElementById(messageId!)
        if (selected?.value !== id || !target?.matches('.chat-msg') || !stream?.contains(target)) return
        stopWaiting()
        checking(false)
        target.focus({preventScroll:true})
        target.scrollIntoView({block:'center'})
        target.animate([{backgroundColor:'var(--selected)'}, {backgroundColor:'transparent'}], 1500)
      }
      const observer = new MutationObserver(reveal)
      const timer = window.setTimeout(() => {
        stopWaiting()
        checking(false)
        show(missing)
      }, 2000)
      pending.current = {observer, timer}
      observer.observe(document.querySelector('main')!, {childList:true, subtree:true})
      openChat(id)
      reveal()
    } catch {
      stopWaiting()
      checking(false)
      show('暂时无法核对原消息，请稍后重试。')
    }
  }
  return <div className="trace-origin">
    <button onClick={locate} disabled={busy}><ArrowLeft/>在对话中查看</button>
    {notice && <p role="status">{notice}</p>}
  </div>
}

export function Detail({span, start, previous, next, select, close, ...link}: Link & {
  span: Span, start: number, previous?: Span, next?: Span, select: (s: Span) => void, close: () => void
}) {
  const {tabs, metadata} = span.detail
  const [tab, switchTo] = useState(0)
  const [full, expand] = useState(false)
  const [copy, feedback] = useState<'ready'|'copied'|'failed'>('ready')
  const copied = copy === 'copied'
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => feedback('ready'), 1600)
    return () => clearTimeout(timer)
  }, [copied])
  async function save() {
    try {
      await navigator.clipboard.writeText([span.title, ...metadata.map(m => m.label + ' · ' + m.value),
        ...tabs.flatMap(t => [t.label, t.content])].join('\n'))
      feedback('copied')
    } catch { feedback('failed') }
  }
  const content = tabs[tab]?.content ?? ''
  const large = useMemo(() => new Blob([content]).size > 50 * 1024, [content])
  const when = (ms: number) => '+' + ((ms - start) / 1000).toFixed(2) + ' 秒'
  const label = copied ? '已复制' : '复制记录'
  return <section className="trace-detail" aria-label="步骤详情">
    <div className="row trace-actions">
      <Badge span={span}/><small>第 {span.stepIndex + 1} 步</small>
      <button className="end" title={label} aria-label={label} onClick={save}>{copied ? <Check/> : <Copy/>}</button>
      <button title="上一步" aria-label="上一步" disabled={!previous} onClick={() => previous && select(previous)}><ChevronUp/></button>
      <button title="下一步" aria-label="下一步" disabled={!next} onClick={() => next && select(next)}><ChevronDown/></button>
      <button title="收起详情" aria-label="收起详情" onClick={close}><X/></button>
      {copy === 'failed' && <small role="alert">剪贴板不可用，请选择正文复制。</small>}
    </div>
    <div className="trace-record">
      <h2>{span.title}</h2>
      <small><span className={'trace-' + (span.status === 'done' ? 'done' : 'pending')}>
        {span.status === 'done' ? '已完成' : span.status === 'error' ? '未完成' : '待确认'}
      </span> · 第 {span.roundIndex} 轮 · 用时 {duration(span)}</small>
      <div className="trace-times">
        <small>开始<strong>{when(span.startMs)}</strong></small>
        <small>结束<strong>{when(span.endMs)}</strong></small>
      </div>
      {metadata.map((m, i) => <div className="trace-meta" key={i}><small>{m.label}</small>{m.value}</div>)}
      {!!tabs.length && <div className="row trace-tabs" role="tablist" aria-label="记录内容">
        {tabs.map((t, i) => <button key={i} role="tab" aria-selected={i === tab}
          onClick={() => { switchTo(i); expand(false) }}>{t.label}</button>)}
      </div>}
      <article role="tabpanel">{content ? large && !full ? content.slice(0, 1000) + '…' : content : '暂无正文。'}</article>
      {large && <button onClick={() => expand(!full)}>{full ? '收起正文' : '查看完整正文'}</button>}
      <OriginalMessage {...link} messageId={span.messageId}/>
    </div>
  </section>
}
