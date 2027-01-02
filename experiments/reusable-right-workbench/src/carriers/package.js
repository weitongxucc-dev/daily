mounts[16] = async (p, k) => {
  let h = bar(p, '邮件原件 · 纯文本')
  fill(h)
  openFile(h, '.eml', k.importFile, '打开邮件')
  let a = paper(p)
  async function read(b) {
    let o = await PostalMime.parse(b)
    if (!o.subject && !o.from && !o.text) stop('未识别出邮件')
    a.replaceChildren()
    let subject = o.subject || '无主题',
      sender = o.from?.name || o.from?.address || '未知发件人'
    N(a, 'h1', subject)
    let r = row(a)
    r.classList.add('byline')
    let badge = div(r, 'initial', sender.slice(0, 1))
    N(r, 'b', sender)
    sm(r, o.from?.address || '')
    fill(r)
    sm(r, o.date ? new Date(o.date).toLocaleString() : '')
    sm(a, '收件人　' + (o.to || []).map((x) => x.name || x.address).join('、'))
    let body = div(a, 'mail')
    ;(o.text || '未找到可读正文')
      .trim()
      .split('\n\n')
      .forEach((t) => N(body, 'p', t))
    btn(
      a,
      '引用原信',
      () => {
        let s = getSelection(),
          q = body.contains(s.anchorNode) && body.contains(s.focusNode) && s.toString() ? s.toString() : body.innerText
        k.cite(16, sender + ' · ' + (o.date ? new Date(o.date).toLocaleString() + ' · ' : '') + subject, q, () => read(b))
      },
      'Quote'
    )
    N(a, 'h2', '附件  ·  ' + o.attachments.length)
    o.attachments.forEach((file, i) => {
      let s = file.filename || '附件' + (i + 1),
        x = new Uint8Array(file.content),
        r = div(a, 'line')
      r.classList.add('attachment')
      r.append(icon(dest(s) === 3 ? 'FileSpreadsheet' : 'Paperclip'))
      N(r, 'span', s)
      sm(r, mb(x.length))
      fill(r)
      if (dest(s)) btn(r, '打开核对', () => k.forward(s, x, i), 'ArrowUpRight', 'link')
      ib(r, 'Download', '下载附件', () => dl(s, x, 'application/octet-stream'))
    })
  }
  await read(k.file.data || sample(k.file.title))
}
mounts[17] = (p, k) => {
  let h = bar(p),
    name = title(h, ''),
    data,
    entries,
    selected = new Set()
  fill(h)
  openFile(h, '.zip', k.importFile, '打开压缩包')
  let r = bar(p),
    q = input(r, '', '筛选文件', 'search'),
    total = sm(r, '')
  fill(r)
  const extract = btn(
    r,
    '提取所选',
    () => {
      if (!selected.size) return tip('请先勾选文件')
      let names = [...selected]
      if (names.length === 1) return dl(names[0].split('/').at(-1), get(names[0]), 'application/octet-stream')
      dl('所选材料.zip', zip.zipSync(Object.fromEntries(names.map((n) => [n, get(n)]))), 'application/zip')
    },
    'Download',
    'primary'
  )
  let a = scroll(p),
    list = div(a, 'paper')
  q.oninput = draw
  function get(n) {
    let x = zip.unzipSync(data, { filter: (e) => e.name === n })[n]
    if (!x || x.length !== entries.find((v) => v.path === n).size) stop('文件大小不符，已停止提取。')
    return x
  }
  function count() {
    extract.disabled = !selected.size
    total.textContent = entries.length + ' 个文件 · 已选 ' + selected.size
  }
  function draw() {
    list.replaceChildren()
    count()
    let group = null
    for (let { path, size } of entries) {
      if (!path.toLowerCase().includes(q.value.toLowerCase())) continue
      let parts = path.split('/'),
        n = parts.pop(),
        s = parts.join(' › ') || '根目录'
      if (group !== s) {
        group = s
        N(list, 'h3', s, 'group')
      }
      let r = div(list, 'line'),
        cb = input(r, '', path, 'checkbox')
      cb.checked = selected.has(path)
      cb.onchange = () => {
        if (cb.checked) selected.add(path)
        else selected.delete(path)
        count()
      }
      r.classList.add('attachment')
      r.append(icon({ 2: 'FileText', 3: 'FileSpreadsheet', 12: 'Presentation' }[dest(n)] || 'File'))
      N(r, 'span', n)
      fill(r)
      sm(r, mb(size))
      if (dest(n)) btn(r, '打开', () => k.forward(n, get(path), path), 'ArrowUpRight')
      else if (/\.(md|txt)$/i.test(n))
        btn(
          r,
          '阅读',
          () => {
            k.forward(n, get(path), path)
          },
          'BookOpen'
        )
    }
    if (!list.children.length) blank(list, '没有匹配的文件')
  }
  function read(n, b) {
    let items = guardArchive(b)
    if (!items.length) stop('压缩包内没有文件')
    data = b
    name.textContent = n
    entries = items.sort((a, b) => a.path.localeCompare(b.path))
    selected.clear()
    q.value = ''
    draw()
  }
  read(k.file.title, k.file.data || sample(k.file.title))
}
