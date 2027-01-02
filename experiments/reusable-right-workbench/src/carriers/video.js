mounts[14] = (p, k) => {
  let h = bar(p),
    name = title(h, '退款复现.mp4'),
    points = []
  fill(h)
  openFile(
    h,
    '.mp4,.webm,.mov',
    async (f) => {
      let s = URL.createObjectURL(f)
      await playable(s, 'video')
      toggle(false)
      box.hidden = true
      k.export = () => dl(f.name, f)
      v.src = s
      name.textContent = f.name
      points = []
      draw()
    },
    '打开视频',
    150
  )
  sel(h, ['1×', '0.5×', '1.5×', '2×'], (s) => (v.playbackRate = parseFloat(s)), '播放速度')
  let a = div(p, 'video'),
    v = N(a, 'video'),
    overlay = div(a, 'overlay'),
    box = div(overlay, 'mark'),
    drawing = false
  box.hidden = true
  v.controls = false
  v.playsInline = true
  v.src = url('退款复现.mp4', 'video/mp4')
  let f = bar(p),
    t = N(f, 'b', '00:00.0'),
    list = scroll(p, 'clips')
  k.escape = () => {
    if (drawing) {
      toggle(false)
      return true
    }
  }
  function fit() {
    if (!v.videoWidth) return
    a.style.aspectRatio = v.videoWidth + '/' + v.videoHeight
    let scale = Math.min(a.clientWidth / v.videoWidth, a.clientHeight / v.videoHeight)
    size(overlay, { width: v.videoWidth * scale + 'px', height: v.videoHeight * scale + 'px' })
  }
  k.fit = fit
  new ResizeObserver(fit).observe(a)
  v.onloadedmetadata = fit
  let playback = mediaControls(p, v)
  p.insertBefore(playback, f)
  let marker = btn(h, '画面标注', () => toggle(!drawing), 'Scan')
  function toggle(on) {
    drawing = on
    marker.classList.toggle('on', on)
    overlay.classList.toggle('drawing', on)
    if (on) {
      v.pause()
      box.hidden = true
    }
    v.controls = false
    playback.inert = on
    fit()
  }
  function review(x, rect) {
    toggle(false)
    seek(x)
    if (rect) {
      paint(box, rect)
      box.dataset.at = x
    } else box.hidden = true
  }
  rectTool(
    overlay,
    box,
    () => drawing,
    async (rect) => {
      let x = Math.round(v.currentTime * 1000) / 1000,
        r = await ask('标注 ' + time(x) + ' 的画面', [['区域说明', '', true]], '添加')
      toggle(false)
      if (!r) {
        box.hidden = true
        return
      }
      k.dirty(true)
      points.push([x, r[0], rect])
      points.sort((a, b) => a[0] - b[0])
      review(x, rect)
      draw()
    }
  )
  ib(h, 'Download', '导出标记和区域', () => {
    if (!points.length) return tip('请先添加标记')
    json('录屏标注', {
      file: name.textContent,
      marks: points.map(([t, text, region]) => ({ ms: Math.round(t * 1000), text, region }))
    })
  })
  v.ontimeupdate = () => {
    t.textContent = time(v.currentTime)
    if (!drawing && Math.abs(v.currentTime - Number(box.dataset.at)) > 0.05) box.hidden = true
  }
  v.onplay = () => {
    toggle(false)
    box.hidden = true
  }
  function seek(x) {
    v.pause()
    v.currentTime = big(x, 0, v.duration || 0)
  }
  for (let n of [-0.1, 0.1]) btn(f, (n > 0 ? '+' : '') + n + ' 秒', () => seek(v.currentTime + n))
  btn(f, '4.1 秒', () => seek(4.1), 'Locate')
  fill(f)
  btn(
    f,
    '标记此刻',
    async () => {
      v.pause()
      let t = v.currentTime,
        r = await ask('在 ' + time(t) + ' 添加标记', [['观察记录', '', true]], '添加')
      if (r) {
        k.dirty(true)
        points.push([t, r[0]])
        points.sort((a, b) => a[0] - b[0])
        draw()
      }
    },
    'Bookmark',
    'primary'
  )
  function stamp(x) {
    return new Date(Math.round(x * 1000)).toISOString().slice(11, 23).replace('.', ',')
  }
  btn(
    f,
    '导出字幕',
    () => {
      if (!points.length) return tip('先添加一个标记')
      dl(
        '录屏标记.srt',
        points
          .map(
            ([x, s], i) =>
              i +
              1 +
              '\n' +
              stamp(x) +
              ' --> ' +
              stamp(Math.min(x + 2, v.duration, points.find((p) => p[0] > x)?.[0] ?? Infinity)) +
              '\n' +
              s
          )
          .join('\n\n')
      )
    },
    'Download'
  )
  function draw() {
    list.replaceChildren()
    if (!points.length) blank(list, '播放到关键画面，标记这一刻。')
    points.forEach(([x, s, rect], i) => {
      let r = div(list, 'line')
      btn(r, time(x), () => review(x, rect), rect ? 'Scan' : 'Play', 'link')
      N(r, 'span', s)
      fill(r)
      ib(r, 'Pencil', '编辑标记', async () => {
        let a = await ask('标记', [['内容', s, true]])
        if (a) {
          points[i][1] = a[0]
          draw()
        }
      })
      ib(r, 'Link', '引用片段', () => {
        let u = v.src
        k.cite(14, name.textContent + ' · ' + time(x), s, () => (u === v.src ? review(x, rect) : tip('已更换视频')))
      })
      ib(r, 'Trash2', '移除标记', () => {
        points.splice(i, 1)
        draw()
      })
    })
  }
  draw()
}
