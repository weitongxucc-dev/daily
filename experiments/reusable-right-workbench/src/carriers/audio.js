mounts[5] = (p, k) => {
  let h = bar(p, '会议片段 · 合成示例'),
    lines = structuredClone(transcript),
    idx = -1
  fill(h)
  openFile(
    h,
    '.mp3,.wav,.m4a',
    async (f) => {
      let s = URL.createObjectURL(f)
      await playable(s, 'audio')
      k.export = () => dl(f.name, f)
      audio.src = s
      lines = []
      h.firstChild.textContent = f.name
      draw()
    },
    '打开音频',
    90
  )
  btn(h, '导出逐字稿', () => dl('逐字稿.txt', lines.map(([t, n, s]) => time(t) + ' ' + n + '　' + s).join('\n\n')), 'Download')
  let searchbar = bar(p),
    q = input(searchbar, '', '搜索原话', 'search')
  q.oninput = draw
  fill(searchbar)
  sel(searchbar, ['1×', '1.25×', '1.5×', '2×', '0.75×'], (v) => (audio.playbackRate = parseFloat(v)), '语速')
  let area = paper(p),
    f = foot(p),
    audio = N(f, 'audio')
  audio.src = url('会议片段.mp3', 'audio/mpeg')
  mediaControls(f, audio)
  audio.style.flex = '1'
  audio.style.minWidth = '185px'
  btn(
    f,
    '记一句',
    async () => {
      audio.pause()
      let t = audio.currentTime,
        r = await ask('添加 ' + time(t) + ' 的记录', [
          ['说话人', '现场'],
          ['原话', '', true]
        ])
      if (r) {
        k.dirty(true)
        lines.push([t, ...r])
        lines.sort((a, b) => a[0] - b[0])
        draw()
      }
    },
    'Plus'
  )
  function draw() {
    area.replaceChildren()
    idx = -1
    if (!lines.length) blank(area, '尚无逐字稿，播放到需要的位置后点「记一句」。')
    lines.forEach((v, i) => {
      let [t, n, s] = v
      if (!s.includes(q.value)) return
      let d = div(area, 'speech')
      d.dataset.line = i
      let r = row(d)
      btn(
        r,
        time(t),
        () => {
          audio.currentTime = t
          return audio.play()
        },
        'Play',
        'link'
      )
      sm(r, n)
      fill(r)
      ib(r, 'Pencil', '校对', async () => {
        audio.pause()
        let a = await ask('校对记录', [
          ['说话人', n],
          ['原话', s, true]
        ])
        if (a) {
          k.dirty(true)
          v.splice(1, 2, ...a)
          draw()
        }
      })
      ib(r, 'Link', '引用原话', () => {
        let source = audio.src
        k.cite(5, time(t) + ' ' + n, s, () => {
          if (source !== audio.src) return tip('已更换录音')
          audio.pause()
          audio.currentTime = t
          q.value = ''
          draw()
          highlight(area.querySelector('[data-line="' + lines.indexOf(v) + '"]'))
        })
      })
      N(d, 'p', s).onclick = () => {
        audio.currentTime = t
        run(() => audio.play())
      }
    })
    if (!area.children.length) blank(area, '没有匹配的原话')
  }
  audio.ontimeupdate = () => {
    let i = lines.findLastIndex((a) => a[0] <= audio.currentTime)
    if (idx === i) return
    idx = i
    area.querySelectorAll('.speech').forEach((d) => {
      let on = +d.dataset.line === idx
      d.classList.toggle('speaking', on)
      if (on && !audio.paused) d.scrollIntoView({ block: 'nearest' })
    })
  }
  draw()
}
