import { service, resolveModel, modelError, freezeModel } from './model-contract.js'

export const id = () => crypto.randomUUID(),
  copy = structuredClone
export const stamp = () => new Date().toLocaleString('zh-CN', { hour12: false })
export const tools = ['企业图谱', '腾讯会议', 'GitHub', '飞书']
export const requiredMcp = { 纪要提取: '腾讯会议', 变更审查: 'GitHub', 图谱核对: '企业图谱' }
export const methods = {
  流程诊断: ['标出步骤与等待时间', '分别核算处理、入库和送达时间'],
  方案对比: ['列出成本与收益', '补充不做改造的影响'],
  纪要提取: ['提取承诺与日期', '对照原话区分建议和决定'],
  变更审查: ['核对影响面', '逐项对应验收样本'],
  图谱核对: ['按来源核对角色', '比对角色和生效时间'],
}
export const stock = [
  ['Fdeer', '首席幕僚', '统筹进展，提醒需要你判断的事情。', 0, []],
  ['知微', '调查与研究', '回到原话和记录，辨别事实与推测。', 2, ['企业图谱']],
  ['明远', '诊断与规划', '找到问题发生的环节，比较解决办法。', 1, ['企业图谱', '腾讯会议']],
  ['行之', '执行与实现', '按确认的范围制作成果并验证。', 6, ['企业图谱', 'GitHub']],
  ['紫烟', '审查与验收', '独立复算关键数据，找出结论的反例。', 5, ['企业图谱']],
]

export const zones = ['个人通用规则', '项目事实', '仅私聊', '待审阅提案']
export const lives = ['长期培养', '临时任务']
export function profile(name = '', role = '', goal = '', pic = 7, needs = []) {
  return {
    id: id(),
    name,
    role,
    goal,
    pic,
    needs,
    active: false,
    life: lives[0],
    tone: '简洁直接',
    soul: '先核对依据，有分歧时列出双方说法。',
    rule: '未经确认，不替负责人批准或对外发布。',
    pins: {},
    rules: [],
    revs: [],
    slot: 0,
  }
}
export function space() {
  return {
    joined: false,
    grant: false,
    access: [],
    model: null,
    backup: null,
    mem: [],
    folder: '项目独立工作区',
    browser: '仅本项目',
    routine: '',
    when: '工作日 09:00',
    running: false,
    reply: '点名回应',
    book: '',
    readOnly: false,
  }
}
export function memo(text, zone, days = 0, source = '手动录入') {
  return {
    id: id(),
    text,
    zone,
    source,
    until: days ? Date.now() + days * 86400000 : 0,
    created: stamp(),
  }
}
export function task(owner, title, evidence, accept) {
  return {
    id: id(),
    owner,
    title,
    evidence,
    accept,
    status: '待开始',
    versions: [],
    events: [stamp() + ' · 建立任务'],
    traces: [],
  }
}
export function topic(b, group = false, job = null) {
  return {
    id: id(),
    bot: b.id,
    group,
    members: group ? [T().bots[0].id, b.id] : [b.id],
    job,
    turn: null,
    session: null,
    draft: '',
    picked: [],
    skills: [],
    messages: [],
  }
}
function project(name, restricted = false) {
  return {
    id: id(),
    name,
    restricted,
    seats: {},
    threads: [],
    tasks: [],
    defaults: [],

    links: Object.fromEntries(tools.map((t) => [t, { enabled: false, online: false, grant: false }])),
    history: [],
  }
}
function team(demo = false) {
  const bots = stock.map((row, i) => ({
    ...profile(...row),
    builtin: true,
    chief: i === 0,
    active: i === 0 || demo,
    slot: [0, 1, 0, 2, 3][i],
    pins: i ? { 流程诊断: 1 } : {},
  }))
  const p = project(demo ? '澄川制造' : '空白项目')
  const t = {
    bots,
    projects: [p, project('华沣物流', true)],
    index: 0,
    installed: { 流程诊断: 1, 方案对比: 1 },
    service: service(demo),
  }
  if (!demo) p.seats[bots[0].id] = { ...space(), joined: true, grant: true, readOnly: true, version: 1 }
  if (demo) {
    for (const link of Object.values(p.links))
      Object.assign(link, { enabled: true, online: true, grant: true })
    t.installed['纪要提取'] = 1
    for (const b of bots)
      p.seats[b.id] = { ...space(), joined: true, grant: true, version: 1, access: [...b.needs] }
    const [, zhi, ming] = bots,
      seat = p.seats[ming.id]
    seat.routine = '检查退单制度是否有新批复'
    seat.running = true
    seat.mem = [
      memo('现行退单时限为 48 小时。', 1, 0, '制度第四条 · 第 3 版'),
      memo('先私下提醒我核对批准人。', 2, 7),
      memo('分别核对办理、入库和送达时间。', 3, 0, '来自退单复盘'),
    ]
    seat.mem[0].locked = true
    seat.mem[2].safe = true
    const j = task(
      ming.id,
      '核对退单处理时限',
      '制度第四条 · 第 3 版规定 48 小时。\n访谈 00:58 · 建议缩短到 24 小时，尚无签批。',
      '列出适用条款、审批人与生效日',
    )
    j.status = '待我决定'
    j.versions.push({
      by: ming.name,
      text: '保留现行 48 小时标准。24 小时仍是提案，请财务负责人确认生效日。',
      time: '周二 16:20',
    })
    j.events = ['周一 10:30 · 关联制度与访谈', '周二 16:20 · 明远提交初稿']
    const research = task(zhi.id, '核实通知抵达时间', '三笔退单日志', '分开记录入库和送达')
    research.status = '进行中'
    p.tasks.push(j, research, task(ming.id, '比较两种通知方案', '访谈纪要', '对比实施成本和等待时间'))
    const q = topic(ming, false, j.id)
    q.messages.push({ question: '会议上的提议已经生效了吗？', time: '周二 16:10' })
    p.threads.push(q)
  }
  return t
}

