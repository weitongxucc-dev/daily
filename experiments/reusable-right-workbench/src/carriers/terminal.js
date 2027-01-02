mounts[8] = (p, k) => {
  const head = bar(p),
    search = input(head, '', '查找输出', 'search')
  fill(head)
  const menu = sel(
    head,
    ['核对订单', '验证修订'],
    () => {
      selected = null
      draw()
    },
    '切换终端'
  )
  ib(head, 'Plus', '新建终端', () => {
    menu.addItem('核对副本 ' + (menu.length - 1))
    menu.selectedIndex = menu.length - 1
    selected = null
    draw()
  })
  const split = div(p, 'split'),
    rail = div(split, 'rail'),
    area = scroll(split, 'term'),
    f = foot(p)
  const runs = k.project.runs,
    jobs = new Map()
  let selected = null
  if (k.project.demo)
    runs.push({
      id: 'delay',
      channel: 0,
      title: '首笔退款 · M182',
      lines: [
        '申请 10:00:00　入库 10:00:02',
        '通知送达 10:08:00　另等 478 秒',
        '提示不符 · 页面将入库当作送达',
        '金额异常 · 实付 120 元，应退 140 元'
      ]
    })
  const start = btn(f, '运行核对', go, 'Play', 'primary')
  const stop = btn(f, '停止', () => halt(menu.selectedIndex), 'Square')
  const ticker = sm(f, '')
  fill(f)
  ib(f, 'Copy', '复制输出', async () => {
    const text = area.innerText
    if (!navigator.clipboard) return tip('请选中文字后复制')
    await navigator.clipboard.writeText(text)
    tip('已复制')
  })
  ib(f, 'Eraser', '清空显示', () => {
    area.replaceChildren()
    blank(area, '显示已清空，可从轨迹重新定位')
  })
  search.oninput = draw
  function jump(id) {
    const record = runs.find((r) => r.id === id)
    if (!record) return tip('找不到这段输出')
    menu.selectedIndex = record.channel
    search.value = ''
    selected = id
    draw()
    highlight(area.querySelector('.chosen'))
  }
  k.jump = jump
  function draw() {
    const channel = menu.selectedIndex
    rail.replaceChildren()
    area.replaceChildren()
    N(rail, 'b', '执行轨迹')
    const job = jobs.get(channel)
    start.disabled = !!job || !k.orders.length
    stop.disabled = !job
    ticker.textContent = job ? '已检查 ' + job.count + ' 笔' : ''
    for (const record of runs.filter((r) => r.channel === channel)) {
      btn(rail, record.title, () => jump(record.id), '', selected === record.id ? 'on' : '')
      const lines = record.lines.filter((s) => s.includes(search.value))
      if (!lines.length) continue
      const block = div(area, 'block' + (selected === record.id ? ' chosen located' : ''))
      N(block, 'b', record.title)
      N(block, 'pre', lines.join('\n'), 'code')
      btn(block, '引用报错块', () => k.cite(8, record.title, lines.join('\n'), () => jump(record.id)), 'Quote', 'link')
      btn(block, '旁开预览页', () => k.open(6, 'preview', true), 'ArrowUpRight')
    }
    if (!area.children.length)
      blank(area, search.value ? '没有匹配行' : k.orders.length ? '运行后在这里查看核对结果' : '项目中还没有可核对的订单')
  }
  function halt(channel) {
    const job = jobs.get(channel)
    if (!job) return
    clearInterval(job.timer)
    jobs.delete(channel)
    job.record.lines.push('已停止')
    draw()
  }
  function go() {
    const channel = menu.selectedIndex
    if (jobs.has(channel) || !k.orders.length) return
    const record = { id: runs.length, channel, title: '持续复核 ' + runs.length, lines: ['按原始订单循环核对'] }
    runs.push(record)
    search.value = ''
    selected = null
    const job = { count: 0, record }
    jobs.set(channel, job)
    draw()
    job.timer = setInterval(() => {
      const r = k.orders[1 + (job.count % (k.orders.length - 1))]
      const amount = channel === 1 ? Math.min(+r[2], +r[3]) : +r[3]
      record.lines.push(
        ++job.count + '　' + r[0] + '　' + (amount > +r[2] ? '超过实付 ' + (amount - r[2]) + ' 元' : '未超过实付')
      )
      if (record.lines.length > 150) {
        record.lines.splice(1, 1)
        record.lines[0] = '仅显示最近 149 条'
      }
      if (k.live() && menu.selectedIndex === channel && p.clientHeight) {
        const top = area.scrollTop,
          tail = area.scrollHeight - area.clientHeight - top < 36
        draw()
        area.scrollTop = !selected && tail ? area.scrollHeight : top
      }
      if (job.count % 5 === 0) k.center.progress(record.id)
    }, 1000)
  }
  k.restore = () => {
    if (jobs.size) draw()
  }
  draw()
}
