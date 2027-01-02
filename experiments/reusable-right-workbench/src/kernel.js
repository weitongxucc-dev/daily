function workbench(project, registry) {
  const root = div(null, 'workspace'),
    main = N(root, 'main'),
    divider = div(root, 'divider'),
    dock = div(root, 'dock')
  const header = N(dock, 'header'),
    tabs = div(header, 'tabs'),
    stage = div(dock, 'stage'),
    home = scroll(stage, 'launcher')
  const order = [],
    recent = [],
    instances = new Map()
  let current = null,
    opened = false,
    full = false,
    ratio = 0.5,
    returnFocus,
    positions,
    dragged
  const live = () => root.isConnected
  const api = {
    project,
    root,
    main,
    registry,
    show,
    open,
    launch,
    toggle,
    layout,
    manual,
    hide,
    key,
    tray,
    attach,
    live,
    get visible() {
      return opened
    },
    get active() {
      return current
    },
    get wide() {
      return root.classList.contains('wide')
    }
  }
  const center = createCenter(api)
  const ui = buildLauncher(api, home)
  tabs.setAttribute('role', 'tablist')
  ib(header, 'Plus', '打开启动台', launch)
  const excerpts = btn(header, '0', tray, 'NotebookPen', 'tray', '摘录')
  const external = ib(header, 'ExternalLink', '用本机应用打开', () => {
    drawerTop('用本机应用打开')
    N(drawer, 'p', '离线版可以下载副本，再从本机打开。这里不会写回原件。')
    const t = current
    btn(
      drawer,
      '下载副本',
      () => {
        dismiss()
        t.api.export ? t.api.export() : dl(t.file.title, t.file.data || sample(t.file.title), 'application/octet-stream')
      },
      'Download',
      'primary'
    )
  })
  const expand = ib(header, 'Maximize2', '全宽展开', () => {
    if (innerWidth <= 851 || root.clientWidth < 800) return collapse()
    manual()
    full = !full
    layout(true)
  })
  const back = btn(
    header,
    '返回对话',
    () => {
      center.switchView(0)
      collapse()
    },
    'ArrowLeft',
    'back'
  )
  ib(header, 'X', '收起工作台', collapse)
  Object.assign(api, { center, ui })
  function manual() {
    project.following = false
    center.followState()
  }
  function save() {
    if (opened && current?.ready) current.state = current.def.captureState(current)
  }
  function hide() {
    save()
    manual()
    positions = snapshot(root)
    dismiss()
    $('toast').hidden = true
    $('toast').replaceChildren()
    $('inputs').replaceChildren()
    dialog.querySelector('h2').replaceChildren()
    root.querySelectorAll('audio,video').forEach((n) => n.pause())
    root.remove()
  }
  function show() {
    $('app').append(root)
    layout(true)
    resume(positions)
    redraw()
    if (opened && current?.ready) current.def.restoreState(current, current.state)
  }
  function layout(instant = false) {
    if (!live()) return
    $('app').classList.toggle('mini', mini || innerWidth < 800 || (opened && innerWidth - 220 < 920))
    if (instant) root.classList.add('instant')
    const w = root.clientWidth,
      auto = innerWidth <= 851 || w < 800,
      wide = opened && (full || auto)
    const px = auto || full ? '100%' : big(w * ratio, Math.max(380, 0.45 * w), Math.min(0.55 * w, w - 400))
    root.style.setProperty('--right', typeof px === 'number' ? px + 'px' : px)
    root.classList.toggle('opened', opened)
    root.classList.toggle('wide', wide)
    divider.hidden = !opened || wide
    divider.setAttribute('aria-valuenow', Math.round(ratio * 100))
    main.inert = wide
    dock.inert = !opened
    center.toggle.setAttribute('aria-expanded', String(opened))
    center.toggle.title = opened ? '收起工作台' : '展开工作台'
    center.toggle.setAttribute('aria-label', center.toggle.title)
    back.hidden = !auto
    expand.hidden = auto
    expand.title = full ? '缩回右栏' : '全宽展开'
    expand.setAttribute('aria-label', expand.title)
    expand.replaceChildren(icon(full ? 'Minimize2' : 'Maximize2'))
    header.title = wide ? project.name : ''
    if (instant) {
      void root.offsetWidth
      root.classList.remove('instant')
    }
  }
  function reveal() {
    if (!opened) {
      returnFocus = D.activeElement
      opened = true
      layout()
    }
  }
  function collapse() {
    if (!opened) return
    save()
    manual()
    dismiss()
    current?.api.escape?.()
    opened = false
    full = false
    layout()
    const focus = returnFocus?.isConnected && main.contains(returnFocus) && returnFocus.offsetWidth ? returnFocus : center.toggle
    focus.focus({ preventScroll: true })
  }
  function toggle() {
    if (opened) collapse()
    else if (current) open(current.file)
    else launch()
  }
  function launch() {
    manual()
    dismiss()
    save()
    reveal()
    current = null
    redraw()
    ui.search.value = ''
    ui.refresh()
    ui.search.focus({ preventScroll: true })
  }
  function attach(ref) {
    if (!live()) return
    if (!project.pending.includes(ref)) project.pending.push(ref)
    center.switchView(0)
    center.renderRefs()
    if (api.wide) collapse()
    center.input.focus({ preventScroll: true })
  }
  function tray() {
    showExcerpts(project, count, attach)
  }
  function count() {
    excerpts.querySelector('span').textContent = project.refs.length
  }
  const { mount, load } = carrierHost(api, stage, instances, pin, update, count)
  async function open(target, anchor, keep = false, automatic = false) {
    if (!live()) return
    const file = typeof target === 'number' ? project.files.find((f) => f.id === target) : target
    if (!file) return tip('当前项目没有这份材料')
    const def = registry.get(file.id)
    if (current && current.file.key !== file.key) current.api.escape?.()
    if (!automatic) manual()
    dismiss()
    save()
    reveal()
    let t = instances.get(file.key) || mount(file, def)
    if (!order.includes(t)) {
      const replace = order.find((x) => !x.pinned && !x.dirty)
      if (!t.pinned && !keep && anchor == null && replace) remove(replace)
      order.push(t)
    }
    if (keep || anchor != null) t.pinned = true
    current = t
    touch(t)
    redraw()
    t.loading ??= load(t)
    await t.loading
    if (!live() || current !== t || !opened || !t.ready) return
    def.restoreState(t, t.state)
    if (anchor != null) await def.focusAnchor(t, anchor)
    return t.api
  }
  function touch(t) {
    if (recent.includes(t)) recent.splice(recent.indexOf(t), 1)
    recent.push(t)
  }
  function remove(t) {
    order.splice(order.indexOf(t), 1)
    recent.splice(recent.indexOf(t), 1)
    t.root.hidden = true
    t.root.querySelectorAll('audio,video').forEach((n) => n.pause())
  }
  function close(t) {
    manual()
    if (current === t) save()
    remove(t)
    if (t.file.temporary && !t.dirty) {
      instances.delete(t.file.key)
      t.api.dispose?.()
      t.root.remove()
    }
    if (t.dirty) tip('草稿仅在本次窗口保留，重新打开可继续编辑')
    if (current !== t) return redraw()
    current = null
    if (recent.length) open(recent.at(-1).file)
    else launch()
  }
  function update(t) {
    if (!t.tab) return
    t.tab.classList.toggle('preview', !t.pinned)
    t.tab.classList.toggle('dirty', t.dirty)
  }
  function pin(t) {
    t.pinned = true
    update(t)
  }
  function move(t, i) {
    manual()
    pin(t)
    order.splice(order.indexOf(t), 1)
    order.splice(i, 0, t)
    redraw()
    t.tab.firstChild.focus()
  }
  function redraw() {
    tabs.replaceChildren()
    home.hidden = !!current
    external.hidden = !current?.def.exportable
    if (!current && !order.length) sm(tabs, '工作台')
    for (const t of order) {
      t.root.hidden = current !== t
      const item = (t.tab = div(tabs, 'tab' + (current === t ? ' active' : '')))
      item.dataset.key = t.file.key
      item.draggable = true
      const b = btn(
        item,
        t.file.title,
        () => {
          if (t === current) manual()
          else open(t.file)
        },
        t.def.icon,
        'tabName'
      )
      b.setAttribute('role', 'tab')
      b.setAttribute('aria-selected', String(t === current))
      b.ondblclick = () => pin(t)
      b.onmousedown = (e) => {
        if (e.detail === 2) pin(t)
      }
      b.onkeydown = (e) => {
        if (e.key === 'Delete') return close(t)
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
        e.preventDefault()
        const i = big(order.indexOf(t) + (e.key === 'ArrowLeft' ? -1 : 1), 0, order.length - 1)
        if (e.altKey) move(t, i)
        else {
          const other = order[i]
          open(other.file)
          other.tab.firstChild.focus()
        }
      }
      ib(item, 'X', '关闭 ' + t.file.title, () => close(t))
      item.ondragstart = (e) => {
        dragged = t
        e.dataTransfer.setData('text/plain', t.file.title)
        pin(t)
      }
      item.ondragover = (e) => {
        if (dragged) e.preventDefault()
      }
      item.ondrop = (e) => {
        e.preventDefault()
        if (dragged) move(dragged, order.indexOf(t))
        dragged = null
      }
      item.ondragend = () => (dragged = null)
      update(t)
    }
    current?.tab.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    decorate(header)
  }
  function key(e) {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || dialog.open) return
    if (e.key === 'Escape') {
      if (dismiss() || current?.api.escape?.()) return
      if (full) {
        full = false
        layout(true)
      } else collapse()
    } else if (e.metaKey || e.ctrlKey) {
      if (e.key === '\\' || e.code === 'Backslash') toggle()
      else if (e.key.toLowerCase() === 'k') launch()
      else if (e.key.toLowerCase() === 'b') {
        mini = !mini
        layout(true)
      } else return
      e.preventDefault()
    }
  }
  bindDivider(
    root,
    divider,
    manual,
    () => ratio,
    (value) => {
      ratio = value
      layout(true)
    }
  )
  for (const evt of ['pointerdown', 'wheel', 'input', 'keydown'])
    dock.addEventListener(evt, manual, { capture: true, passive: true })
  return api
}
