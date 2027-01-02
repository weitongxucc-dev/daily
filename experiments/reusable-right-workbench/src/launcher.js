function buildLauncher(shell, home) {
  const { project, registry, open } = shell
  const area = div(home, 'launchBody'),
    box = div(area, 'searchBox')
  box.append(icon('Search'))
  const search = input(box, '', '搜索项目资料或输入网址', 'search')
  const grid = div(area, 'quick')
  const title = row(area)
  N(title, 'h3', '项目文件')
  fill(title)
  let sequence = 0
  function add(name, text, temporary = false) {
    const file = { id: 1, title: name, text, temporary, key: 'local' + ++sequence }
    if (!temporary) project.files.push(file)
    open(file, null, true)
  }
  openFile(
    title,
    '.md,.txt,.csv,.xlsx,.pdf,.docx,.pptx,.png,.jpg,.jpeg,.eml,.zip',
    async (file) => {
      const name = file.name
      const ext = name.split('.').pop().toLowerCase()
      const id = dest(name) || { md: 1, txt: 1, zip: 17, eml: 16 }[ext]
      if (!id || !file.size) return tip('请选择有内容的文稿、表格或附件')
      if (id === 1) {
        if (file.size > 2097152) return tip('请打开 2 MB 以内的文稿')
        const text = await file.text()
        if (shell.live() && text.trim()) add(name, text)
        else if (shell.live()) tip('文稿还没有内容')
        return
      }
      const data = new Uint8Array(await file.arrayBuffer())
      if (!shell.live()) return
      const fileRef = { id, title: name, data, key: 'local' + ++sequence }
      const opened = await open(fileRef, null, true)
      if (opened) project.files.push(fileRef)
    },
    '打开文件'
  )
  const list = div(area, 'files')
  for (const id of [1, 9, 6, 8, 7, 11]) {
    const def = registry.get(id)
    const card = btn(
      grid,
      id === 1 ? '新建工作稿' : def.label,
      () => {
        if (id === 1) return add('工作稿 ' + (sequence + 1) + '.md', '', true)
        if (project.demo) return open(id)
        open({ id, key: 'tool' + id, title: def.label })
      },
      def.icon
    )
    card.dataset.tool = id
  }
  function refresh() {
    list.replaceChildren()
    const q = search.value.trim().toLowerCase()
    for (const file of project.files) {
      const def = registry.get(file.id)
      if (![file.title, def.label, def.master].join(' ').toLowerCase().includes(q)) continue
      const b = btn(list, file.title, (_, e) => open(file, undefined, e.detail > 1), def.icon, 'file')
      b.dataset.file = file.key
      sm(b, def.label)
    }
    if (!list.childElementCount) blank(list, q ? '未找到匹配资料。输入网址后按回车打开。' : '还没有项目文件')
  }
  search.oninput = refresh
  search.onkeydown = (e) => {
    if (e.key !== 'Enter' || e.isComposing || !search.value.trim()) return
    const first = list.querySelector('button')
    if (first) return first.click()
    if (!URL.canParse(search.value)) return tip('请输入完整网址或重新搜索')
    const u = new URL(search.value)
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return tip('请使用不含登录信息的网页地址')
    if (project.demo && u.origin === 'http://localhost:4173') return open(6)
    open({ id: 6, title: u.hostname, key: 'site' + ++sequence, offline: true })
  }
  return { search, refresh }
}
