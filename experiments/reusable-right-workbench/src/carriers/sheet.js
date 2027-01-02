const raw = () => Papa.parse(decode(sample('退款订单.csv')), { skipEmptyLines: true }).data
function grid(p, rows, fn) {
  let t = N(p, 'table', '', 'grid')
  rows.forEach((r, i) => {
    let tr = N(t, 'tr')
    r.forEach((s, j) => {
      let c = N(tr, i ? 'td' : 'th', s)
      if (i && fn) {
        c.tabIndex = 0
        c.onclick = () => fn(i, j, c)
        c.onkeydown = (e) => {
          if (e.key === 'Enter') c.click()
        }
      }
    })
  })
  return t
}
function toCSV(r) {
  return '\uFEFF' + Papa.unparse(r, { escapeFormulae: true })
}
function col(i) {
  return (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode((i % 26) + 65)
}
mounts[3] = async (p, k) => {
  let book,
    tab,
    rows,
    addr = 'C14',
    fname = k.file.title,
    head = bar(p),
    name = title(head, fname),
    changes = []
  fill(head)
  openFile(head, '.xlsx,.csv', k.importFile)
  btn(
    head,
    '导出副本',
    async () => {
      if (!book) return dl('核对副本.csv', toCSV(rows))
      dl('核对副本.xlsx', await book.xlsx.writeBuffer())
    },
    'Download'
  )
  let r = bar(p),
    sheet = sel(r, [fname], (_, i) => setSheet(i), '工作表'),
    pos = input(r, addr, '定位单元格'),
    value = input(r, '', '单元格内容')
  pos.style.width = '71px'
  value.style.flex = '1'
  value.style.minWidth = '100px'
  let edit = ib(r, 'Check', '应用编辑', apply)
  value.onkeydown = (e) => {
    if (e.key === 'Enter') apply()
  }
  pos.onkeydown = (e) => {
    if (e.key === 'Enter') {
      addr = pos.value.trim().toUpperCase()
      filter.value = ''
      draw()
      locate()
    }
  }
  let area = scroll(p),
    f = foot(p),
    filter = input(f, '', '筛选订单', 'search')
  filter.style.width = '122px'
  filter.oninput = draw
  let status = sm(f, '')
  fill(f)
  const undo = ib(f, 'Undo2', '撤销修改', () => {
    let c = changes.pop()
    if (!c) return tip('还没有修改')
    set(c.i, c.j, c.v)
    draw()
    locate()
  })
  const link = btn(
    f,
    '引用',
    () => {
      let a = addr,
        doc = rows,
        s = sheet.value
      if (pos.value !== a || value.value !== String(rows[idx][jdx] ?? '')) return tip('请先按回车确认单元格')
      k.cite(3, s + '!' + a, value.value, () => {
        if (doc !== rows) return tip('工作表或文件已切换，请核对原件。')
        filter.value = ''
        addr = a
        draw()
        locate()
      })
    },
    'Link',
    'primary'
  )
  let idx = 13,
    jdx = 2,
    order = -1,
    dir = 1
  function set(i, j, v) {
    rows[i][j] = v
    if (tab) tab.getCell(i + 1, j + 1).value = v
  }
  function apply() {
    if (value.disabled) return
    let v = value.value
    let old = rows[idx][jdx]
    if (tab && typeof old === 'number' && v !== '' && Number.isFinite(+v)) v = +v
    if (String(v) === String(old)) return
    changes.push({ i: idx, j: jdx, v: old })
    set(idx, jdx, v)
    draw()
    locate()
    tip('已修改工作副本')
  }
  function mark(i, j, c) {
    area.querySelector('.chosen')?.classList.remove('chosen')
    idx = i
    jdx = j
    c?.classList.add('chosen')
    addr = pos.value = col(j) + (i + 1)
    value.value = rows[i][j] ?? ''
    edit.disabled = value.disabled = !!tab?.getCell(i + 1, j + 1).formula
    status.textContent = value.disabled ? '公式单元格只读' : addr + '　·　' + (area.querySelectorAll('tr').length - 2) + ' 行'
  }
  function locate() {
    let c = [...area.querySelectorAll('td[data-at]')].find((e) => e.dataset.at === addr)
    if (!c) {
      tip('单元格不在当前范围')
      addr = pos.value = col(jdx) + (idx + 1)
      draw()
      return
    }
    c.click()
    c.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const target = Math.max(0, c.parentElement.rowIndex * 32 - 64)
    const table = c.closest('table')
    table.style.marginBottom = Math.max(0, target + area.clientHeight - table.offsetHeight) + 'px'
    area.scrollTop = target
  }
  function draw() {
    undo.disabled = !changes.length
    k.dirty(!!changes.length)
    area.replaceChildren()
    let t = N(area, 'table', '', 'grid sheet'),
      hr = N(t, 'tr')
    N(hr, 'th', '')
    rows[0].forEach((v, j) => {
      let h = N(hr, 'th', col(j) + (order === j ? (dir === 1 ? ' ↑' : ' ↓') : ''))
      h.title = '按此列排序'
      h.onclick = () => {
        dir = order === j ? -dir : 1
        order = j
        draw()
      }
    })
    let arr = rows
      .map((r, i) => ({ r, i }))
      .slice(1)
      .filter((x) => x.r.join(' ').toLowerCase().includes(filter.value.toLowerCase()))
    if (order >= 0) arr.sort((a, b) => dir * String(a.r[order]).localeCompare(String(b.r[order]), 'zh', { numeric: true }))
    for (let { r, i } of [{ r: rows[0], i: 0 }, ...arr]) {
      let tr = N(t, 'tr')
      N(tr, 'th', i + 1)
      rows[0].forEach((_, j) => {
        let c = N(tr, 'td', r[j] ?? '')
        let key = (c.dataset.at = col(j) + (i + 1))
        if (key === addr) c.classList.add('chosen')
        c.onclick = () => {
          link.disabled = false
          mark(i, j, c)
        }
        c.ondblclick = () => {
          mark(i, j, c)
          value.focus()
          value.select()
        }
      })
    }
    link.disabled = !area.querySelector('.chosen')
    if (link.disabled) {
      value.disabled = edit.disabled = true
      value.value = ''
      pos.value = ''
    } else {
      let c = area.querySelector('.chosen')
      c.click()
    }
    status.textContent = link.disabled ? '当前选中单元格已被筛选隐藏' : arr.length + ' 行 · 原始坐标'
  }
  function setSheet(i) {
    tab = book?.worksheets[i]
    if (tab) {
      sheet.selectedIndex = i
      rows = Array.from({ length: Math.max(1, tab.rowCount) }, (_, r) =>
        Array.from({ length: Math.max(tab.columnCount, 1) }, (_, c) => {
          let a = tab.getCell(r + 1, c + 1)
          return typeof a.value === 'number' ? a.value : a.formula ? (a.result ?? '未计算') : a.text
        })
      )
    }
    changes = []
    filter.value = ''
    order = -1
    addr = rows.length >= 14 && rows[0].length > 2 ? 'C14' : 'A1'
    draw()
    locate()
  }
  async function loadBook(n, b) {
    if (
      changes.length &&
      !(await ask('替换当前工作副本？', [], '继续打开', '继续打开会覆盖当前工作副本中的修改。原文件不受影响。'))
    )
      return
    let temp = null
    if (n.toLowerCase().endsWith('.xlsx')) {
      guardArchive(b)
      temp = new ExcelJS.Workbook()
      await temp.xlsx.load(b)
      if (
        !temp.worksheets.length ||
        temp.worksheets.some((s) => s.rowCount > 2500 || s.columnCount > 100 || s.columnCount * s.rowCount > 50000)
      )
        stop('工作簿过大或没有可读工作表。')
    } else {
      let data = Papa.parse(decode(b), { skipEmptyLines: 'greedy' }).data
      let width = data.reduce((m, r) => Math.max(m, r.length), 0)
      if (!width || width > 100 || data.length > 2500 || width * data.length > 50000) stop('表格为空或超过显示范围。')
      rows = data.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''))
    }
    book = temp
    fname = n
    name.textContent = name.title = n
    sheet.setItems(book ? book.worksheets.map((s) => s.name) : [n.split('.')[0]])
    setSheet(0)
  }
  k.read = loadBook
  k.export = () => head.querySelector('[aria-label=导出副本]').click()
  k.jump = (n) => {
    if (fname !== '退款订单.csv' || !rows[parseInt(String(n).replace(/^\D+/, '')) - 1])
      return tip('已切换数据源，请核对原始订单。')
    filter.value = ''
    addr = typeof n === 'string' ? n : 'C' + n
    draw()
    locate()
  }
  await loadBook(k.file.title, k.file.data || sample(k.file.title))
}
