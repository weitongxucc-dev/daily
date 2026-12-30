import { useState, useRef, type ReactNode } from 'react'
import { ArrowUp, X } from 'lucide-react'
import { failure, safeMessage, type Load } from './lib/bridge.ts'

export function Read<T>({ source, children, error = '暂时无法读取。' }: {
  source: Load<T>, children: (data: T) => ReactNode, error?: string
}) {
  if (source.error) return <p role="alert">{error}<button type="button" onClick={source.retry}>重新加载</button></p>
  return source.data == null ? <p role="status">正在读取…</p> : children(source.data)
}

export function useAction() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  async function run(action: () => Promise<unknown>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try { await action() }
    catch (problem) { setError(problem instanceof Error ? safeMessage(problem.message) : failure) }
    finally { lock.current = false; setBusy(false) }
  }
  return { run, busy, notice: error ? <small role="alert">{error}</small> : busy ? <small>处理中…</small> : null }
}

// In-memory drafts only. Keys include the project or meeting scope.
const drafts = new Map<string, string>()
export function clearDraft(id: string) { drafts.delete(id) }
export function Inline({ label, id, save, cancel, children, autoFocus = true, disabled = false }: {
  label: string, id: string, save: (value: string) => Promise<unknown>, cancel?: () => void,
  children?: ReactNode, autoFocus?: boolean, disabled?: boolean
}) {
  const [value, set] = useState(drafts.get(id) ?? '')
  const { run, busy, notice } = useAction()
  function clear() { clearDraft(id); set('') }
  function discard() { clear(); cancel?.() }
  return <form className="inline" onSubmit={e => {
    e.preventDefault()
    if (!disabled && value.trim()) void run(async () => { await save(value.trim()); clear() })
  }} onKeyDown={e => {
    if (e.key === 'Escape') e.stopPropagation()
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      if (e.key === 'Enter') e.preventDefault()
      return
    }
    if (e.key === 'Escape' && !busy) { e.preventDefault(); discard() }
  }}>
    <div className="row">
      <input aria-label={label} placeholder={label} autoFocus={autoFocus} disabled={busy} value={value}
        onChange={e => { set(e.target.value); drafts.set(id, e.target.value) }}/>
      {cancel && <button type="button" aria-label="取消" disabled={busy} onClick={discard}><X/></button>}
      <button className="primary" aria-label="提交" disabled={busy || disabled || !value.trim()}><ArrowUp/></button>
    </div>
    {children}{notice}
  </form>
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="quiet">{children}</p>
}
