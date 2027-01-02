mounts[1] = (p, k) => {
  const { Editor, StarterKit, TaskList, TaskItem, TableKit, Markdown, EditorView, basicSetup, markdown } = Editors
  const barTop = bar(p),
    area = scroll(p, 'draft'),
    source = div(p, 'source'),
    diff = scroll(p, 'patch')
  let needsSync = false,
    text = k.file.text,
    mode = 0,
    code,
    sync = false,
    version = 0
  const editor = new Editor({
    element: area,
    content: text,
    contentType: 'markdown',
    injectCSS: false,
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: false, linkOnPaste: false } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      Markdown.configure({ markedOptions: { gfm: true } })
    ],
    editorProps: { attributes: { class: 'paper', spellcheck: 'false', 'aria-label': '文稿正文' } },
    onUpdate: ({ editor }) => {
      if (!sync) change(editor.getMarkdown())
    }
  })
  const locator = div(area, 'paragraphFocus')
  locator.hidden = true
  function locate(n) {
    n.scrollIntoView({ block: 'center' })
    locator.hidden = false
    const a = n.getBoundingClientRect(),
      b = area.getBoundingClientRect()
    size(locator, {
      top: a.top - b.top + area.scrollTop + 'px',
      height: a.height + 'px',
      left: Math.max(0, a.left - b.left - 10) + 'px',
      width: a.width + 10 + 'px'
    })
  }
  area.addEventListener('pointerdown', () => (locator.hidden = true))
  function change(value) {
    version++
    text = value
    k.dirty(text !== k.file.text, { empty: !text.trim() || (mode === 0 && editor.isEmpty) })
    locator.hidden = true
  }
  function select(i) {
    if (i === 0 && needsSync) {
      needsSync = false
      sync = true
      try {
        editor.commands.setContent(text, { contentType: 'markdown', emitUpdate: false })
      } finally {
        sync = false
      }
    }
    area.hidden = i !== 0
    source.hidden = i !== 1
    diff.hidden = i !== 2
    for (const b of rich) b.disabled = i !== 0
    if (i === 1) {
      if (!code)
        code = new EditorView({
          doc: text,
          parent: source,
          extensions: [
            basicSetup,
            markdown(),
            EditorView.lineWrapping,
            EditorView.updateListener.of((e) => {
              if (e.docChanged && !sync) {
                needsSync = true
                change(e.state.doc.toString())
              }
            })
          ]
        })
      if (code.state.doc.toString() !== text) {
        sync = true
        try {
          code.dispatch({ changes: { from: 0, to: code.state.doc.length, insert: text } })
        } finally {
          sync = false
        }
      }
      code.requestMeasure()
    }
    if (i === 2) {
      diff.replaceChildren()
      const changes = diffLines(k.file.text, text, { timeout: 350 })
      if (!changes) blank(diff, '内容过长，请分段比较')
      else if (text === k.file.text) blank(diff, '与打开时一致')
      else for (const d of changes) div(diff, 'code ' + (d.added ? 'ins' : d.removed ? 'out' : ''), d.value)
    }
    mode = i
    Array.from(modes.children).forEach((v, j) => v.classList.toggle('on', j === mode))
  }
  const modes = opt(barTop, ['编辑', '源码', '改动'], select)
  const rich = []
  function tool(g, title, fn, label = '') {
    const b = btn(barTop, label, fn, g, '', title)
    b.onmousedown = (e) => e.preventDefault()
    rich.push(b)
    return b
  }
  tool('Quote', '引用到主对话', () => citeSelection('chat'), '引用')
  tool('NotebookPen', '加入摘录', () => citeSelection('excerpt'))
  tool('ListTree', '目录大纲', () => {
    drawerTop('目录大纲')
    const headings = area.querySelectorAll('h1,h2,h3,h4,h5,h6')
    for (const n of headings)
      btn(div(drawer, 'line'), n.textContent, () => {
        dismiss()
        locate(n)
      })
    if (!headings.length) blank(drawer, '还没有章节标题')
  })
  for (const [g, title, cmd] of [
    ['Bold', '加粗', 'toggleBold'],
    ['Italic', '斜体', 'toggleItalic'],
    ['ListChecks', '任务列表', 'toggleTaskList'],
    ['Heading2', '章节标题', 'toggleHeading']
  ]) {
    tool(g, title, () => editor.chain().focus()[cmd]({ level: 2 }).run())
  }
  k.export = () => dl(k.file.title, text, 'text/markdown;charset=utf-8')
  ib(barTop, 'Download', '导出工作稿', k.export)
  ib(barTop, 'Ellipsis', '更多文稿操作', () => {
    drawerTop('工作稿')
    for (const [name, action] of [
      ['撤销', 'undo'],
      ['重做', 'redo'],
      ['无序列表', 'toggleBulletList'],
      ['引用段落', 'toggleBlockquote']
    ]) {
      btn(div(drawer, 'line'), name, () => {
        dismiss()
        editor.chain().focus()[action]().run()
      }).disabled = mode !== 0
    }
  })
  function citeSelection(dest) {
    const { doc, selection } = editor.state
    const { from, to, $from } = selection
    let a = from,
      b = to
    const range = getSelection()
    if (range.rangeCount && !range.isCollapsed && area.contains(range.anchorNode) && area.contains(range.focusNode)) {
      const r = range.getRangeAt(0)
      a = editor.view.posAtDOM(r.startContainer, r.startOffset)
      b = editor.view.posAtDOM(r.endContainer, r.endOffset)
    }
    if (a === b) {
      a = $from.start()
      b = $from.end()
    }
    const quote = doc.textBetween(a, b, '\n').trim()
    if (!quote) return tip('请先选取文字或段落')
    const rev = version
    k.cite(
      1,
      k.file.title + ' · ' + quote.slice(0, 16),
      quote,
      () => {
        select(0)
        if (rev !== version) return tip('文稿已修改，请核对原摘录')
        editor.commands.setTextSelection({ from: a, to: b })
        editor.view.focus()
        const node = editor.view.domAtPos(a).node
        locate((node.nodeType === 3 ? node.parentElement : node).closest('p,h1,h2,h3,pre,li') || node.parentElement)
      },
      dest
    )
  }
  k.dispose = () => {
    editor.destroy()
    code?.destroy()
  }
  k.capture = () => ({
    from: editor.state.selection.from,
    to: editor.state.selection.to,
    focused: editor.isFocused || !editor.state.selection.empty
  })
  k.restore = (s) => {
    if (s && mode === 0) {
      editor.commands.setTextSelection(s)
      if (s.focused) editor.view.focus()
    }
  }
  area.onclick = (e) => {
    const link = e.target.closest('a')
    if (!link) return
    e.preventDefault()
    const dest = link.getAttribute('href').replace('#', '')
    const found = [...area.querySelectorAll('h2,h3')].find((n) => n.textContent.replace('. ', '-') === dest)
    if (found) locate(found)
    else tip('离线版不打开外部链接')
  }
  select(0)
}
