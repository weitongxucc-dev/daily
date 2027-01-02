mounts[2] = async (p, k) => {
  let head = bar(p),
    name = title(head, ''),
    state,
    idx = 0,
    zoom = 1,
    stamp = 0
  fill(head)
  openFile(head, '.pdf,.docx,.jpg,.jpeg,.png', k.importFile)
  let controls = bar(p),
    prev = ib(controls, 'ChevronLeft', '上一页', () => go(idx - 1)),
    count = N(controls, 'span'),
    next = ib(controls, 'ChevronRight', '下一页', () => go(idx + 1))
  ib(controls, 'Minus', '缩小', () => {
    zoom = Math.max(0.5, zoom - 0.2)
    run(render)
  })
  let pct = btn(controls, '适宽', () => {
    zoom = 1
    run(render)
  })
  ib(controls, 'Plus', '放大', () => {
    zoom = Math.min(2.6, zoom + 0.2)
    run(render)
  })
  fill(controls)
  let q = input(controls, '', '查找原文', 'search')
  q.style.width = '124px'
  q.onkeydown = (e) => {
    if (e.key === 'Enter') find()
  }
  ib(controls, 'Search', '查找', find)
  let area = scroll(p, 'gray'),
    sheet = div(area, 'pdf'),
    f = foot(p),
    status = sm(f, ''),
    notes = []
  function go(n) {
    if (!state || n < 0 || n >= state.items.length) return
    idx = n
    run(render)
  }
  function find() {
    if (!state) return
    let needle = q.value.trim()
    if (!needle) return q.focus()
    for (let i = 1; i <= state.items.length; i++) {
      let j = (idx + i) % state.items.length
      if (state.items[j].replaceAll(' ', '').includes(needle.replaceAll(' ', ''))) {
        idx = j
        run(render)
        tip('已定位至第 ' + (j + 1) + ' 页')
        return
      }
    }
    tip('未找到匹配文字')
  }
  let showing = false,
    renderedPage = -1
  async function render() {
    let seq = ++stamp,
      j = idx
    count.textContent = j + 1 + ' / ' + state.items.length
    prev.disabled = j === 0
    next.disabled = j + 1 === state.items.length
    setButtonLabel(pct, zoom === 1 ? '适宽' : Math.round(zoom * 100) + '%')
    let text = state.items[j]
    status.textContent = state.pdf
      ? text.trim()
        ? '第 ' + (j + 1) + ' 页 · 可查文字'
        : '未解析，需人工核对'
      : state.img
        ? '扫描图 · 未提取文字'
        : 'Word · 重排正文'
    const width = Math.max(240, Math.min(780, area.clientWidth - 42) * zoom)
    // Keep the old page and its scroll range live until the next frame is complete.
    sheet.setAttribute('aria-busy', 'true')
    try {
      const content = D.createDocumentFragment()
      if (showing || (!state.pdf && !state.img)) {
        let a = div(content, 'paper')
        a.style.fontSize = 14 * zoom + 'px'
        if (!text.trim()) blank(a, '未解析，需人工核对')
        else
          text.split('\n').forEach((s, n) => {
            let e = N(a, !n ? 'h2' : 'p', s)
            if (q.value && s.includes(q.value)) e.classList.add('focus')
          })
      } else if (!state.img) {
        let pg = await state.pdf.getPage(j + 1)
        if (seq !== stamp) return
        let vp = pg.getViewport({ scale: (width / pg.getViewport({ scale: 1 }).width) * 1.65 })
        let can = N(content, 'canvas')
        can.width = vp.width
        can.height = Math.min(vp.height, 7500)
        await pg.render({ canvasContext: can.getContext('2d'), viewport: vp }).promise
      }
      if (seq !== stamp) return
      // Sample immediately before committing so scrolling during PDF rendering is respected.
      const { scrollTop, scrollLeft } = area
      sheet.style.width = width + 'px'
      sheet.replaceChildren(state.img || content)
      area.scrollTop = renderedPage === j ? scrollTop : 0
      area.scrollLeft = renderedPage === j ? scrollLeft : 0
      renderedPage = j
    } finally {
      if (seq === stamp) sheet.removeAttribute('aria-busy')
    }
  }
  async function read(n, b) {
    let st = { items: [], name: n }
    if (n.toLowerCase().endsWith('.pdf')) {
      let doc = await pdfjs.getDocument({ data: b.slice(), isEvalSupported: false, useSystemFonts: true }).promise
      if (doc.numPages > 120) stop('此样板一次打开 120 页以内的 PDF。')
      st.pdf = doc
      for (let j = 1; j <= doc.numPages; j++) {
        let tc = await (await doc.getPage(j)).getTextContent()
        st.items.push(tc.items.map((t) => (t.str || '') + (t.hasEOL ? '\n' : '')).join(''))
      }
    } else if (n.toLowerCase().endsWith('.docx')) {
      guardArchive(b)
      st.items = [(await mammoth.extractRawText({ arrayBuffer: b.slice().buffer })).value]
    } else if (/\.(png|jpg|jpeg)$/i.test(n)) {
      st.img = new Image()
      st.img.src = URL.createObjectURL(new Blob([b]))
      try {
        await st.img.decode()
      } finally {
        URL.revokeObjectURL(st.img.src)
      }
      st.items = ['']
    } else stop('请选择 PDF、DOCX 或扫描图。')
    state = st
    name.textContent = name.title = n
    idx = 0
    zoom = 1
    showing = false
    switcher.hidden = !state.pdf
    setButtonLabel(switcher, '提取文字')
    await render()
  }
  let switcher = btn(
    head,
    '提取文字',
    (b) => {
      showing = !showing
      setButtonLabel(b, showing ? '原版页面' : '提取文字')
      return render()
    },
    'TextSearch'
  )
  fill(f)
  btn(
    f,
    '批注',
    async () => {
      let ob = state,
        j = idx,
        selection = sheet.contains(getSelection().anchorNode) ? getSelection().toString() : ''
      let r = await ask('在当前材料上批注', [['批注内容', selection, true]], '引用到主对话')
      if (!r) return
      let label = ob.name + (ob.pdf ? ' · 第 ' + (j + 1) + ' 页' : '')
      notes.push(label + '\n' + r[0])
      k.cite(2, label, r[0], () => {
        state = ob
        name.textContent = ob.name
        switcher.hidden = !ob.pdf
        showing = false
        setButtonLabel(switcher, '提取文字')
        go(j)
      })
    },
    'MessageSquarePlus',
    'primary'
  )
  ib(f, 'Download', '导出文字和批注', () => dl('阅读摘录.md', state.items.join('\n\n---\n\n') + '\n\n' + notes.join('\n\n')))
  k.read = read
  await read(k.file.title, k.file.data || sample(k.file.title))
  new ResizeObserver(() => {
    if (p.clientWidth && state) run(render)
  }).observe(area)
}
