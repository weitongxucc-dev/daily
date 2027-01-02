mounts[12] = (p, k) => {
  let h = bar(p),
    name = title(h, ''),
    items = [],
    i = 0
  fill(h)
  openFile(h, '.pptx', k.importFile)
  btn(
    h,
    '编辑大纲',
    async () => {
      let r = await ask('修改第 ' + (i + 1) + ' 页', [
        ['标题', items[i][0]],
        ['讲述内容', items[i].slice(1).join('\n'), true]
      ])
      if (r) {
        k.dirty(true)
        items[i] = r
        draw()
      }
    },
    'Pencil'
  )
  btn(
    h,
    '导出大纲',
    () => dl('汇报大纲.md', items.map(([s, ...t]) => '## ' + s + '\n\n' + t.join('\n')).join('\n\n')),
    'Download'
  )
  let a = div(p, 'split'),
    rail = div(a, 'rail slides'),
    area = scroll(a, 'gray'),
    stage = div(area, 'deck'),
    f = foot(p)
  let prev = ib(f, 'ChevronLeft', '上一张', () => go(i - 1)),
    n = sm(f, ''),
    next = ib(f, 'ChevronRight', '下一张', () => go(i + 1))
  fill(f)
  sm(f, '文字重排')
  let up = btn(
    f,
    '前移',
    () => {
      k.dirty(true)
      items.splice(i - 1, 0, items.splice(i, 1)[0])
      go(i - 1)
    },
    'ArrowUp'
  )
  ib(f, 'Link', '引用此页', () => {
    let deck = items,
      slide = items[i]
    k.cite(12, name.textContent + ' · 第 ' + (i + 1) + ' 页', slide.join(' '), () => {
      if (items !== deck || !items.includes(slide)) return tip('文稿已更改，请核对原引用。')
      go(items.indexOf(slide))
    })
  })
  btn(
    f,
    '放映',
    (b) => {
      rail.hidden = !rail.hidden
      stage.parentElement.classList.toggle('show', rail.hidden)
      setButtonLabel(b, rail.hidden ? '退出放映' : '放映')
    },
    'Play'
  )
  function go(j) {
    i = big(j, 0, items.length - 1)
    draw()
  }
  function draw() {
    rail.replaceChildren()
    stage.replaceChildren()
    items.forEach((v, j) => {
      let b = btn(rail, '', () => go(j), '', j === i ? 'on' : '', v[0])
      sm(b, String(j + 1).padStart(2, 0))
      N(b, 'b', v[0])
    })
    n.textContent = i + 1 + ' / ' + items.length
    prev.disabled = up.disabled = !i
    next.disabled = i === items.length - 1
    let [t, ...s] = items[i]
    sm(stage, '第 ' + (i + 1) + ' 页')
    N(stage, 'h1', t)
    N(stage, 'p', s.join('\n'))
    stage.scrollTop = 0
  }
  function read(n, b) {
    guardArchive(b)
    let data = zip.unzipSync(b, {
      filter: (e) =>
        /^ppt\/slides\/slide\d+\.xml$/.test(e.name) ||
        ['ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels'].includes(e.name)
    })
    let elems = (key, t) => [
      ...new DOMParser().parseFromString(decode(data[key]), 'application/xml').getElementsByTagNameNS('*', t)
    ]
    let rel = new Map(
      elems('ppt/_rels/presentation.xml.rels', 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')])
    )
    let keys = elems('ppt/presentation.xml', 'sldId')
      .map((e) => 'ppt/' + rel.get(e.getAttribute('r:id')))
      .filter((n) => data[n])
    if (!keys.length)
      keys = Object.keys(data)
        .filter((s) => s.includes('/slides/'))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    if (!keys.length) stop('没有可读的幻灯片')
    items = keys.map((key) => {
      let lines = elems(key, 'p')
        .map((p) => [...p.getElementsByTagNameNS('*', 't')].map((e) => e.textContent).join(''))
        .filter(Boolean)
      return lines.length ? lines : ['本页没有可提取文字']
    })
    name.textContent = n
    go(0)
  }
  k.read = read
  read(k.file.title, k.file.data || sample(k.file.title))
}
