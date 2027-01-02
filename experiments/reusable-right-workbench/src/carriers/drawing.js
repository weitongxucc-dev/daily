mounts[18] = (p, k) => {
  let h = bar(p),
    name = title(h, ''),
    faces,
    lines,
    layers,
    angle = -0.44,
    tilt = 0.55,
    scale = 1,
    turn
  fill(h)
  let mode = sel(
    h,
    ['三维模型', '二维图纸'],
    (_, i) => {
      let n = i ? '台面俯视.dxf' : '台面终端.stl'
      read(n, sample(n))
    },
    '选择示例'
  )
  openFile(h, '.stl,.dxf', async (f) => read(f.name, new Uint8Array(await f.arrayBuffer())))
  let area = div(p, 'drawingpane'),
    can = N(area, 'canvas'),
    f = foot(p),
    meta = sm(f, '')
  fill(f)
  let slider = range(
    f,
    0.4,
    3,
    1,
    0.05,
    (v) => {
      scale = v
      draw()
    },
    '缩放'
  )
  btn(f, '复位', reset, 'RotateCcw')
  ib(f, 'Download', '导出视图', () => can.toBlob((b) => (b ? dl('台面视图.png', b) : tip('无法导出'))))
  let checks = bar(p),
    wire = false
  const style = btn(
    h,
    '线框',
    (b) => {
      wire = !wire
      setButtonLabel(b, wire ? '实体' : '线框')
      draw()
    },
    'Box'
  )
  function reset() {
    angle = -0.44
    tilt = 0.55
    slider.value = scale = 1
    draw()
  }
  function read(n, b) {
    let mesh = n.toLowerCase().endsWith('.stl')
    if (mesh) {
      let v = new DataView(b.buffer, b.byteOffset, b.byteLength),
        num = v.getUint32(80, true)
      if (!num || num > 60000 || 84 + 50 * num !== b.length) stop('仅支持六万个三角面以内的二进制 STL。')
      let temp = Array.from({ length: num }, (_, i) =>
        Array.from({ length: 3 }, (_, j) => Array.from({ length: 3 }, (_, k) => v.getFloat32(96 + 50 * i + 12 * j + 4 * k, true)))
      )
      if (!temp.flat(2).every(Number.isFinite)) stop('模型坐标无效')
      faces = temp
      lines = null
      meta.textContent = num + ' 个三角面 · 拖动旋转'
    } else {
      let ents = new DxfParser().parseSync(decode(b)).entities,
        ls = ents.filter((e) => e.type === 'LINE')
      if (!ls.length || ls.length > 25000) stop('仅支持含直线的小型 DXF。')
      lines = ls
      faces = null
      layers = new Set(lines.map((x) => x.layer))
      checks.replaceChildren()
      for (let s of layers) {
        let l = N(checks, 'label', { BASE: '底座', SCREEN: '屏幕', COLUMN: '支柱', KEYS: '按键' }[s] || s, 'row'),
          v = input(l, '', s, 'checkbox')
        v.checked = true
        v.onchange = () => {
          if (v.checked) layers.add(s)
          else layers.delete(s)
          draw()
        }
      }
      meta.textContent = lines.length + ' 条直线' + (ls.length !== ents.length ? ' · 已略过其他对象' : '')
    }
    style.hidden = !mesh
    checks.hidden = mesh
    mode.selectedIndex = mesh ? 0 : 1
    k.export = () => dl(n, b, 'application/octet-stream')
    name.textContent = n
    reset()
  }
  function draw() {
    let w = area.clientWidth,
      h = area.clientHeight
    if (!w || !h) return
    can.width = w * 2
    can.height = h * 2
    let c = can.getContext('2d', { willReadFrequently: true })
    c.scale(2, 2)
    c.fillStyle = swatch('bg')
    c.fillRect(0, 0, w, h)
    c.translate(w / 2, h / 2)
    let pts = faces ? faces.flat() : lines.flatMap((l) => l.vertices.map((v) => [v.x, v.y, 0]))
    let spans = [0, 1, 2].map((i) => pts.reduce(([m, M], v) => [Math.min(m, v[i]), Math.max(M, v[i])], [Infinity, -Infinity]))
    let [X, Y, Z] = spans.map(([m, M]) => (M + m) / 2),
      [dx, dy, dz] = spans.map(([m, M]) => M - m || 1)
    let r = scale * 0.82 * Math.min(w / dx, h / dy)
    c.lineJoin = 'round'
    if (faces) {
      r = scale * 0.81 * Math.min(w / Math.hypot(dx, dy), h / Math.hypot(dy, dz))
      let co = Math.cos(angle),
        si = Math.sin(angle),
        a = Math.sin(tilt),
        b = Math.cos(tilt)
      const proj = ([x, y, z]) => {
        x -= X
        y -= Y
        z -= Z
        let u = x * co - y * si,
          v = x * si + y * co
        return [u * r, (v * a - z * b) * r, v * b + z * a]
      }
      // Depth-test every sample at twice the logical resolution.
      const mesh = faces.map((t) => t.map(proj))
      if (wire) {
        c.strokeStyle = swatch('blue')
        for (const tri of mesh) {
          c.beginPath()
          tri.forEach(([x, y]) => c.lineTo(x, y))
          c.closePath()
          c.stroke()
        }
      } else {
        const width = can.width,
          height = can.height,
          pixels = c.getImageData(0, 0, width, height)
        const depth = new Float32Array(width * height).fill(-Infinity)
        for (const tri of mesh) {
          const [[x, y, z], [u, v, q], [a, b, d]] = tri.map(([x, y, z]) => [2 * x + w, 2 * y + h, z * 2 * r])
          const A = (v - y) * (d - z) - (q - z) * (b - y),
            B = (q - z) * (a - x) - (u - x) * (d - z),
            C = (u - x) * (b - y) - (v - y) * (a - x)
          if (Math.abs(C) < 0.001) continue
          const light = Math.abs(-0.35 * A - 0.63 * B + 0.7 * C) / Math.hypot(A, B, C),
            tone = 88 + 128 * light
          const maxY = Math.min(height, Math.ceil(Math.max(y, v, b))),
            maxX = Math.min(width, Math.ceil(Math.max(x, u, a)))
          for (let j = Math.max(0, Math.floor(Math.min(y, v, b))); j < maxY; j++) {
            for (let i = Math.max(0, Math.floor(Math.min(x, u, a))); i < maxX; i++) {
              const m = ((i - x) * (b - y) - (j - y) * (a - x)) / C,
                n = ((j - y) * (u - x) - (i - x) * (v - y)) / C
              if (m < -0.000001 || n < -0.000001 || m + n > 1.000001) continue
              const t = j * width + i,
                Z = z + m * (q - z) + n * (d - z)
              if (Z <= depth[t]) continue
              depth[t] = Z
              pixels.data[4 * t] = tone - 14
              pixels.data[4 * t + 1] = tone
              pixels.data[4 * t + 2] = tone + 20
            }
          }
        }
        c.putImageData(pixels, 0, 0)
      }
    } else {
      let layerNames = [...new Set(lines.map((x) => x.layer))]
      c.lineWidth = 2
      for (let e of lines) {
        if (!layers.has(e.layer)) continue
        c.strokeStyle = ['fg', 'blue', 'mut', 'g'].map(swatch)[layerNames.indexOf(e.layer) % 4]
        c.beginPath()
        for (let v of e.vertices) c.lineTo((v.x - X) * r, (Y - v.y) * r)
        c.stroke()
      }
    }
  }
  can.onpointerdown = (e) => {
    if (faces) {
      can.setPointerCapture(e.pointerId)
      turn = [angle, tilt, e.clientX, e.clientY]
    }
  }
  can.onpointermove = (e) => {
    if (turn) {
      angle = turn[0] + (e.clientX - turn[2]) / 120
      tilt = turn[1] + (e.clientY - turn[3]) / 130
      draw()
    }
  }
  can.onpointerup = can.onpointercancel = () => (turn = null)
  k.fit = draw
  read('台面终端.stl', sample('台面终端.stl'))
}
