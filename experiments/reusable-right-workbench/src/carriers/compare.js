mounts[15] = async (p, k) => {
  let h = bar(p, '退款页 · 视觉复核'),
    files = ['退款页面.png', '退款改稿.png'],
    imgs = await Promise.all(files.map((n) => picture(url(n, 'image/png')))),
    mode = 0
  fill(h)
  opt(h, ['滑动', '并排', '叠加'], (i) => {
    mode = i
    draw()
  })
  let a = scroll(p, 'photo'),
    w = div(a, 'compare'),
    f = foot(p)
  for (let j of [0, 1]) {
    openFile(
      f,
      '.jpg,.png,.webp',
      async (file) => {
        imgs[j] = await picture(URL.createObjectURL(file))
        files[j] = file.name
        draw()
      },
      '更换 ' + (j ? 'B' : 'A')
    )
    if (!j) {
      var slider = range(f, 0, 100, 53, 1, draw, '分界位置')
      slider.style.flex = 1
    }
  }
  let choose = sel(f, ['选用 A', '选用 B'], () => {})
  choose.selectedIndex = 1
  btn(
    f,
    '记录选择',
    async () => {
      let j = choose.selectedIndex,
        r = await ask('选用 ' + files[j], [['理由', '', true]], '引用到主对话')
      if (r) {
        let data = [...imgs],
          n = [...files],
          s = slider.value,
          m = mode
        k.cite(15, n[j], r[0], () => {
          imgs = data
          files = n
          slider.value = s
          choose.selectedIndex = j
          h.querySelectorAll('button')[m].click()
        })
      }
    },
    'Check',
    'primary'
  )
  function draw() {
    w.replaceChildren()
    slider.disabled = mode === 1
    w.className = 'compare m' + mode
    for (let j of [0, 1]) {
      let b = div(w, 'layer')
      b.append(imgs[j])
      if (j === 1 && mode === 0) b.style.clipPath = 'inset(0 0 0 ' + slider.value + '%)'
      if (j === 1 && mode === 2) b.style.opacity = slider.value / 100
    }
    if (!mode) div(w, 'divide').style.left = slider.value + '%'
    for (let j of [0, 1]) div(w, 'tag t' + j, (j ? 'B　' : 'A　') + files[j])
  }
  function move(e) {
    let box = w.getBoundingClientRect()
    slider.value = big((100 * (e.clientX - box.x)) / box.width, 0, 100)
    draw()
  }
  w.onpointerdown = (e) => {
    if (!mode) {
      e.preventDefault()
      w.setPointerCapture(e.pointerId)
      move(e)
    }
  }
  w.onpointermove = (e) => {
    if (w.hasPointerCapture(e.pointerId)) move(e)
  }
  draw()
}
