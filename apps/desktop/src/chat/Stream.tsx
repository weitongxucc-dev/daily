import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, X } from 'lucide-react'
import type { Bot, Conversation, Message } from '../lib/bridge.ts'
import { nameOf, type Catalog } from './chat-model.ts'
import { MessageItem } from './MessageItem.tsx'

function TurnRail({ turns, current, jump }: {
  turns: Message[], current: number, jump: (id: string) => void
}) {
  const rail = useRef<HTMLDivElement>(null)
  const [capacity, resize] = useState(1)
  const [group, open] = useState<number>()
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) => resize(Math.max(1, Math.floor(e.contentRect.height / 24))))
    observer.observe(rail.current!)
    return () => observer.disconnect()
  }, [])
  const stride = Math.ceil(turns.length / capacity)
  return <div className="turn-rail" ref={rail} aria-label="轮次导航"
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) open(undefined) }}
    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); open(undefined) } }}>
    {turns.map((m, i) => {
      if (i % stride) return null
      const end = Math.min(turns.length, i + stride)
      const title = end === i + 1 ? '第 ' + (i + 1) + ' 轮 · ' + m.content.slice(0, 56)
        : '第 ' + (i + 1) + ' 至 ' + end + ' 轮'
      return <button key={m.messageId} title={title} aria-label={title}
        aria-current={current >= i && current < end}
        onClick={() => end === i + 1 ? jump(m.messageId) : open(group === i ? undefined : i)}/>
    })}
    {group != null && <div className="turn-group">
      {turns.slice(group, group + stride).map((m, i) =>
        <button className="wide" key={m.messageId} onClick={() => { open(undefined); jump(m.messageId) }}>
          {group + i + 1}<span className="clip">{m.content}</span>
        </button>)}
    </div>}
  </div>
}

export function Stream({ chat, sentId, bots, catalog, search, close, quote }: {
  chat?: Conversation, sentId?: string, bots: Bot[], catalog: Catalog, search: boolean,
  close: () => void, quote: (id: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [away, setAway] = useState(false)
  const [current, mark] = useState(0)
  const [query, filter] = useState('')
  const messages = chat?.messages ?? []
  const turns = messages.filter(m => !m.botId)
  function pause() { follow.current = false; setAway(true) }
  function latest() {
    follow.current = true
    setAway(false)
    const el = box.current!
    el.scrollTop = el.scrollHeight
  }
  function track() {
    const el = box.current!
    if (el.scrollHeight - el.scrollTop - el.clientHeight > 4) pause()
    else if (window.getSelection()?.isCollapsed && !el.querySelector('dialog[open]')) {
      follow.current = true
      setAway(false)
    }
    const top = el.getBoundingClientRect().top
    const i = turns.findLastIndex(m => document.getElementById(m.messageId)!.getBoundingClientRect().top <= top + 32)
    mark(Math.max(0, i))
  }
  useLayoutEffect(() => {
    const el = box.current!
    function sync() {
      const selection = window.getSelection()
      if (selection && !selection.isCollapsed && el.contains(selection.anchorNode)) pause()
      if (follow.current && !el.querySelector('dialog[open]')) el.scrollTop = el.scrollHeight
    }
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    observer.observe(el.firstElementChild!)
    sync()
    return () => observer.disconnect()
  }, [messages.length])
  // Only this composer's successful submission resumes following after reading history.
  useLayoutEffect(() => { if (sentId) latest() }, [sentId])
  useEffect(() => {
    function selection() {
      const s = window.getSelection()
      if (s && !s.isCollapsed && box.current?.contains(s.anchorNode)) pause()
    }
    document.addEventListener('selectionchange', selection)
    return () => document.removeEventListener('selectionchange', selection)
  }, [])
  function jump(id: string) {
    pause()
    close()
    const target = document.getElementById(id)!
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'start', behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
  }
  const results = search ? messages.filter(m => query ? m.content.toLowerCase().includes(query.toLowerCase()) : !m.botId) : []
  return <div className="chat-stream">
    {search && <div className="find-chat" onKeyDown={e => {
      if (e.key === 'Escape') { e.stopPropagation(); close() }
    }}>
      <div className="row"><input autoFocus placeholder="查找消息" value={query} onChange={e => filter(e.target.value)}/>
        <button aria-label="关闭查找" onClick={close}><X/></button></div>
      {results.map((m, i) => <button className="wide" key={m.messageId} onClick={() => jump(m.messageId)}>
        {query ? nameOf(bots, m.botId) : '第 ' + (i+1) + ' 轮'}<span className="clip">{m.content}</span>
      </button>)}
      {!results.length && <p>没有找到消息</p>}
    </div>}
    <div className="chat-scroll" ref={box} onScroll={track}>
      <div className="chat-column">
        {!messages.length && <div className="chat-ready"><h1>想聊些什么？</h1>
          <p>{chat ? '还没有发言。' : '发送第一条消息后，会话才会保存。'}</p></div>}
        {messages.map(m => <MessageItem key={m.messageId} message={m} conversation={chat!.conversationId}
          name={nameOf(bots, m.botId)} catalog={catalog} pause={pause} quote={() => quote(m.messageId)}/>)}
      </div>
    </div>
    <div className="chat-jumps">
      {turns.length > 1 && <TurnRail turns={turns} current={current} jump={jump}/>}
      {away && <button className="latest" onClick={latest}><ArrowDown/>回到最新</button>}
    </div>
  </div>
}
