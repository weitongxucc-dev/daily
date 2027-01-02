import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react'
import { ArrowUp, AtSign, FileText, Plus, Slash, WandSparkles } from 'lucide-react'
import { useAction } from '../Common.tsx'
import { drafts, same, type Binding, type Catalog, type Draft, type Source } from './chat-model.ts'
import { Citations } from './Citations.tsx'

type Mode = '+' | '@' | '/'
type Menu = { mode: Mode, start?: number, query: string, index: number }
type Props = {
  draftKey: string, project: string, catalog: Catalog, eligible: string[], blocked: boolean,
  loading: boolean, send: (draft: Draft) => Promise<void>, quote: Ref<(item: Binding) => void>
}

export function Composer({ draftKey, project, catalog, eligible, blocked, loading, send, quote }: Props) {
  const [draft, update] = useState<Draft>(() => drafts.get(draftKey) ?? {text: '', refs: []})
  const [menu, setMenu] = useState<Menu>()
  const input = useRef<HTMLTextAreaElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const { run, busy, notice } = useAction()
  const { text, refs } = draft
  const people = refs.filter(r => r.kind === 'member')
  const invalid = refs.some(r => !catalog.lookup(r) || (r.kind === 'member' && !eligible.includes(r.id)))
  const hint = (project ? '群内可见' : '仅本机可见') + (people.length
    ? ' · 请' + people.map(r => catalog.lookup(r)?.label ?? '助手').join('、') + '回答'
    : ' · 未点名')
  const ready = !busy && !blocked && !invalid && !!text.trim()
  const options = catalog.sources.filter(s => !refs.some(r => same(r, s))
    && (menu?.mode === '/' ? s.kind === 'skill' :
      s.kind === 'document' || (s.kind === 'member' && eligible.includes(s.id)))
    && s.label.toLowerCase().includes(menu?.query.toLowerCase() ?? ''))
  const size = menu?.mode === '+' ? 2 : options.length
  const cursor = Math.max(0, Math.min(menu?.index ?? 0, size - 1))

  function edit(next: Draft) {
    update(next)
    drafts.delete(draftKey)
    if (next.text || next.refs.length) drafts.set(draftKey, next)
  }
  function focus(at?: number) {
    setMenu(undefined)
    input.current?.focus({preventScroll: true})
    if (at != null) requestAnimationFrame(() => input.current?.setSelectionRange(at, at))
  }
  function open(mode: Mode, start?: number) {
    setMenu({ mode, start, query: '', index: 0 })
    input.current?.focus({preventScroll: true})
  }
  function attach({kind, id}: Binding, start?: number) {
    if (busy) return
    const next = start == null ? text : text.slice(0, start) + text.slice(input.current!.selectionEnd)
    edit({ text: next, refs: refs.some(r => same(r, {kind, id})) ? refs : [...refs, {kind, id}] })
    focus(start)
  }
  useImperativeHandle(quote, () => item => attach(item))
  useLayoutEffect(() => {
    const box = input.current!
    function grow() {
      box.style.height = 'auto'
      box.style.height = box.scrollHeight + 'px'
    }
    grow()
    let width = frame.current!.clientWidth
    const observer = new ResizeObserver(() => {
      if (width !== frame.current!.clientWidth) { width = frame.current!.clientWidth; grow() }
    })
    observer.observe(frame.current!)
    return () => observer.disconnect()
  }, [text])
  useEffect(() => {
    if (!menu) return
    function outside(event: Event) {
      if (!frame.current?.contains(event.target as Node)) setMenu(undefined)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [!!menu])
  useLayoutEffect(() => {
    frame.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block: 'nearest'})
  }, [menu, cursor])
  function submit() {
    if (!ready || menu) return
    void run(async () => {
      await send(draft)
      if (drafts.get(draftKey) === draft) edit({text: '', refs: []})
      focus()
    })
  }
  function choose(index: number) {
    if (menu?.mode === '+') open(index ? '/' : '@')
    else if (options[index]) attach(options[index], menu?.start)
  }
  function keys(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (busy || e.nativeEvent.isComposing || e.keyCode === 229) return
    if (menu) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); focus(); return }
      if (e.key === 'Enter') { e.preventDefault(); choose(cursor); return }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        if (size) setMenu({...menu, index: (cursor + (e.key === 'ArrowDown' ? 1 : -1) + size) % size})
        return
      }
      if (['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) setMenu(undefined)
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }
  function change(box: HTMLTextAreaElement, event: InputEvent) {
    const value = box.value
    edit({text: value, refs})
    const at = box.selectionStart - 1
    const trigger = event.data
    if (event.inputType === 'insertText' && !event.isComposing && (trigger === '@' || trigger === '/')
      && (at === 0 || !/[A-Za-z0-9._%+\-/:]/.test(value[at - 1]))) open(trigger, at)
    else if (menu?.start != null && value[menu.start] === menu.mode && at >= menu.start
      && event.inputType !== 'insertFromPaste') {
      const query = value.slice(menu.start + 1, at + 1)
      setMenu(query.includes(' ') ? undefined : {...menu, query, index: 0})
    } else setMenu(undefined)
  }
  const empty = menu?.query ? '没有匹配项' : menu?.mode === '/'
    ? (project ? '没有可选技能' : '技能仅在项目讨论中可用') : '没有其他可选成员或资料'
  return <div className="composer-wrap">
    {notice}
    {invalid && !loading && <small role="alert">有引用已不可用，请移除后重新选择。</small>}
    {!!refs.length && <small>{people.length || refs.some(r => r.kind === 'skill')
      ? '引用仅存本机，点名和技能不会自动执行。' : '引用仅存本机。'}</small>}
    <div className="composer" ref={frame}>
      {menu && <div className="chat-menu" role="listbox" id="chat-menu" aria-label="选择引用或技能"
        onMouseDown={e => e.preventDefault()}>
        {menu.mode === '+' ? ['点名或引用资料', '选择技能'].map((label, i) =>
          <button role="option" key={label} id={'option-' + i} aria-selected={cursor === i} tabIndex={-1}
            onClick={() => choose(i)}>{i ? <WandSparkles/> : <AtSign/>}{label}<small className="end">{i ? '/' : '@'}</small></button>)
          : options.map((s: Source, i) => <button key={s.kind + s.id} role="option" id={'option-' + i}
            aria-selected={cursor === i} tabIndex={-1} onClick={() => choose(i)}>
            {s.kind === 'skill' ? <WandSparkles/> : s.kind === 'member' ? <AtSign/> : <FileText/>}
            <span className="clip">{s.label}</span><small className="clip end">{s.detail}</small>
          </button>)}
        {!size && <small role="status">{loading ? '正在读取…' : empty}</small>}
      </div>}
      {!!refs.length && <Citations items={refs} lookup={catalog.lookup} remove={busy ? undefined : item => {
        edit({text, refs: refs.filter(r => !same(r, item))}); focus()
      }}/>}
      <textarea autoFocus rows={1} aria-label="消息" readOnly={busy}
        placeholder={project ? '写下想法，@ 引用，/ 选技能' : '写下想法，@ 选择助手'}
        aria-controls={menu ? 'chat-menu' : undefined} aria-haspopup="listbox"
        aria-activedescendant={menu && size ? 'option-' + cursor : undefined}
        ref={input} value={text} onKeyDown={keys} onClick={() => setMenu(undefined)}
        onChange={e => change(e.currentTarget, e.nativeEvent as InputEvent)}/>
      <div className="row chat-tools">
        {(['+', '@', '/'] as const).map((mode, i) => <button key={mode} disabled={busy}
          aria-label={['添加', '点名或引用资料', '选择技能'][i]} title={['添加', '@ 点名或引用资料', '/ 选择技能'][i]}
          aria-expanded={menu?.mode === mode} onClick={() => menu?.mode === mode ? focus() : open(mode)}>
          {[<Plus/>, <AtSign/>, <Slash/>][i]}</button>)}
        <small className="clip" title={hint}>{hint}</small>
        <button className="send end" aria-label="发送" disabled={!ready || !!menu} onClick={submit}><ArrowUp/></button>
      </div>
    </div>
  </div>
}
