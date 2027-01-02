mounts[11] = (p, k) => {
  let nodes = [
      [130, 260, '选择原订单'],
      [373, 260, '是否使用优惠券'],
      [628, 132, '扣除优惠'],
      [628, 388, '核对原价'],
      [886, 260, '确认实付上限']
    ],
    edges = [
      [0, 1, ''],
      [1, 2, '是'],
      [1, 3, '否'],
      [2, 4, ''],
      [3, 4, '']
    ],
    idx = 1,
    zoom = 1
  if (!k.project.demo) {
    nodes = [[200, 200, '起点']]
    edges = []
    idx = 0
  }
  let h = bar(p, k.project.demo ? '全额退款 · 现场流程' : '流程画布')
  fill(h)
  ib(h, 'Minus', '缩小', () => {
    zoom = Math.max(0.5, zoom - 0.2)
    draw()
  })
  ib(h, 'Plus', '放大', () => {
    zoom = Math.min(2.5, zoom + 0.2)
    draw()
  })
  btn(
    h,
    '新增连线',
    async () => {
      const targets = nodes.map((n, i) => [i, n[2]]).filter(([j]) => j !== idx && !edges.some(([a, b]) => a === idx && b === j))
      if (!targets.length) return tip('已连接所有节点')
      drawerTop('从「' + nodes[idx][2] + '」连接到')
      for (const [j, name] of targets)
        btn(
          div(drawer, 'line'),
          name,
          () => {
            edges.push([idx, j, ''])
            dismiss()
            k.dirty(true)
            draw()
          },
          'ArrowRight'
        )
    },
    'GitBranch'
  )
  btn(
    h,
    '导出 SVG',
    () => dl(k.project.demo ? '退款流程.svg' : '流程.svg', new XMLSerializer().serializeToString(svg), 'image/svg+xml'),
    'Download'
  )
  let area = scroll(p, 'dots'),
    ns = 'http://www.w3.org/2000/svg'
  function el(t, parent, a = {}, s = '') {
    let t1 = D.createElementNS(ns, t)
    parent.append(t1)
    Object.entries(a).forEach(([k, v]) => t1.setAttribute(k, v))
    t1.textContent = s
    return t1
  }
  let svg = el('svg', area, { viewBox: '0 0 1020 560' }),
    drag = null,
    f = foot(p),
    label = input(f, nodes[idx][2], '节点名称')
  label.maxLength = 10
  label.oninput = () => {
    if (label.value.trim()) {
      k.dirty(true)
      nodes[idx][2] = label.value
      draw()
    }
  }
  btn(
    f,
    '添加后续',
    async () => {
      let a = await ask('下一步', [['节点名'], ['连线说明', '继续']])
      if (a) {
        let [x, y] = nodes[idx]
        k.dirty(true)
        edges.push([idx, nodes.length, a[1].slice(0, 8)])
        idx = nodes.length
        nodes.push([x > 720 ? x - 170 : x + 185, y > 350 ? y - 110 : y + 110, a[0].slice(0, 10)])
        label.value = nodes[idx][2]
        draw()
      }
    },
    'Plus'
  )
  fill(f)
  sm(f, '拖动节点调整位置')
  ib(f, 'Link', '引用节点', () => {
    let i = idx
    k.cite(11, '节点 ' + (i + 1), nodes[i][2], () => {
      idx = i
      label.value = nodes[i][2]
      draw()
      highlight(svg.querySelectorAll('g')[i])
    })
  })
  function draw() {
    svg.replaceChildren()
    svg.style.width = Math.max(880, area.clientWidth) * zoom + 'px'
    let defs = el('defs', svg),
      arrow = el('marker', defs, {
        id: 'tip',
        viewBox: '0 0 10 10',
        refX: 9,
        refY: 5,
        markerWidth: 7,
        markerHeight: 7,
        orient: 'auto'
      })
    el('path', arrow, { d: 'M0 0L10 5L0 10Z', fill: swatch('mut') })
    for (let [i, j, t] of edges) {
      let [x, y] = nodes[i],
        [u, v] = nodes[j],
        s = u > x ? 1 : -1,
        m = (x + u) / 2
      el('path', svg, {
        d: 'M' + (x + s * 92) + ' ' + y + ' C' + m + ' ' + y + ' ' + m + ' ' + v + ' ' + (u - s * 94) + ' ' + v,
        stroke: swatch('mut'),
        'stroke-width': 2,
        fill: 'none',
        'marker-end': 'url(#tip)'
      })
      el('text', svg, { x: m + 10, y: (y + v) / 2 - 7, 'font-size': 15, fill: swatch('fg') }, t)
    }
    nodes.forEach(([x, y, t], i) => {
      let g = el('g', svg, { transform: 'translate(' + x + ' ' + y + ')', cursor: 'grab' })
      el('rect', g, {
        x: -90,
        y: -31,
        width: 180,
        height: 62,
        rx: 8,
        fill: i === idx ? swatch('selected') : swatch('paper'),
        stroke: i === idx ? swatch('blue') : swatch('mut'),
        'stroke-width': i === idx ? 2.5 : 1.5
      })
      el('text', g, { y: 6, 'text-anchor': 'middle', 'font-size': 18, fill: swatch('fg') }, t)
      g.onpointerdown = (e) => {
        e.preventDefault()
        svg.setPointerCapture(e.pointerId)
        idx = i
        label.value = t
        drag = [e.clientX, e.clientY, x, y]
        draw()
      }
    })
  }
  svg.onpointermove = (e) => {
    if (!drag) return
    let [a, b, x, y] = drag,
      s = 1020 / svg.clientWidth
    k.dirty(true)
    nodes[idx][0] = big(x + (e.clientX - a) * s, 96, 924)
    nodes[idx][1] = big(y + (e.clientY - b) * s, 40, 520)
    draw()
  }
  svg.onpointercancel = svg.onpointerup = () => (drag = null)
  k.export = () => h.querySelector('[aria-label="导出 SVG"]').click()
  k.fit = draw
  draw()
}