export const ui = {
  dark: false,
  aside: innerWidth > 850,
  full: false,
  demoOpen: false,
  modal: null,
  editor: null,
  projectDraft: {},
  tab: 'Bot',
  bot: null,
  q: null,
  job: null,
  section: '工作',
}
export const db = { home: team(), demo: null, example: false }
export const T = () => (db.example ? db.demo : db.home),
  P = () => T().projects[T().index],
  B = (bid = ui.bot) => T().bots.find((b) => b.id === bid)
export const temporary = (b) => b.life === lives[1]
export const roster = () =>
  T().bots.filter((b) => !b.ended && (!temporary(b) || b.termProject === P().id))

// A single editing session owns the baseline, even when React unmounts a focused field without blur.
export function commitSoul(d = ui.editor) {
  if (!d?.live) return
  const { b, before } = d
  if (!b.soul.trim() || before.trim() === b.soul.trim()) {
    b.soul = before
    return
  }
  if (before.trim()) b.revs.push({ soul: before })
  d.before = b.soul
}
export const S = (b = B(), p = P()) => (p.seats[b.id] ??= space())
export const jobs = (b = B(), p = P()) => p.tasks.filter((j) => j.owner === b.id)
export const pending = (b = B(), p = P()) => jobs(b, p).filter((j) => j.status !== '已归档')
export const threads = (b = B()) =>
  P().threads.filter((q) => q.bot === b.id || (q.group && !b.chief && q.members.includes(b.id)))
export const linkOK = (key, p = P()) => {
  const l = p.links[key]
  return l.enabled && l.online && l.grant && (!p.restricted || key === '企业图谱')
}
// A discussion uses only the chosen skills. A work item runs the member's declared tool set.
const dependencies = (b, q) =>
  q ? [...new Set(q.skills.map((k) => requiredMcp[k]).filter(Boolean))] : b.needs
export const missingTool = (b, q) =>
  dependencies(b, q).find((k) => !linkOK(k) || !S(b).access.includes(k))
