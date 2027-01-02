const registry = createRegistry(),
  sessions = new Map(),
  nav = $('nav'),
  app = $('app')
let active,
  mini = false
const logo = div(nav, 'brand')
logo.append(icon('PanelsTopLeft'))
N(logo, 'b', 'Daily')
fill(logo)
ib(logo, 'PanelLeft', '切换侧栏', () => {
  if (innerWidth < 800 || (active.visible && innerWidth < 1140)) {
    nav.classList.toggle('peek')
    return
  }
  mini = !mini
  active.layout(true)
})
sm(nav, '企业项目')
const projects = ['空白企业项目', '山屿商店 · 退款核对', '华沣物流 · 拣货提效'].map((name, i) => {
  const b = btn(nav, name, () => choose(i), ['Folder', 'Store', 'Truck'][i], 'project')
  if (i === 1) sm(b, '演示')
  return b
})
sm(nav, '工作空间')
const scenes = ['对话协作', '看板', '快捷会议', '执行轨迹'].map((s, i) =>
  btn(nav, s, () => active.center.switchView(i), ['MessagesSquare', 'Columns3', 'AudioLines', 'ListTree'][i], 'scene')
)
fill(nav)
btn(nav, '独立客户视图', customer, 'Monitor', 'client')
btn(
  nav,
  '深色主题',
  (b) => {
    const dark = D.body.classList.toggle('dark')
    setButtonLabel(b, dark ? '浅色主题' : '深色主题')
    b.firstChild.replaceWith(icon(dark ? 'Sun' : 'Moon'))
    active.active?.api.fit?.()
  },
  'Moon',
  'theme'
)
function choose(i) {
  if (active?.project.index === i) return
  active?.hide()
  if (!sessions.has(i)) sessions.set(i, workbench(projectData(i), registry))
  active = sessions.get(i)
  projects.forEach((b, j) => b.classList.toggle('on', i === j))
  active.show()
  active.center.switchView(active.center.scene)
}
function customer() {
  const previous = active
  if (active.visible) active.toggle()
  active.hide()
  active = null
  nav.remove()
  $('toast').hidden = true
  const publicPage = div(app, 'publicPage')
  N(publicPage, 'h1', '交付清单')
  N(publicPage, 'p', '暂无可展示的交付材料。')
  btn(
    publicPage,
    '退出客户视图',
    () => {
      publicPage.remove()
      app.prepend(nav)
      active = previous
      active.show()
    },
    'ArrowLeft'
  )
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && nav.classList.contains('peek')) {
    nav.classList.remove('peek')
    return
  }
  active?.key(e)
})
window.addEventListener('resize', () => active?.layout(true))
D.addEventListener(
  'pointerdown',
  (e) => {
    if (!e.target.closest('.brand')) nav.classList.remove('peek')
    if (!drawer.contains(e.target) && !dialog.open) dismiss()
  },
  true
)
choose(0)
