mounts[9] = (p, k) => {
  const rawRows = k.orders
  if (!k.project.demo) {
    bar(p, '旁白追问')
    blank(p, '暂无可核对的资料，可以先记下问题。')
    const draft = N(p, 'textarea')
    draft.placeholder = '写下问题…'
    draft.oninput = () => k.dirty(!!draft.value)
    return
  }
  let h = bar(p, '旁白 · 离线数据问答'),
    threads = [[], []],
    drafts = ['', ''],
    i = 0,
    cancel = null
  fill(h)
  let model = sel(h, ['双角色复核', '仅数据核对'], () => {}, '演示角色')
  let r = bar(p)
  const switches = opt(r, ['旁白一', '旁白二'], (idx) => {
    drafts[i] = field.value
    i = idx
    field.value = drafts[i]
    draw()
  })
  fill(r)
  sm(r, '仅查询示例订单')
  let a = scroll(p),
    out = div(a, 'paper chat'),
    below = div(p, 'chatbottom'),
    composer = div(below, 'composer'),
    field = N(composer, 'textarea')
  field.rows = 1
  field.placeholder = '输入订单号，例如 M182'
  field.setAttribute('aria-label', '旁白输入')
  let controls = row(composer)
  sm(controls, '仅本次追问')
  fill(controls)
  let send = btn(controls, '核对', () => (cancel ? cancel() : submit()), 'Send', 'primary')
  field.addEventListener('input', () => k.dirty(!!field.value))
  function resize() {
    field.style.height = 'auto'
    field.style.height = Math.min(field.scrollHeight + 4, 180) + 'px'
  }
  field.oninput = resize
  field.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault()
      if (!cancel) submit()
    }
  }
  function draw() {
    let wasBottom = a.scrollHeight - a.clientHeight - a.scrollTop < 70,
      top = a.scrollTop
    out.replaceChildren()
    resize()
    if (!threads[i].length) {
      N(out, 'h1', '要核对哪笔订单？')
      for (let x of ['M182', 'M173', 'M191'])
        btn(
          out,
          x,
          () => {
            field.value = x
            submit()
          },
          'Search'
        )
    }
    for (let t of threads[i]) {
      div(out, 'bubble', t.q)
      for (let o of t.a) {
        let b = div(out, 'answer')
        N(b, 'b', o.bot)
        let details = N(b, 'details')
        N(details, 'summary', o.step, o.pending ? 'glint' : 'muted')
        N(details, 'p', o.note, 'muted')
        N(b, 'p', o.reply)
        if (o.reply && !o.pending) {
          let r = row(b)
          btn(
            r,
            '带回草稿',
            () => {
              let sel = getSelection()
              let text = b.contains(sel.anchorNode) && b.contains(sel.focusNode) && sel.toString() ? sel.toString() : o.reply
              k.cite(9, o.bot + ' · ' + t.q, text, () => {
                switches.children[threads.findIndex((v) => v.includes(t))].click()
                highlight(out.querySelectorAll('.answer')[threads[i].flatMap((turn) => turn.a).indexOf(o)])
              })
            },
            'ArrowLeft'
          )
          if (o.n) btn(r, '看原表', () => k.open(3, o.n), 'Table2')
        }
      }
    }
    a.scrollTop = wasBottom ? a.scrollHeight : top
  }
  async function submit() {
    if (cancel || !field.value.trim()) return
    let q = field.value.trim(),
      n = rawRows.findIndex((r) => r[0] === q.toUpperCase()),
      pos = i,
      turn = { q, a: [] },
      multi = !model.selectedIndex,
      stopped = false
    threads[pos].push(turn)
    k.dirty(false)
    field.value = ''
    setButtonLabel(send, '停止')
    cancel = () => {
      stopped = true
    }
    let r = rawRows[n]
    let ops =
      n > 0
        ? [
            [
              '数据核对',
              '读取原始订单第 ' + (n + 1) + ' 行',
              '实付 ' + r[2] + ' 元，应退 ' + r[3] + ' 元，差额 ' + (+r[3] - r[2]) + ' 元。'
            ],
            [
              '复核员',
              '对照实付上限',
              +r[3] > +r[2] ? '这笔订单超过实付上限，请再核对优惠抵扣 ' + r[4] + ' 元。' : '此样本未超过实付，仍需核对实际到账。'
            ]
          ]
        : [['数据核对', '精确匹配订单号', '未找到该订单。这个离线样例只接受示例表中的完整订单号。']]
    for (let [bot, note, str] of ops.slice(0, multi ? 2 : 1)) {
      let o = { bot, note, n: n > 0 ? n + 1 : null, step: '正在核对', pending: true, reply: '' }
      turn.a.push(o)
      draw()
      await new Promise((r) => setTimeout(r, 460))
      for (let j = 0; j < str.length && !stopped; j += 3) {
        o.reply += str.slice(j, j + 3)
        if (i === pos) {
          let last = out.querySelector('.answer:last-child>p')
          if (last) last.textContent = o.reply
          if (a.scrollHeight - a.clientHeight - a.scrollTop < 70) a.scrollTop = a.scrollHeight
        }
        await new Promise((r) => setTimeout(r, 54))
      }
      o.step = stopped ? '已停止' : '查看核对过程'
      o.pending = false
      if (i === pos) draw()
      if (stopped) break
    }
    cancel = null
    setButtonLabel(send, '核对')
  }
  draw()
}
