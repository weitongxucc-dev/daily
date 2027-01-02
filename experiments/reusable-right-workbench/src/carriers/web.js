mounts[6] = (p, k) => {
  const h = bar(p, '收银台 · 离线预览')
  if (!k.project.demo || k.file.offline) {
    h.firstChild.textContent = '网页预览'
    blank(p, '离线状态下无法访问这个网页。没有向外部发送信息。')
    btn(h, '返回启动台', () => p.closest('.dock').querySelector('[aria-label=打开启动台]').click(), 'ArrowLeft')
    return
  }
  fill(h)
  let mode = 0,
    fixed = false
  const choices = opt(h, ['操作', '点选', '框选'], (i) => {
    mode = i
    box.hidden = true
    canvas.classList.toggle('drawing', i === 2)
    canvas.classList.toggle('picking', i === 1)
  })
  const area = scroll(p, 'web'),
    canvas = div(area, 'store'),
    box = div(canvas, 'mark')
  box.hidden = true
  div(canvas, 'shophead', '山屿商店　 /　门店退款')
  const form = div(canvas, 'bill')
  N(form, 'h2', '退款确认')
  sm(form, '订单 M182　·　东街店')
  const values = []
  for (const [s, v] of [
    ['商品合计', '¥ 140.00'],
    ['优惠抵扣', '− ¥ 20.00'],
    ['实付金额', '¥ 120.00'],
    ['应退金额', '¥ 140.00'],
    ['通知送达', '2 秒']
  ]) {
    const line = div(form, 'line')
    N(line, 'span', s)
    fill(line)
    values.push(N(line, 'b', v))
  }
  input(form, '', '填写核对备注')
  const message = N(form, 'p', '', 'warn')
  btn(
    form,
    '核对退款',
    () => {
      message.textContent = fixed ? '金额与实付一致，未发起退款。' : '退款金额超过订单实付金额，请核对。'
    },
    '',
    'primary'
  )
  N(form, 'h3', '处理记录')
  for (const [s, t] of [
    ['申请退款', '10:00:00'],
    ['系统入库', '10:00:02'],
    ['通知送达', '10:08:00']
  ]) {
    const line = div(form, 'line')
    N(line, 'span', s)
    fill(line)
    N(line, 'time', t)
  }
  const footer = foot(p)
  sm(footer, '仅预览 · 不连接门店')
  fill(footer)
  btn(
    footer,
    '查看修订稿',
    (b) => {
      fixed = !fixed
      box.hidden = true
      setButtonLabel(b, fixed ? '查看原稿' : '查看修订稿')
      values[3].textContent = fixed ? '¥ 120.00' : '¥ 140.00'
      values[4].textContent = fixed ? '8 分钟' : '2 秒'
      message.textContent = ''
    },
    'RefreshCw'
  )
  function exit() {
    choices.firstChild.click()
  }
  k.escape = () => {
    if (mode) {
      exit()
      return true
    }
  }
  k.jump = () => {
    area.scrollTop = 0
  }
  async function note(rect, label, target) {
    const rev = fixed,
      y = area.scrollTop
    paint(box, rect)
    const r = await ask('批注 · ' + label, [['修改建议', '', true]], '引用到主对话')
    if (!r) {
      box.hidden = true
      return
    }
    exit()
    k.cite(6, '网页 · ' + label, r[0], () => {
      if (fixed !== rev) return tip('预览版本已改变，请重新核对')
      area.scrollTop = y
      if (target) highlight(target)
      else paint(box, rect)
    })
  }
  canvas.addEventListener(
    'click',
    (e) => {
      if (!mode) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const n = e.target.closest('.line,button,h2,.shophead')
      if (!n || mode !== 1) return
      const a = n.getBoundingClientRect(),
        b = canvas.getBoundingClientRect()
      run(
        note,
        [(a.x - b.x) / b.width, (a.y - b.y) / b.height, a.width / b.width, a.height / b.height],
        n.innerText.replaceAll('\n', ' '),
        n
      )
    },
    true
  )
  rectTool(
    canvas,
    box,
    () => mode === 2,
    (loc) => note(loc, '收银台框选区域')
  )
}
