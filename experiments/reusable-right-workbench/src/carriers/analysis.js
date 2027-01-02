mounts[4] = (p, k) => {
  const rawRows = k.orders
  let h = bar(p, '退款核对 · 原始快照')
  fill(h)
  let shop = sel(h, ['全部门店', '东街', '西路'], draw, '门店')
  let measure = sel(h, ['异常笔数', '差额合计'], draw, '口径'),
    area = paper(p),
    picked = ''
  ib(h, 'Download', '导出当前明细', () => dl('异常明细.csv', toCSV([rawRows[0], ...detail()])))
  function records() {
    return rawRows.slice(1).filter((r) => !shop.selectedIndex || r[1] === shop.value)
  }
  function detail() {
    return records().filter((r) => +r[3] !== +r[2] && (!picked || picked === r[5]))
  }
  function draw() {
    area.replaceChildren()
    let all = records(),
      bad = all.filter((r) => +r[3] !== +r[2])
    sm(area, '12 月 21 日至 26 日　·　' + shop.value)
    N(area, 'h1', all.length + ' 笔退款中，' + bad.length + ' 笔金额不一致')
    N(area, 'p', '按订单逐笔比较实付与应退，差额合计 ' + bad.reduce((s, r) => s + (+r[3] - r[2]), 0) + ' 元。', 'muted')
    let rows = [...new Set(all.map((r) => r[5]))].map((day) => [
      day,
      bad.filter((r) => r[5] === day).reduce((a, r) => a + (measure.selectedIndex ? +r[3] - r[2] : 1), 0)
    ])
    let chart = div(area, 'chart'),
      max = Math.max(1, ...rows.map((v) => v[1]))
    for (let [day, val] of rows) {
      let b = btn(
        chart,
        '',
        () => {
          picked = day === picked ? '' : day
          draw()
        },
        '',
        picked === day ? 'hot' : '',
        day
      )
      N(b, 'b', val)
      div(b, 'column').style.height = (val / max) * 75 + 1 + '%'
      sm(b, day)
    }
    let r = row(area)
    N(r, 'h3', (picked || '全部日期') + ' · 异常订单')
    fill(r)
    if (picked)
      btn(r, '清除日期', () => {
        picked = ''
        draw()
      })
    let det = detail()
    if (!det.length) blank(area, '当天没有异常金额')
    else grid(scroll(area), [rawRows[0], ...det], (i) => k.open(3, rawRows.indexOf(det[i - 1]) + 1))
    sm(area, '点柱子筛选，点订单回到原表。')
    let line = div(area, 'line')
    btn(
      line,
      '引用本组数据',
      () => {
        let day = picked,
          m = shop.selectedIndex
        k.cite(4, shop.value + ' ' + (day || '全部'), det.length + ' 笔金额不一致', () => {
          picked = day
          shop.selectedIndex = m
          draw()
        })
      },
      'Link'
    )
  }
  draw()
}
