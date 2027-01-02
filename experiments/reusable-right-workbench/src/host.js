// One host per project. Late file reads cannot navigate a different project or tab.
function carrierHost(shell, stage, instances, pin, update, count) {
  const { project, center, open, live, tray, manual, attach } = shell
  let imports = 0
  function mount(file, def) {
    const autoFiled = file.temporary === true
    const pane = div(stage, 'page page' + file.id)
    pane.dataset.file = file.key
    pane.dataset.master = def.master
    pane.setAttribute('role', 'tabpanel')
    const t = { file, def, root: pane, pinned: def.pinOnOpen, ready: false, dirty: false }
    instances.set(file.key, t)
    t.api = {
      file,
      open,
      orders: project.orders,
      refs: project.refs,
      project,
      live,
      tray,
      manual,
      center,
      pin: () => pin(t),
      importFile: async (f) => {
        const data = new Uint8Array(await f.arrayBuffer())
        if (!live() || !shell.visible || shell.active !== t) return
        const ref = { id: file.id, title: f.name, data, key: 'import' + ++imports }
        if (await open(ref, null, true)) project.files.push(ref)
      },
      dirty: (value, { empty = false } = {}) => {
        if (autoFiled && empty) {
          const index = project.files.indexOf(file)
          if (index >= 0) project.files.splice(index, 1)
          file.temporary = true
          value = false
        } else if (value) {
          t.pinned = true
          if (file.temporary) {
            project.files.push(file)
            file.temporary = false
          }
        }
        t.dirty = value
        update(t)
      },
      cite: (_, where, content, go, mode = 'both') => {
        if (!live() || shell.active !== t) return
        pin(t)
        const ref = { where, content, visit: () => open(file, go, true) }
        if (mode !== 'chat') {
          project.refs.push(ref)
          count()
        }
        if (mode !== 'excerpt') attach(ref)
        else tip('已加入摘录')
      },
      forward: (name, data, identity = name) => {
        const id = dest(name) || 1
        return open(
          { key: file.key + '-' + identity, id, title: name, data, text: id === 1 ? decode(data) : undefined },
          null,
          true
        )
      }
    }
    return t
  }
  async function load(t) {
    const { root: pane, def, api: context } = t
    pane.replaceChildren()
    pane.inert = true
    const loading = div(pane, 'loading', '正在打开…')
    try {
      await def.mount(pane, context)
      t.ready = true
      decorate(pane)
      new ResizeObserver(() => {
        if (pane.clientWidth && live()) context.fit?.()
      }).observe(pane)
    } catch (error) {
      pane.replaceChildren()
      const msg = blank(pane, error.user || '这份材料暂时无法打开，请检查文件。')
      btn(
        msg,
        '重新打开',
        () => {
          t.loading = load(t)
        },
        'RefreshCw'
      )
      if (!error.user) console.warn('无法读取文件', error.name)
    } finally {
      loading.remove()
      pane.inert = false
    }
  }
  return { mount, load }
}

function showExcerpts(project, count, attach) {
  drawerTop('本次摘录')
  if (!project.refs.length) N(drawer, 'p', '还没有摘录。选取文稿中的文字或一处证据后，可以在这里回看。')
  for (const ref of project.refs) {
    const line = div(drawer, 'line')
    btn(line, ref.where, () => ref.visit(), 'Locate')
    ib(line, 'ArrowLeft', '引用到主对话', () => {
      dismiss()
      attach(ref)
    })
    ib(line, 'X', '移除摘录', () => {
      project.refs.splice(project.refs.indexOf(ref), 1)
      count()
      showExcerpts(project, count, attach)
    })
    N(drawer, 'p', ref.content)
  }
}
