const { Icons, pdfjs, zip, ExcelJS, mammoth, Papa, PostalMime, DxfParser, diffLines } = Readers
const D = document,
  $ = (id) => D.getElementById(id),
  dialog = $('promptDialog'),
  drawer = $('drawer')
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
  sample = (n) => bytes(assets[n]),
  td = new TextDecoder(),
  decode = (b) => td.decode(b),
  mb = (n) => Math.max(1, Math.round(n / 1024)) + ' KB'
function setButtonLabel(btn, text) {
  const span = btn.querySelector('span') || N(btn, 'span')
  span.textContent = text
  btn.title = text
  btn.setAttribute('aria-label', text)
}
let timer
const N = (p, t, s = '', c = '') => {
    let e = D.createElement(t)
    if (c) e.className = c
    if (s !== null) e.textContent = s
    p?.append(e)
    return e
  },
  div = (p, c = '', s = '') => N(p, 'div', s, c),
  row = (p) => div(p, 'row'),
  fill = (p) => div(p, 'fill'),
  sm = (p, s) => N(p, 'small', s),
  blank = (p, s) => div(p, 'empty', s)
function icon(n) {
  let ns = 'http://www.w3.org/2000/svg',
    svg = D.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  for (let [tag, attrs] of Icons[n]) {
    let c = D.createElementNS(ns, tag)
    Object.entries(attrs).forEach(([k, v]) => c.setAttribute(k, v))
    svg.append(c)
  }
  return svg
}
function err(e) {
  if (!e.user) console.warn('操作未完成', e.name)
  tip(e?.user || '无法处理这份材料，请检查格式或选择其他文件。')
}
function stop(s) {
  throw Object.assign(Error(s), { user: s })
}
function run(fn, ...args) {
  try {
    let v = fn(...args)
    if (v?.catch) v.catch(err)
    return v
  } catch (e) {
    err(e)
  }
}
function btn(p, s, fn, g = '', cl = '', title = s) {
  let b = N(p, 'button', '', cl)
  b.type = 'button'
  b.title = title
  b.setAttribute('aria-label', title)
  if (g) b.append(icon(g))
  N(b, 'span', s)
  b.onclick = (e) => {
    e.stopPropagation()
    run(fn, b, e)
  }
  return b
}
function ib(p, g, title, fn) {
  return btn(p, '', fn, g, '', title)
}
function input(p, v = '', hint = '', type = 'text') {
  let a = N(p, 'input')
  a.type = type
  a.value = v
  a.placeholder = hint
  a.setAttribute('aria-label', hint || '输入')
  return a
}
function sel(p, items, fn, hint = '选择') {
  const trigger = btn(p, '', show, 'ChevronDown', 'choice', hint)
  const menu = div(p, 'choiceMenu')
  menu.popover = 'auto'
  menu.id = 'choices-' + ++choiceSequence
  menu.setAttribute('role', 'listbox')
  menu.setAttribute('aria-label', hint)
  trigger.setAttribute('aria-controls', menu.id)
  trigger.setAttribute('aria-haspopup', 'listbox')
  trigger.setAttribute('aria-expanded', 'false')
  menu.onbeforetoggle = (e) => trigger.setAttribute('aria-expanded', String(e.newState === 'open'))
  let index
  function choose(i) {
    index = i
    trigger.querySelector('span').textContent = trigger.value = items[i]
    trigger.setAttribute('aria-label', hint + '，' + trigger.value)
  }
  function close() {
    menu.hidePopover()
    trigger.focus({ preventScroll: true })
  }
  function show() {
    menu.replaceChildren()
    items.forEach((label, i) => {
      const item = btn(
        menu,
        label,
        () => {
          close()
          if (i === index) return
          choose(i)
          run(fn, trigger.value, i)
        },
        'Check'
      )
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', String(index === i))
      item.tabIndex = -1
    })
    const box = trigger.getBoundingClientRect()
    menu.style.minWidth = box.width + 'px'
    menu.showPopover()
    const top = box.bottom + 4 + menu.offsetHeight < innerHeight ? box.bottom + 4 : box.top - menu.offsetHeight - 4
    menu.style.top = Math.max(6, top) + 'px'
    menu.style.left = big(box.left, 6, innerWidth - menu.offsetWidth - 6) + 'px'
    menu.children[index].focus()
  }
  trigger.onkeydown = (e) => {
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      show()
    }
  }
  menu.onkeydown = (e) => {
    if (e.key === 'Tab' || e.metaKey || e.ctrlKey) return close()
    const next = {
      ArrowUp: e.target.previousElementSibling || menu.lastChild,
      ArrowDown: e.target.nextElementSibling || menu.firstChild,
      Home: menu.firstChild,
      End: menu.lastChild
    }
    if (!next[e.key] && e.key !== 'Escape') return
    e.preventDefault()
    if (e.key === 'Escape') close()
    else next[e.key].focus()
  }
  Object.defineProperties(trigger, {
    selectedIndex: { get: () => index, set: choose },
    length: { get: () => items.length }
  })
  trigger.setItems = (list) => {
    items = list
    choose(0)
  }
  trigger.addItem = (s) => items.push(s)
  choose(0)
  return trigger
}
let choiceSequence = 0
function opt(p, items, fn, idx = 0) {
  let r = row(p)
  r.classList.add('switch')
  items.forEach((s, i) =>
    btn(
      r,
      s,
      (b) => {
        for (let e of r.children) e.classList.toggle('on', e === b)
        fn(i)
      },
      '',
      i === idx ? 'on' : ''
    )
  )
  return r
}
function range(p, min, max, value, step, fn, label) {
  let a = input(p, '', label, 'range')
  Object.assign(a, { min, max, step, value })
  a.oninput = () => fn(+a.value)
  return a
}
function ask(title, fields, action = '确定', description = '') {
  return new Promise((resolve) => {
    dialog.querySelector('h2').textContent = title
    let box = $('inputs'),
      f = dialog.querySelector('footer')
    box.replaceChildren()
    if (description) N(box, 'p', description)
    f.replaceChildren()
    let vals = fields.map(([s, v = '', long = false]) => {
      let l = N(box, 'label', s),
        a = N(l, long ? 'textarea' : 'input')
      a.value = v
      a.required = true
      if (long) a.rows = 4
      return a
    })
    function finish(ok) {
      if (ok && vals.some((v) => !v.value.trim())) {
        vals.find((v) => !v.value.trim()).focus()
        return
      }
      dialog.close()
      resolve(ok ? vals.map((v) => v.value.trim()) : null)
    }
    btn(f, '取消', () => finish(false))
    btn(f, action, () => finish(true), '', 'primary')
    dialog.querySelector('form').onsubmit = (e) => {
      e.preventDefault()
      finish(true)
    }
    dialog.oncancel = (e) => {
      e.preventDefault()
      finish(false)
    }
    dialog.showModal()
    vals[0]?.select()
  })
}
function tip(s) {
  clearTimeout(timer)
  let t = $('toast')
  t.textContent = s
  t.hidden = false
  timer = setTimeout(() => (t.hidden = true), 2450)
}
function dl(name, x, type = 'text/plain;charset=utf-8') {
  let a = D.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(x instanceof Blob ? x : new Blob([x], { type }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 45000)
}
const json = (name, v) => dl(name + '.json', JSON.stringify(v, null, 2), 'application/json')
function openFile(p, ext, fn, name = '打开', limit = 25) {
  let i = input(p, '', name, 'file')
  i.hidden = true
  i.accept = ext
  i.onchange = () => {
    let f = i.files[0]
    i.value = ''
    if (f)
      run(async () => {
        if (f.size > limit * 1048576) stop('此样板限 ' + limit + ' MB 内文件')
        await fn(f)
      })
  }
  return btn(p, name, () => i.click(), 'FolderOpen')
}
function title(p, t) {
  let b = N(p, 'b', t)
  b.title = t
  return b
}
function bar(p, t) {
  let b = div(p, 'bar')
  if (t) title(b, t)
  return b
}
const foot = (p) => N(p, 'footer'),
  scroll = (p, c = '') => div(p, 'scroll ' + c),
  paper = (p) => div(scroll(p), 'paper')
const size = (el, styles) => Object.assign(el.style, styles),
  time = (n) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + (n % 60).toFixed(1).padStart(4, '0'),
  format = (v) => Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
function drawerTop(t) {
  drawer.hidden = false
  drawer.trigger = D.activeElement
  drawer.replaceChildren()
  let h = row(drawer)
  N(h, 'h3', t)
  fill(h)
  ib(h, 'X', '关闭', () => dismiss())
}
const big = (v, min, max) => Math.max(min, Math.min(v, max)),
  url = (n, type) => URL.createObjectURL(new Blob([sample(n)], { type }))
function guardArchive(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let end = b.length - 22
  for (; end >= Math.max(0, b.length - 65558) && dv.getUint32(end, true) !== 0x06054b50; end--) {}
  if (end < 0 || end < Math.max(0, b.length - 65558)) stop('没有找到可用的压缩目录。')
  let count = dv.getUint16(end + 10, true),
    off = dv.getUint32(end + 16, true),
    total = 0,
    entries = []
  if (count > 500) stop('文件数量超过 500，建议在本机核对。')
  for (let j = 0; j < count; j++) {
    if (dv.getUint32(off, true) !== 0x02014b50) stop('目录信息不完整。')
    let size = dv.getUint32(off + 24, true),
      nl = dv.getUint16(off + 28, true),
      path = decode(b.slice(off + 46, off + 46 + nl))
    total += size
    if (size > 20000000 || total > 48000000) stop('解压内容超过样板限制。')
    if (dv.getUint16(off + 8, true) & 1) stop('文件受密码保护，请在本机核对。')
    if (
      path.includes('..' + '/') ||
      path.includes('\\') ||
      path.startsWith('/') ||
      path.includes(':') ||
      entries.some((e) => e.path === path)
    )
      stop('存在重复或异常文件名，请在本机核对。')
    if (!path.endsWith('/')) entries.push({ path, size })
    off += 46 + nl + dv.getUint16(off + 30, true) + dv.getUint16(off + 32, true)
  }
  return entries
}
function dismiss() {
  if (drawer.hidden) return false
  drawer.hidden = true
  drawer.replaceChildren()
  drawer.trigger?.focus({ preventScroll: true })
  return true
}
function highlight(n) {
  if (!n?.isConnected) return tip('内容已变化，请重新选择')
  n.closest('.page,main')
    ?.querySelectorAll('.located')
    .forEach((x) => x.classList.remove('located'))
  n.classList.add('located')
  n.scrollIntoView({ block: 'center', inline: 'nearest' })
}
function swatch(token) {
  return getComputedStyle(D.body)
    .getPropertyValue('--' + token)
    .trim()
}
function wheel(e) {
  const n = e.currentTarget
  if (n.scrollWidth > n.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    n.scrollLeft += e.deltaY
    e.preventDefault()
  }
}
function decorate(root) {
  root.querySelectorAll('.bar,footer,.tabs,.rail').forEach((n) => {
    if (n.dataset.scroll) return
    n.dataset.scroll = 'yes'
    const update = () => n.classList.toggle('fade', n.scrollWidth > n.clientWidth + n.scrollLeft + 2)
    n.onscroll = update
    n.onwheel = wheel
    new ResizeObserver(update).observe(n)
    update()
  })
}
