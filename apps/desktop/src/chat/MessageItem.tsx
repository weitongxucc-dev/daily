import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Gem, Quote, UserRound } from 'lucide-react'
import type { Message } from '../lib/bridge.ts'
import { readLinks, type Catalog } from './chat-model.ts'
import { Citations } from './Citations.tsx'

export function MessageItem({ conversation, message, name, catalog, pause, quote }: {
  conversation: string, message: Message, name: string, catalog: Catalog, pause: () => void, quote: () => void
}) {
  const [feedback, set] = useState('')
  const timer = useRef<number>(undefined)
  const mine = message.botId == null
  const chief = message.botId === 'fdeer'
  const [{refs, warning}] = useState(() => mine ? readLinks(conversation, message.messageId) : {refs: [], warning: ''})
  useEffect(() => () => clearTimeout(timer.current), [])
  async function copy() {
    clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(message.content)
      set('已复制')
      timer.current = window.setTimeout(() => set(''), 1500)
    } catch { set('请选中文字手动复制') }
  }
  const date = message.createdAt && new Date(message.createdAt)
  return <article tabIndex={0} className={'chat-msg' + (mine ? ' mine' : '')} id={message.messageId}
    onPointerUp={e => {
      if (e.pointerType === 'touch' && !window.getSelection()?.toString() && !(e.target as Element).closest('button,dialog,time')) {
        e.currentTarget.focus({preventScroll:true})
      }
    }}>
    <div className="row author">
      {!mine && (chief ? <Gem/> : <UserRound/>)}<strong>{name}</strong>
      {!mine && <small>{chief ? '首席幕僚' : '助手'}</small>}
    </div>
    <div className="chat-group">
      {!!refs.length && <Citations items={refs} lookup={catalog.lookup} pause={pause}/>}
      {warning && <small role="alert">{warning}</small>}
      <div className="chat-body">{message.content}</div>
    </div>
    <footer className="row msg-actions">
      <button aria-label={mine ? '复制我的消息' : '复制回答'} title="复制" onClick={copy}>
        {feedback === '已复制' ? <Check/> : <Copy/>}
      </button>
      <button aria-label="引用这条消息" title="引用这条消息" onClick={quote}><Quote/></button>
      {date ? <time tabIndex={0} dateTime={date.toISOString()} title={date.toLocaleString('zh-CN', {
        year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false
      })}>
        {date.toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit', hour12:false})}</time> : null}
      <span role="status">{feedback}</span>
    </footer>
  </article>
}
