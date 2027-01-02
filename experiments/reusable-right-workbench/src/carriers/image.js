async function picture(src) {
  let im = new Image()
  im.src = src
  await im.decode()
  if (im.naturalWidth * im.naturalHeight > 24000000) stop('图片过大，请选择较小的图片。')
  return im
}
mounts[13] = async (p, k) => {
  let h = bar(p),
    name = title(h, '退款页面.png'),
    img = await picture(url('退款页面.png', 'image/png')),
    turn = 0,
    zoom = 0,
    loc,
    box,
    canvas
  fill(h)
  openFile(h, '.jpg,.png,.webp', async (f) => {
    img = await picture(URL.createObjectURL(f))
    k.export = () => dl(f.name, f)
    turn = 0
    zoom = 0
    name.textContent = f.name
    draw()
  })
  ib(h, 'RotateCw', '旋转', () => {
    turn++
    draw()
  })
  let pick = btn(
    h,
    '框选',
    (b) => {
      b.classList.toggle('on')
      wrap.classList.toggle('drawing')
    },
    'Scan'
  )
  let area = scroll(p, 'photo'),
    wrap = div(area, 'pic')
  canvas = N(wrap, 'canvas')
  box = div(wrap, 'mark')
  box.hidden = true
  rectTool(
    wrap,
    box,
    () => pick.classList.contains('on'),
    (r) => {
      k.pin()
      loc = r
      crop.disabled = false
    }
  )
  let f = foot(p),
    meta = sm(f, '')
  fill(f)
  ib(f, 'Minus', '缩小', () => {
    zoom = Math.max(0.1, ratio() - 0.2)
    fit()
  })
  let scale = btn(f, '', () => {
    zoom = 0
    fit()
  })
  ib(f, 'Plus', '放大', () => {
    zoom = Math.min(4, ratio() + 0.2)
    fit()
  })
  btn(f, '原大', () => {
    zoom = 1
    fit()
  })
  btn(f, '适宽', () => {
    zoom = (area.clientWidth - 32) / canvas.width
    fit()
    area.scrollTop = 0
  })
  const crop = btn(
    f,
    '导出选区',
    () => {
      if (!loc || box.hidden) return tip('先开启框选并拖出一个区域')
      let [x, y, w, h] = loc.map((v, i) => Math.round(v * (i % 2 ? canvas.height : canvas.width))),
        c = N(null, 'canvas')
      c.width = w
      c.height = h
      c.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h)
      c.toBlob((b) => (b ? dl('截图选区.png', b) : tip('无法导出')))
    },
    'Crop',
    'primary'
  )
  ib(h, 'Link', '批注选区', async () => {
    if (!loc || box.hidden) return tip('请先框选')
    let a = await ask('批注选区', [['说明', '', true]])
    if (a) {
      let r = loc,
        t = turn,
        s = img
      k.cite(13, name.textContent + ' · ' + r.map((x) => Math.round(100 * x) + '%').join(' '), a[0], () => {
        if (s !== img) return tip('已切换原图')
        turn = t
        draw()
        paint(box, r)
        k.pin()
        loc = r
        crop.disabled = false
      })
    }
  })
  function ratio() {
    return zoom || Math.min(1, (area.clientWidth - 32) / canvas.width, (area.clientHeight - 32) / canvas.height)
  }
  function fit() {
    let r = Math.max(0.01, ratio())
    wrap.style.width = Math.round(canvas.width * r) + 'px'
    setButtonLabel(scale, Math.round(r * 100) + '% · 适应')
  }
  function draw() {
    crop.disabled = true
    loc = null
    box.hidden = true
    let w = img.naturalWidth,
      h = img.naturalHeight
    canvas.width = turn % 2 ? h : w
    canvas.height = turn % 2 ? w : h
    let c = canvas.getContext('2d')
    c.translate(canvas.width / 2, canvas.height / 2)
    c.rotate((turn * Math.PI) / 2)
    c.drawImage(img, -w / 2, -h / 2)
    if (!zoom && canvas.height > 2 * canvas.width) zoom = (area.clientWidth - 32) / canvas.width
    meta.textContent = canvas.width + ' × ' + canvas.height
    fit()
  }
  k.escape = () => {
    if (pick.classList.contains('on')) {
      pick.click()
      return true
    }
  }
  k.fit = fit
  draw()
}
