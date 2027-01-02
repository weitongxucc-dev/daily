import assert from 'node:assert/strict'
function inspect() {
  const page = document.querySelector('.page:not([hidden])'),
    dock = page.closest('.dock')
  const errors = []
  if (document.querySelector('select')) errors.push('native select')
  for (const n of document.querySelectorAll('textarea')) if (getComputedStyle(n).resize !== 'none') errors.push('textarea resize')
  for (const n of [
    document.documentElement,
    document.body,
    dock,
    dock.firstElementChild,
    page,
    ...page.querySelectorAll('.paper,.split,.player,.chatbottom,.bar,footer,.rail,.row,.line,.refs')
  ]) {
    if (!n.clientWidth) continue
    const s = getComputedStyle(n)
    if (n.scrollWidth > n.clientWidth + 1 && !['auto', 'scroll'].includes(s.overflowX))
      errors.push(n.tagName + '.' + n.className + ' ' + n.scrollWidth + '>' + n.clientWidth)
    if (n.scrollWidth > n.clientWidth + 2 && n.matches('.bar,footer') && !n.scrollLeft && s.maskImage === 'none')
      errors.push('missing overflow hint')
  }
  if (page.classList.contains('page8') && page.clientWidth < 520) {
    const term = page.querySelector('.term'),
      rail = page.querySelector('.rail')
    if (term.clientWidth !== page.clientWidth || rail.getBoundingClientRect().bottom > term.getBoundingClientRect().top + 1)
      errors.push('terminal rail')
  }
  if (document.querySelector('.tray span').getBoundingClientRect().width < 1) errors.push('tray hidden')
  return { errors, width: dock.clientWidth }
}
function contrast() {
  const test = document.createElement('div')
  document.body.append(test)
  function rgb(value) {
    test.style.color = value
    const c = getComputedStyle(test).color
    const values = c
      .match(/[\d.]+/g)
      .slice(0, 3)
      .map(Number)
    return c.includes('srgb') ? values : values.map((n) => n / 255)
  }
  function luminance(c) {
    return rgb(c)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
  }
  const ratios = []
  function pair(f, b) {
    const a = luminance(f),
      z = luminance(b)
    ratios.push((Math.max(a, z) + 0.05) / (Math.min(a, z) + 0.05))
  }
  for (const fg of ['fg', 'mut', 'blue'])
    for (const bg of ['paper', 'bg', 'frame', 'hover', 'selected']) pair('var(--' + fg + ')', 'var(--' + bg + ')')
  pair('var(--g)', 'var(--good)')
  pair('var(--danger)', 'var(--bad)')
  pair('var(--paper)', 'color-mix(in srgb,var(--blue) 87%,var(--fg))')
  const btn = document.querySelector('.quick button'),
    theme = getComputedStyle(document.body)
  const palette = ['frame', 'paper', 'bg', 'fg', 'mut', 'bd', 'blue']
    .map((v) => theme.getPropertyValue('--' + v).trim())
    .join('/')
  pair(getComputedStyle(btn).color, 'var(--paper)')
  test.remove()
  return { palette, min: Math.min(...ratios) }
}
export async function audit(session) {
  const { p, l, click, demo, toggle, open } = await session(1452, 840, 'no-preference')
  await demo()
  const duration = () => l('.dock').evaluate((n) => getComputedStyle(n).transitionDuration.split(',')[0])
  assert.equal(await duration(), '0.17s')
  await toggle()
  assert.equal(await duration(), '0.21s')
  const min = []
  for (const palette of [
    '#F2F3F5/#FFFFFF/#F7F7F8/#141518/#626670/#E5E6EA/#2454BD',
    '#101114/#16171B/#1C1D21/#F2F3F5/#A8ABB6/#303239/#A6BFFF'
  ]) {
    const scores = await p.evaluate(contrast)
    assert.equal(scores.palette, palette)
    assert.ok(scores.min >= 4.5, JSON.stringify(scores))
    min.push(scores.min.toFixed(2))
    await click('.theme')
  }
  console.log('P2-1 核心文字 / 按钮 / 悬停最低对比度 浅 ' + min[0] + ' 深 ' + min[1] + '，展开 210ms 收起 170ms')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const settle = () =>
    p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await p.setViewportSize({ width: 900, height: 620 })
  await settle()
  assert.deepEqual(
    await p.evaluate(() => ['nav', 'main', '.dock'].map((s) => document.querySelector(s).clientWidth)),
    [52, 420, 420]
  )
  await p.setViewportSize({ width: 799, height: 620 })
  await settle()
  assert.equal(await l('.wide main[inert]').count(), 1)
  const failures = []
  for (const [windowWidth, width, full] of [
    [1500, 1280, true],
    [1452, 616, false],
    [375, 375, false]
  ]) {
    await p.setViewportSize({ width: windowWidth, height: 840 })
    await settle()
    if (full) await click('[aria-label=全宽展开]')
    for (const dark of [false, true]) {
      if (dark) await p.evaluate(() => document.querySelector('.theme').click())
      for (let id = 1; id <= 18; id++) {
        await open(id)
        await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
        const r = await p.evaluate(inspect)
        if (r.width !== width || r.errors.length) failures.push({ id, dark, width, ...r, expected: width })
      }
      if (dark) await p.evaluate(() => document.querySelector('.theme').click())
    }
    if (full) await click('[aria-label=缩回右栏]')
  }
  assert.deepEqual(failures, [])
  assert.equal(await l('.dock .back').isVisible(), true)
  await click('.back')
  await l('.conversation').waitFor()
  console.log('P2-2 / P2-5 终端窄屏上移、工具渐隐、摘录计数及返回对话，18 类 × 1280 / 616 / 375 × 浅深共 108 组零外溢')
  console.log('复检 P2-5 全载体无原生选择框，文本框无缩放柄')
  await p.close()
}