export function guard(b = B(), q = null, model = resolveModel(b, q)) {
  const s = S(b)
  if (b.ended) return '任期已结束'
  if (temporary(b) && b.termProject !== P().id) return '不在本项目任期内'
  if (!b.active) return '助手未启用'
  if (!s.joined) return '还未加入本项目'
  if (!s.grant) return '需要项目授权'
  if (q?.group && s.reply === '仅旁听') return '仅旁听，需更换答复人'
  if (q?.skills.some((k) => !b.pins[k] || !T().installed[k])) return '技能已变更，请重新选择'
  const missing = q && missingTool(b, q)
  if (missing) return missing + (linkOK(missing) ? ' 待授权' : ' 待连接')

  return modelError(model)
}
export function workGuard(b = B()) {
  const why = guard(b)
  if (why) return why
  if (S(b).readOnly) return '仅可参与讨论'
  const missing = missingTool(b, null)
  if (missing) return missing + ' 待授权'
  return Object.keys(b.pins).some((k) => !T().installed[k]) ? '请先安装已选技能' : ''
}
export function valid(m) {
  return !m.blocked && m.zone !== 3 && (!m.until || m.until > Date.now())
}
export function memories(b, group = false) {
  if (b.ended || (temporary(b) && b.termProject !== P().id)) return []
  return [...(temporary(b) ? [] : b.rules), ...S(b).mem].filter(
    (m) => valid(m) && (!group || m.zone !== 2),
  )
}
export function pause(b, why, p = P()) {
  const s = S(b, p)
  s.running = false
  for (const j of pending(b, p))
    if (j.status === '进行中') {
      j.status = '已暂停'
      j.events.push(stamp() + ' · ' + why)
    }
}
export function snapshot(b, q, m) {
  commitSoul()
  const s = S(b)
  const taken = memories(b, q?.group).filter((x) => q?.picked.includes(x.id))
  return copy({
    id: id(),
    pic: b.pic,
    botId: b.id,
    name: b.name,
    role: b.role,
    roleRev: b.revs.length + 1,
    goal: b.goal,
    soul: b.soul,
    rule: b.rule,
    tone: b.tone,
    project: P().name,
    model: freezeModel(b, m, q?.author),
    time: stamp(),
    trigger: s.reply,
    settings: { readOnly: s.readOnly, browser: s.browser, knowledge: s.book },
    scope: s.folder,
    grant: s.grant,
    access: s.access.filter((k) => linkOK(k)),
    needs: dependencies(b, q),
    memory: taken,
    skills: (q?.skills || []).map((k) => ({
      title: k,
      v: b.pins[k],
      method: methods[k][b.pins[k] - 1],
    })),
    job: q?.job,
    group: q?.group,
  })
}
export function archive(action) {
  const key = 'Daily.Bots.026.v2'
  if (action === '存档') {
    commitSoul()
    const data = JSON.stringify(db)
    localStorage.setItem(key, data)
    if (localStorage.getItem(key) !== data) throw Error('无法读回')
  } else if (action === '恢复') {
    const saved = JSON.parse(localStorage.getItem(key))
    const validTeam = (t) =>
      Array.isArray(t?.bots) &&
      t.bots[0]?.chief &&
      t.projects?.length === 2 &&
      t.projects[t.index] &&
      t.projects.every(
        (p) => p.seats && p.links && Array.isArray(p.tasks) && Array.isArray(p.threads),
      ) &&
      Array.isArray(t.service?.models)
    if (!validTeam(saved?.home) || ((saved?.demo || saved?.example) && !validTeam(saved.demo)))
      throw Error('找不到演练存档')
    // Old archives predate scoped terms. Never elevate a previously revoked seat.
    for (const team of [saved.home, saved.demo].filter(Boolean)) {
      for (const b of team.bots)
        if (temporary(b) && !b.termProject) b.termProject = team.projects[team.index].id
    }
    Object.assign(db, saved)
    resetView()
  } else localStorage.removeItem(key)
}
export function resetView() {
  commitSoul()
  Object.assign(ui, {
    modal: null,
    data: null,
    creation: null,
    lastConfig: null,
    editor: null,
    projectDraft: {},

    tab: 'Bot',
    bot: null,
    q: null,
    job: null,
    full: false,
    demoOpen: false,
    section: '工作',
    notice: '',
  })
}
export function switchProject(i, example = db.example) {
  if (example && !db.demo) db.demo = team(true)
  db.example = example
  T().index = i
  resetView()
}
