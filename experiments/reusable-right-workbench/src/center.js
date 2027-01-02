function createCenter(shell) {
  const { main, project: p } = shell
  const head = N(main, 'header')
  const projectName = N(head, 'b', p.name, 'projectTitle')
  projectName.title = p.name
  const scene = sm(head, '')
  fill(head)
  const toggle = ib(head, 'PanelRight', '展开工作台', shell.toggle)
  toggle.className = 'toggle'
  const views = ['conversation', 'board', 'meeting', 'trace'].map((n) => div(main, 'view ' + n))
  const feed = scroll(views[0], 'feed'),
    messages = div(feed, 'messages')
  const bottom = div(views[0], 'chatbottom'),
    composer = div(bottom, 'composer')
  const strip = div(composer, 'refs')
  const input = N(composer, 'textarea')
  input.placeholder = p.demo ? '继续核对，或从右侧引用证据…' : '告诉 Fdeer 你目前了解的情况…'
  input.setAttribute('aria-label', '主对话输入')
  input.rows = 2
  const actions = row(composer)
  ib(actions, 'Plus', '添加资料', shell.launch)
  sm(actions, p.demo ? '演示项目 · 仅本窗口' : '仅本窗口')
  fill(actions)
  const send = ib(actions, 'ArrowUp', '发送', submit)
  send.className = 'primary send'
  function render(target, refs, editable) {
    target.replaceChildren()
    target.hidden = !refs.length
    if (!refs.length) return
    N(target, 'span', '↳')
    let max = Math.max(1, Math.floor((target.clientWidth - 24) / 142))
    if (refs.length > max) max = Math.max(1, Math.floor((target.clientWidth - 70) / 142))
    function chip(parent, ref) {
      const tag = div(parent, 'chip')
      const b = btn(tag, ref.where, ref.visit)
      b.title = ref.where + ' · ' + ref.content
      if (editable)
        ib(tag, 'X', '移除引用', () => {
          refs.splice(refs.indexOf(ref), 1)
          dismiss()
          renderRefs()
        })
    }
    refs.slice(0, max).forEach((ref) => chip(target, ref))
    if (refs.length > max)
      btn(
        target,
        '+' + (refs.length - max),
        () => {
          drawerTop('引用资料')
          for (const ref of refs) {
            chip(div(drawer, 'line'), ref)
            N(drawer, 'p', ref.content)
          }
        },
        '',
        'more'
      )
  }
  function renderRefs() {
    render(strip, p.pending, true)
    send.disabled = !input.value.trim() && !p.pending.length
  }
  new ResizeObserver(renderRefs).observe(composer)
  input.oninput = () => {
    input.style.height = 'auto'
    input.style.height = big(input.scrollHeight, 48, 180) + 'px'
    renderRefs()
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }
  const welcome = div(messages, 'welcome')
  function message(text, refs = []) {
    const group = div(messages, 'mine')
    const source = div(group, 'refs')
    const refresh = () => render(source, refs, false)
    refresh()
    new ResizeObserver(refresh).observe(group)
    if (text) N(group, 'p', text)
    sm(group, new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }))
    feed.scrollTop = feed.scrollHeight
  }
  function submit() {
    if (send.disabled) return
    welcome.hidden = true
    message(input.value.trim(), p.pending.splice(0))
    input.value = ''
    input.oninput()
    input.focus()
  }
  if (p.demo) {
    welcome.hidden = true
    N(messages, 'p', '为什么退款明明两秒就处理了，门店却等了八分钟？', 'question')
    const answer = div(messages, 'answer')
    N(answer, 'b', '知微')
    const details = N(answer, 'details')
    N(details, 'summary', '核对了 3 笔门店记录', 'muted')
    N(details, 'p', '按申请、入库、通知送达分别计时。首笔 8 分钟，另外两笔分别为 35 秒与 42 秒。')
    N(answer, 'p', '首笔退款在 2 秒后入库，通知又等了 478 秒才送达。收银台把入库当成了送达。')
    N(answer, 'p', '同一笔订单还多退了 20 元。可以先对照实付金额，再定位页面上的提示。')
    const links = row(answer)
    btn(
      links,
      '打开执行轨迹',
      () => {
        switchView(3)
        highlight(steps[0])
      },
      'ListTree',
      'link'
    )
    btn(links, '实付 C14', () => shell.open(3, 'C14'), 'Table2')
    btn(links, '工作稿', () => shell.open(1), 'FileText')
  } else {
    welcome.append(icon(p.index ? 'Truck' : 'MessagesSquare'))
    N(welcome, 'h1', p.index ? '从哪段拣货动线开始？' : '先聊聊这个项目')
    N(welcome, 'p', p.index ? '可以边读现场记录，边整理要核实的问题。' : '写下你了解的情况，或打开一份资料一起看。')
    btn(welcome, p.index ? '查看现场记录' : '打开工作台', () => (p.index ? shell.open(1) : shell.launch()), 'PanelRight', 'link')
  }
  const steps = [],
    trace = scroll(views[3]),
    body = div(trace, 'paper')
  const rowTitle = row(body)
  N(rowTitle, 'h1', '执行轨迹')
  fill(rowTitle)
  const follow = btn(
    rowTitle,
    '跟随当前步骤',
    () => {
      p.following = !p.following
      followState()
    },
    'Locate'
  )
  function followState() {
    setButtonLabel(follow, p.following ? '正在跟随' : '跟随当前步骤')
    follow.setAttribute('aria-pressed', String(p.following))
    follow.classList.toggle('on', p.following)
  }
  follow.hidden = !p.demo
  if (p.demo) {
    sm(body, '知微 · 核对门店退款')
    for (const [i, s] of ['定位终端输出', '旁开预览页'].entries()) {
      const line = div(body, 'traceStep')
      sm(line, i ? '02　核对页面' : '01　比较处理时间')
      N(line, 'p', i ? '收银台的时间与金额需要分别查证。' : '订单 M182 · 入库 2 秒，送达 480 秒')
      btn(line, s, () => shell.open(i ? 6 : 8, i ? 'preview' : 'delay', true), i ? 'Globe' : 'Terminal', 'link')
      steps.push(line)
    }
  } else blank(body, '还没有执行记录')
  btn(body, '返回对话', () => switchView(0), 'ArrowLeft')
  function progress(id) {
    if (!shell.live() || !p.following || !shell.visible) return
    if (shell.active?.file.id === 8) shell.active.api.jump(id)
    else if (shell.active && !shell.active.pinned && !shell.active.dirty) shell.open(8, id, true, true)
  }
  buildBoard(views[1], shell)
  buildMeeting(views[2], shell)
  function switchView(i) {
    if (api.scene !== i && p.following) shell.manual()
    api.scene = i
    scene.textContent = scenes[i].title
    views.forEach((v, j) => {
      v.hidden = i !== j
      scenes[j].classList.toggle('on', i === j)
    })
  }
  const api = { toggle, scene: 0, switchView, renderRefs, followState, input, progress }
  renderRefs()
  return api
}
function buildBoard(view, shell) {
  const board = div(view, 'columns scroll')
  const tasks = ['补采无券订单', '复核全额退款上限', '核实通知送达时间', '整理门店记录']
  ;['待安排', '进行中', '待你确认', '已完成'].forEach((title, i) => {
    const col = div(board, 'lane'),
      r = row(col)
    r.append(icon(['Circle', 'CircleDashed', 'CircleDot', 'CircleCheck'][i]))
    N(r, 'b', title)
    sm(r, shell.project.demo ? '1' : '0')
    if (shell.project.demo) btn(col, tasks[i], () => shell.open([3, 10, 8, 1][i], i === 2 ? 'delay' : undefined), '', 'boardCard')
  })
  board.onwheel = wheel
}
function buildMeeting(view, shell) {
  if (!shell.project.demo) {
    blank(view, '尚未开始会议。离线版不采集声音。')
    return
  }
  const left = div(view, 'half'),
    right = div(view, 'half')
  const top = row(left)
  N(top, 'b', '门店复盘')
  fill(top)
  const clock = sm(top, '00:00.0')
  const log = scroll(left, 'transcript')
  const audio = N(left, 'audio')
  audio.src = url('会议片段.mp3', 'audio/mpeg')
  audio.ontimeupdate = () => (clock.textContent = time(audio.currentTime))
  const lines = []
  transcript.forEach(([t, n, s]) => {
    const group = div(log, 'speech')
    btn(
      group,
      time(t),
      () => {
        audio.currentTime = t
        clock.textContent = time(t)
        highlight(group)
        return audio.play()
      },
      'Play'
    )
    sm(group, n)
    N(group, 'p', s)
    lines.push(group)
  })
  mediaControls(left, audio)
  N(right, 'b', '会中讨论')
  const comments = scroll(right, 'discussion')
  for (const [i, n, t] of [
    [0, '知微', '支付回单是 120 元，先核对优惠。'],
    [3, '明远', '全额与部分退款要分开验收。']
  ]) {
    const item = div(comments, 'speech')
    N(item, 'b', n)
    btn(item, time(transcript[i][0]), () => highlight(lines[i]), 'Locate', 'link')
    N(item, 'p', t)
  }
  const draft = N(right, 'textarea')
  draft.placeholder = '写下会中手记…'
  draft.rows = 3
}
