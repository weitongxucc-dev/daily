function mediaControls(host, v) {
  let r = div(host, 'player'),
    play = ib(r, 'Play', '播放', () => (v.paused ? v.play() : v.pause()))
  let current = N(r, 'time', '00:00'),
    scrub = range(
      r,
      0,
      1,
      0,
      0.01,
      (val) => {
        if (v.duration) v.currentTime = val
      },
      '播放位置'
    ),
    end = N(r, 'time', '00:00')
  let sound = ib(r, 'Volume2', '静音', () => {
    v.muted = !v.muted
  })
  let clock = (t) => time(Math.floor(t || 0)).split('.')[0]
  let tick = () => {
    current.textContent = clock(v.currentTime)
    end.textContent = clock(v.duration)
    scrub.max = v.duration || 1
    scrub.value = v.currentTime || 0
    scrub.style.setProperty('--progress', ((100 * v.currentTime) / v.duration || 0) + '%')
  }
  function state() {
    let d = v.paused
    play.title = d ? '播放' : '暂停'
    play.setAttribute('aria-label', play.title)
    play.replaceChildren(icon(d ? 'Play' : 'Pause'))
    sound.title = v.muted ? '恢复声音' : '静音'
    sound.setAttribute('aria-label', sound.title)
    sound.replaceChildren(icon(v.muted ? 'VolumeX' : 'Volume2'))
    tick()
  }
  for (let e of ['loadedmetadata', 'timeupdate', 'durationchange', 'seeked']) v.addEventListener(e, tick)
  for (let e of ['play', 'pause', 'volumechange', 'ended']) v.addEventListener(e, state)
  v.controls = false
  v.addEventListener('error', () => tip('无法播放，请检查文件格式。'))
  tick()
  if (v.tagName === 'VIDEO') {
    v.addEventListener('click', () => play.click())
    ib(r, 'Maximize2', '全屏播放', async () => {
      if (!v.requestFullscreen) return tip('此窗口不支持全屏')
      v.controls = true
      try {
        await v.requestFullscreen()
      } finally {
        if (!D.fullscreenElement) v.controls = false
      }
    })
    D.addEventListener('fullscreenchange', () => {
      v.controls = D.fullscreenElement === v
    })
  }
  return r
}
function paint(box, loc) {
  let [x, y, w, h] = loc
  box.hidden = false
  size(box, { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' })
}
function rectTool(el, box, allow, fn) {
  let start
  const xy = (e) => {
    let a = el.getBoundingClientRect()
    return [big((e.clientX - a.x) / a.width, 0, 1), big((e.clientY - a.y) / a.height, 0, 1)]
  }
  const boxAt = (e) => {
    let [x, y] = xy(e),
      [a, b] = start
    return [Math.min(a, x), Math.min(b, y), Math.abs(x - a), Math.abs(y - b)]
  }
  el.onpointerdown = (e) => {
    if (!allow()) return
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    start = xy(e)
  }
  el.onpointermove = (e) => {
    if (start) paint(box, boxAt(e))
  }
  el.onpointercancel = () => {
    start = null
    box.hidden = true
  }
  el.onpointerup = (e) => {
    if (!start) return
    let r = boxAt(e)
    start = null
    if (r[2] < 0.01 || r[3] < 0.01) {
      box.hidden = true
      return
    }
    paint(box, r)
    run(fn, r)
  }
}
function playable(src, tag) {
  return new Promise((ok, no) => {
    let v = D.createElement(tag)
    v.onloadedmetadata = () => ok()
    v.onerror = () => no(Error('media'))
    v.src = src
  })
}

