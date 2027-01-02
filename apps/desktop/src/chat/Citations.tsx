import { useLayoutEffect, useRef, useState } from 'react'
import { AtSign, FileText, Quote, WandSparkles, X } from 'lucide-react'
import type { Binding, Catalog } from './chat-model.ts'

const icons = { member: AtSign, document: FileText, quote: Quote, skill: WandSparkles }
export function Citations({ items, lookup, remove, pause }: {
  items: Binding[], lookup: Catalog['lookup'], remove?: (item: Binding) => void, pause?: () => void
}) {
  const strip = useRef<HTMLDivElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [count, show] = useState(0)
  const [selected, select] = useState<Binding>()
  useLayoutEffect(() => {
    const row = strip.current!
    const measure = () => {
      const room = row.clientWidth - row.firstElementChild!.clientWidth
      // 120px chip plus 6px gap. Measure the actual localized summary before reserving its space.
      let n = Math.min(items.length, Math.floor(room / 126))
      const sample = more.current!
      while (n > 0 && n < items.length) {
        sample.textContent = '+' + (items.length - n)
        if (n * 126 + 6 + sample.offsetWidth <= room) break
        n--
      }
      show(Math.max(0, n))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    return () => observer.disconnect()
  }, [items.length])
  function preview(item?: Binding) {
    select(item)
    pause?.()
    dialog.current?.showModal()
  }
  return <div className="citations" aria-label="引用内容" ref={strip}>
    <span aria-hidden="true">↳</span>
    {items.slice(0, count).map(item => {
      const Icon = icons[item.kind]
      const label = lookup(item)?.label ?? '来源不可用'
      return <span className="citation" key={item.kind + item.id}>
        <button title={label} onClick={() => preview(item)}><Icon/><span className="clip">{label}</span></button>
        {remove && <button aria-label={'移除' + label} onClick={() => remove(item)}><X/></button>}
      </span>
    })}
    <button aria-hidden="true" tabIndex={-1} className="cite-more measure" ref={more}/>
    {count < items.length && <button className="cite-more" onClick={() => preview()}>
      {count ? '+' + (items.length - count) : '共 ' + items.length + ' 项'}
    </button>}
    <dialog ref={dialog} aria-label="引用详情">
      <div className="row between"><h2>引用内容</h2>
        <button aria-label="关闭引用" onClick={() => dialog.current?.close()}><X/></button></div>
      {(selected ? [selected] : items).map(item => {
        const source = lookup(item)
        return <div key={item.kind + item.id} className="line">
          <strong>{source?.label ?? '来源不可用'}</strong>
          <p>{source?.detail}</p>
          {remove && <button onClick={() => { dialog.current?.close(); remove(item) }}>移除引用</button>}
        </div>
      })}
    </dialog>
  </div>
}
