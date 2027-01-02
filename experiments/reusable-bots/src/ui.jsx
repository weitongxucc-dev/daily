import React, { useLayoutEffect, useRef } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { ui, B, S, P, threads, topic, commitSoul, roster } from './store'
export let draw = () => {}
export function bind(fn) {
  draw = fn
}
export function set(patch) {
  if ('editor' in patch && patch.editor !== ui.editor) commitSoul()
  Object.assign(ui, patch)
  draw()
}
export function change(obj, patch) {
  if (obj === ui.editor && 'tab' in patch) commitSoul()
  Object.assign(obj, patch)
  draw()
}
export function flip(list, key) {
  if (list.includes(key)) list.splice(list.indexOf(key), 1)
  else list.push(key)
  draw()
}
export function panel(modal, data = {}) {
  set({ modal, data, notice: '' })
}
export function go(bot, section = '工作', more = {}) {
  if (ui.q?.draft.trim() && !P().threads.includes(ui.q)) ui.projectDraft[ui.q.bot] = ui.q
  set({
    bot: bot?.id,
    tab: 'Bot',
    section,
    job: null,
    q: null,
    modal: null,
    notice: '',
    editor: null,
    full: false,
    demoOpen: false,
    aside: innerWidth > 850 && ui.aside,
    ...more,
  })
  document.querySelector('main')?.scrollTo(0, 0)
}
export function hub(tab = 'Bot') {
  go(null, null, { tab, aside: innerWidth > 850 && ui.aside })
}
export function chat(b, q = ui.projectDraft[b.id] || threads(b)[0] || topic(b)) {
  if (ui.projectDraft[b.id] === q) delete ui.projectDraft[b.id]
  if (q.group && q.bot !== b.id) {
    q.routes ??= {}
    q.routes[q.bot] = { turn: q.turn, session: q.session }
    Object.assign(q, { bot: b.id, skills: [], picked: [], turn: null, session: null }, q.routes[b.id])
  }
  go(b, '对话', { q })
}
export function Face({ b, n = 36, pic = b?.pic }) {
  return (
    <span
      className={'face ' + (pic > 6 ? 'fresh7 actor' + (pic - 6) : 'actor' + pic)}
      style={{ '--d': n + 'px' }}
      aria-hidden="true"
    />
  )
}
export function Icon({ glyph: G, label, act }) {
  return (
    <button className="icon" title={label} aria-label={label} onClick={act}>
      <G />
    </button>
  )
}
export function Row({ name, hint, act, icon: G, end, children }) {
  const Tag = act ? 'button' : 'div'
  return (
    <Tag className="line" onClick={act}>
      {G && <G />}
      {children}
      <span className="grow">
        <b>{name}</b>
        {hint && <small>{hint}</small>}
      </span>
      {end ?? (act && <ChevronRight />)}
    </Tag>
  )
}
export function Segments({ items, value, act, label }) {
  return (
    <div role="group" aria-label={label} className="seg">
      {items.map((x) => (
        <button key={x} aria-pressed={x === value} onClick={() => act(x)}>
          {x}
        </button>
      ))}
    </div>
  )
}
export function toggleBot(b) {
  if (b.active) panel('停用', { b })
  else change(b, { active: true })
}
export function Switch({ b, on = b.active, name = b.name, act = () => toggleBot(b), disabled = false }) {
  return (
    <button
      className="switch"
      role="switch"
      aria-label={name}
      aria-checked={on}
      disabled={disabled}
      onClick={act}
    />
  )
}
export const subject = (q) => q.title || q.messages[0]?.question || '新话题'
export const group = () =>
  panel('新建群聊', { ids: B()?.active && !B().chief ? [B().id] : [], title: '' })
export function Field({
  o,
  k,
  label,
  area = false,
  options,
  ph = '',
  focus = false,
  type = 'text',
  after,
  validate,
  limit = area ? 1500 : 100,
}) {
  if (options)
    return (
      <div className="field">
        {label}
        <Segments
          label={label}
          items={options}
          value={o[k]}
          act={(v) => {
            change(o, { [k]: v })
            after?.()
          }}
        />
      </div>
    )
  const Tag = area ? 'textarea' : 'input'
  return (
    <label className="field">
      {label}
      <Tag
        onFocus={(ev) => {
          if (validate) ev.target.dataset.original = o[k]
        }}
        onBlur={(ev) => {
          if (validate) {
            if (!validate(o[k])) {
              o[k] = ev.target.dataset.original
              set({ notice: '请填写有效且唯一的名称' })
            } else change(o, { [k]: o[k].trim() })
          }
        }}
        autoFocus={focus}
        type={type}
        placeholder={ph}
        maxLength={limit}
        value={o[k] ?? ''}
        aria-label={label}
        onChange={(e) => {
          o[k] = e.target.value
          after?.()
          draw()
        }}
      />
    </label>
  )
}
export function Tick({ on, act, children, disabled = false }) {
  return (
    <label className="tick">
      <input type="checkbox" checked={!!on} disabled={disabled} onChange={act} />
      {children}
    </label>
  )
}
export function Dialog({ title, close = () => panel(null), children, wide = false, foot }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const dialog = ref.current,
      prev = document.activeElement
    dialog.showModal()
    dialog.querySelector('[autofocus],input:not([type=checkbox]),textarea')?.focus()
    return () => {
      dialog.close()
      prev?.focus()
    }
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <header>
        <h1 className="grow">{title}</h1>
        <Icon glyph={X} label="关闭" act={close} />
      </header>
      <article>{children}</article>
      {foot && <footer>{foot}</footer>}
    </dialog>
  )
}
export function Grant({ b = B() }) {
  if (b.ended) return null
  const s = S(b)
  return !b.active ? (
    <button className="primary" onClick={() => change(b, { active: true })}>
      启用
    </button>
  ) : !s.joined ? (
    <button className="primary" onClick={() => change(s, { joined: true })}>
      加入项目
    </button>
  ) : !s.grant ? (
    <button className="primary" onClick={() => panel('授予访问', { b, access: [...s.access] })}>
      授予访问
    </button>
  ) : null
}
export const count = () => roster().filter((b) => b.active).length + ' 位在岗'
export function Project() {
  return (
    <span className="dim">
      {P().name}

      {P().restricted ? ' · 仅本机离线' : ''}
    </span>
  )
}
