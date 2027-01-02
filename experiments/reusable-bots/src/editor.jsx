import React from 'react'
import { X, Maximize2, Minimize2, Ellipsis, ArrowUp, ChevronLeft, ChevronDown } from 'lucide-react'
import {
  ui,
  T,
  P,
  B,
  S,
  profile,
  commitSoul,
  temporary,
  roster,
  jobs,
  space,
  lives,
  tools,
  requiredMcp,
  linkOK,
  pause,
  guard,
  methods,
  workGuard,
} from './store'
import {
  Face,
  Icon,
  Row,
  Field,
  Tick,
  draw,
  change,
  set,
  flip,
  Project,
  Grant,
  Switch,
  Segments,
  panel,
} from './ui'
import { ModelButton, slotNames } from './models'
import { resolveModel } from './model-contract'
import { Memory, Skills } from './work'

const roles = [
  [
    '会议纪要与承诺官',
    '纪要提取',
    '分开记录谁承诺、何时做、谁验收。',
    '陈浩 · 明早交三笔样本 · 待核对',
    '调研与取证',
  ],
  [
    '日志与表格取证员',
    '流程诊断',
    '核对时钟来源，标出数据缺口。',
    '入库 2 秒，等待送达 478 秒。',
    '调研与取证',
  ],
  [
    '组织与图谱提议员',
    '图谱核对',
    '按原话标出责任关系，保留异议。',
    '财务复核 → 业务签收 · 关系待核实',
    '调研与取证',
  ],
  [
    '方案反证挑刺官',
    '方案对比',
    '找出方案最依赖的前提，先尝试推翻它。',
    '若只是通知慢，改审批流程能缩短多少？',
    '诊断与方案',
  ],
  [
    '变更评审员',
    '变更审查',
    '逐条对照验收条件，只读检查改动。',
    '二次退单被合并，建议补一条回归用例。',
    '研发与交付',
  ],
  [
    '缺陷调查员',
    '变更审查',
    '用最小样本复现问题，保留检查记录。',
    '连续退回两次，第二次没有独立记录。',
    '研发与交付',
  ],
]
const names = ['南乔', '慎言', '怀川', '望舒', '一禾', '正则']

const candidates = [
  ['资料研究员', '我会先列出原话、出处和缺失的材料。'],
  ['方案分析师', '我会比较维持现状与调整方案的影响。'],
  ['独立审查员', '我会先找能推翻结论的反例，再看证据是否充分。'],
]

const entrances = ['一句话招人', '岗位模板', '从零自定义']
const groups = ['人格与身份', '模型与能力', '记忆与权限']
const slots = ['深度', '快速', '工程', '复核']
function draft(b = profile()) {
  return { b, s: space(), tab: groups[0] }
}
export function editor(b, tab = groups[0]) {
  if (b?.ended) return
  if (!b) ui.creation ??= { entry: entrances[0], text: '', manual: draft(), templates: {} }
  set({
    editor: b ? { live: true, b, s: S(b), tab, before: b.soul } : ui.creation,
    lastConfig: b?.id,
    modal: null,
    notice: '',
    full: false,
    demoOpen: false,
  })
}
export const collapse = () => set({ editor: null, full: false })
export const toggle = () => (ui.editor ? collapse() : editor(B() || B(ui.lastConfig)))
function duplicate(b) {
  const p = profile('', roles[b.template]?.[0] || '专业成员', roles[b.template]?.[2] || '', b.pic)
  Object.assign(p, { template: b.template, pins: { ...b.pins }, slot: b.slot })
  ui.creation = { entry: entrances[2], text: '', manual: draft(p), templates: {} }
  editor()
}
function create(d, join = false) {
  const { b, s } = d
  if (!b.name.trim() || !b.role.trim() || roster().some((x) => x.name === b.name.trim())) return
  if (temporary(b)) b.termProject = P().id
  b.name = b.name.trim()
  b.role = b.role.trim()
  b.active = s.joined = join
  T().bots.push(b)
  P().seats[b.id] = s
  ui.creation = null
  editor(b, '记忆与权限')
}
function Recruit({ e }) {
  function compare() {
    if (!e.text.trim()) return
    const cards = candidates.map(([role, soul], i) =>
      draft({ ...profile(names[i], role, e.text, i + 7), soul, slot: [1, 0, 3][i] }),
    )
    change(e, { cards })
  }
  if (e.entry === entrances[0])
    return (
      <>
        <div className="recruit">
          <div className="faces bar">
            {[9, 7, 8].map((pic) => (
              <Face n={pic === 7 ? 64 : 50} key={pic} pic={pic} />
            ))}
          </div>
          <h1>想找谁一起工作？</h1>
        </div>
        <div className="bar ask">
          <input
            className="grow"
            autoFocus
            value={e.text}
            aria-label="一句话描述工作"
            placeholder="例如，帮我比较两种验收方式"
            maxLength={100}
            onChange={(ev) => change(e, { text: ev.target.value, cards: null })}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) compare()
            }}
          />
          <button className="primary" aria-label="比较人选" disabled={!e.text.trim()} onClick={compare}>
            <ArrowUp />
          </button>
        </div>
        {e.cards?.map((d) => (
          <div className="candidate" key={d.b.id}>
            <Row name={d.b.name + ' · ' + d.b.role} hint={d.b.soul} act={() => change(e, { detail: d })}>
              <Face b={d.b} n={44} />
            </Row>
            <div className="bar">
              <button onClick={() => change(e, { detail: d })}>精配</button>
              <button
                className="link"
                disabled={roster().some((y) => y.name === d.b.name)}
                onClick={() => create(d)}
              >
                录用
              </button>
            </div>
          </div>
        ))}
      </>
    )
  return roles.map(([role, skill, goal, example, category], i) => {
    const dep = requiredMcp[skill],
      slot = [1, 0, 1, 3, 2, 2][i]
    const d = (e.templates[i] ??= draft({
      ...profile(names[i], role, goal, i + 7, dep ? [dep] : []),
      template: i,
      pins: { [skill]: 1 },
      slot,
    }))
    return (
      <React.Fragment key={role}>
        {roles[i - 1]?.[4] !== category && <h3>{category}</h3>}
        <Row name={role} hint={goal} act={() => change(e, { index: e.index === i ? null : i })}>
          <Face b={d.b} n={40} />
        </Row>
        {e.index === i && (
          <div className="preview">
            <blockquote>{example}</blockquote>
            <small>推荐 · {resolveModel(d.b, null, d.s).modelId || slotNames[slot]}</small>
            <p>
              {skill}
              {!T().installed[skill] && ' · 待安装'}
              {dep && ' · ' + dep + (linkOK(dep) ? ' 可用' : ' 待连接')}
            </p>
            <button className="primary" onClick={() => change(e, { detail: d })}>
              使用模板
            </button>
          </div>
        )}
      </React.Fragment>
    )
  })
}
function Identity({ d }) {
  const { b } = d
  return (
    <>
      {b.chief ? (
        <Row name={b.name} hint={b.goal}>
          <Face b={b} n={52} />
        </Row>
      ) : (
        <>
          <div className="bar">
            <button
              className="portrait"
              aria-label="更换肖像"
              aria-expanded={!!d.faces}
              onClick={() => change(d, { faces: !d.faces })}
            >
              <Face b={b} n={50} />
              <ChevronDown />
            </button>
            <Field
              o={b}
              validate={
                d.live ? (v) => v.trim() && !roster().some((x) => x !== b && x.name === v.trim()) : null
              }
              k="name"
              label="姓名"
              limit={18}
              ph="如何称呼"
            />
            <Field
              o={b}
              validate={d.live ? (v) => v.trim() : null}
              k="role"
              label="岗位"
              ph="负责什么"
              limit={30}
            />
          </div>
          {d.faces && (
            <div className="bar wrap faces">
              {[7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6].map((pic) => (
                <button
                  key={pic}
                  aria-label={'肖像 ' + pic}
                  aria-pressed={pic === b.pic}
                  onClick={() => {
                    b.pic = pic
                    change(d, { faces: false })
                  }}
                >
                  <Face n={38} pic={pic} />
                </button>
              ))}
            </div>
          )}
          <div className="field">
            培养方式
            <Segments
              label="培养方式"
              items={lives}
              value={b.life}
              act={(life) => {
                if (life === b.life) return
                if (
                  d.live &&
                  life === lives[1] &&
                  T().projects.some(
                    (p) =>
                      p !== P() &&
                      (p.seats[b.id]?.joined ||
                        jobs(b, p).length ||
                        p.threads.some((q) => q.members.includes(b.id))),
                  )
                ) {
                  set({ notice: '其他项目已有工作记录' })
                  return
                }
                change(b, { life, termProject: life === lives[1] ? P().id : null })
              }}
            />
            {temporary(b) && <small>{P().name} · 仅本项目</small>}
          </div>
          <Field o={b} k="goal" label="一句话职责" ph="主要交付什么？" />
          <Field o={b} k="tone" label="表达风格" />
          <div
            onBlur={() => {
              commitSoul(d)
              draw()
            }}
          >
            <Field area o={b} k="soul" label="工作规程" />
          </div>
          {b.revs.length > 0 && (
            <details>
              <summary>工作规程 · 第 {b.revs.length + 1} 版</summary>
              {b.revs.map((v, i) => (
                <Row
                  key={i}
                  name={'恢复第 ' + (i + 1) + ' 版'}
                  hint={v.soul}
                  act={() => {
                    b.soul = v.soul
                    commitSoul(d)
                    draw()
                  }}
                />
              ))}
            </details>
          )}
          <Field o={b} k="rule" label="工作边界" />
        </>
      )}
      <Field o={d} k="trial" label="试一句" ph="输入一个问题" />
      {d.trial?.trim() && (
        <blockquote>
          <small>
            {b.name} · {b.tone} · 回应预览
          </small>
          关于「{d.trial}」{b.soul} {b.goal}{' '}
          {Object.entries(b.pins)
            .map(([k, v]) => methods[k][v - 1])
            .join('，')}
        </blockquote>
      )}
    </>
  )
}
function Abilities({ d }) {
  const { b, s } = d
  return (
    <>
      <ModelButton mode="edit" b={b} seat={s} />
      <ModelButton mode="backup" b={b} seat={s} />
      <h4>默认工作角色</h4>
      <Segments
        label="默认工作角色"
        items={slots}
        value={slots[b.slot]}
        act={(x) => {
          if (b.slot === slots.indexOf(x)) return
          b.slot = slots.indexOf(x)
          s.model = s.backup = null
          if (d.live && workGuard(b)) pause(b, '工作角色已调整')
          draw()
        }}
      />
      <hr />
      <Skills b={b} seat={s} />
      <h3>工具与工作目录</h3>
      {tools.map((k) => (
        <Tick
          key={k}
          on={b.needs.includes(k)}
          act={() => {
            flip(b.needs, k)
            if (d.live && workGuard(b)) pause(b, '必需工具已调整')
          }}
        >
          {k}
          <small>{linkOK(k) && s.access.includes(k) ? '可读' : '待授权'}</small>
        </Tick>
      ))}
      {s.grant && !s.readOnly && (
        <button className="outline" onClick={() => panel('授予访问', { b, access: [...s.access] })}>
          调整工具权限
        </button>
      )}
      <Field o={s} k="folder" label="项目工作目录" />
      <Field o={s} k="browser" label="浏览范围" options={['仅本项目', '隔离浏览', '不使用浏览器']} />
    </>
  )
}
function Access({ d }) {
  const { b, s } = d,
    why = d.live && (s.readOnly ? guard(b) : workGuard(b))
  return (
    <>
      <div className="bar wrap">
        <div className="grow">
          <Project />
          <h2>
            {s.grant
              ? s.readOnly
                ? '只读访问'
                : '已授权'
              : s.joined
                ? '已加入 · 未授权'
                : b.active
                  ? '未入项目'
                  : d.live
                    ? '未启用'
                    : '待建档'}
          </h2>
        </div>
        {d.live && <Grant b={b} />}
        {s.grant && s.readOnly && !b.chief && (
          <button onClick={() => panel('授予访问', { b, access: [...s.access] })}>授予工作权限</button>
        )}
        {s.grant && (
          <button
            className="danger"
            onClick={() =>
              panel('撤销访问', {
                b,
                applyChange: () => {
                  Object.assign(s, { grant: false, readOnly: false, access: [], version: s.version + 1 })
                  pause(b, '项目访问已撤销')
                },
              })
            }
          >
            撤销访问
          </button>
        )}
      </div>
      {s.grant && why && (
        <p className="danger">
          {!s.readOnly && '任务 · '}
          {why}
        </p>
      )}
      <hr />
      <Memory b={b} s={s} />
      <Field o={s} k="book" label="项目知识摘录" ph="绑定当前项目的依据" area />
      <hr />
      <Field o={s} k="reply" label="协作节奏" options={['点名回应', '主动参与', '仅旁听']} />
      {!b.chief && (
        <>
          <div className="bar">
            <b className="grow">例行计划</b>
            <Switch
              name="例行计划"
              on={s.running}
              disabled={!s.running && (!d.live || !!workGuard(b) || !s.routine.trim() || !s.when.trim())}
              act={() => change(s, { running: !s.running })}
            />
          </div>
          <Field o={s} k="routine" label="检查内容" after={() => (s.running = false)} />
          <Field o={s} k="when" label="计划时间" after={() => (s.running = false)} />
        </>
      )}
    </>
  )
}
function Menu({ b }) {
  return (
    <details className="menu">
      <summary aria-label="更多操作">
        <Ellipsis />
      </summary>
      <div className="pop" onClick={(e) => (e.currentTarget.parentElement.open = false)}>
        <button onClick={() => duplicate(b)}>复制岗位</button>
        {temporary(b) && <button onClick={() => panel('结束任期', { b })}>结束任期</button>}
        {b.active &&
          S(b).joined &&
          ['离岗交接', '移出项目'].map((v) => (
            <button key={v} onClick={() => panel(v, { b })}>
              {v}
            </button>
          ))}
        {b.active && (
          <button className="danger" onClick={() => panel('停用', { b })}>
            停用
          </button>
        )}
      </div>
    </details>
  )
}
export function Editor() {
  const e = ui.editor
  if (!e) return null
  const d = e.live ? e : e.entry === entrances[2] ? e.manual : e.detail
  const b = d?.b,
    duplicateName = !e.live && b && roster().some((y) => y.name === b.name.trim())
  const disabled = !b?.name.trim() || !b?.role.trim() || duplicateName
  const Form = d && [Identity, Abilities, Access][groups.indexOf(d.tab)]
  return (
    <>
      <header>
        {e.detail && (
          <Icon glyph={ChevronLeft} label="返回人选" act={() => change(e, { detail: null })} />
        )}
        {b && <Face b={b} n={28} />}
        <h2 className="grow ell">
          {e.live ? b.name + (temporary(b) ? ' · 临时任务' : '') : '新建 Bot'}
        </h2>
        {e.live && !b.chief && (
          <>
            <Switch b={b} />
            <Menu b={b} />
          </>
        )}
        <Icon
          glyph={ui.full ? Minimize2 : Maximize2}
          label={ui.full ? '恢复并排' : '全宽展开'}
          act={() => set({ full: !ui.full })}
        />
        <Icon glyph={X} label="收起右栏" act={collapse} />
      </header>
      {!e.live && !e.detail && (
        <Segments
          label="创建方式"
          items={entrances}
          value={e.entry}
          act={(entry) => change(e, { entry })}
        />
      )}
      {d && <Segments label="档案分组" items={groups} value={d.tab} act={(tab) => change(d, { tab })} />}
      <div className="dockbody scroll" key={(d?.b.id || e.entry) + (d?.tab || '')}>
        {d ? <Form d={d} /> : <Recruit e={e} />}
      </div>
      {d && !e.live && (
        <footer>
          {duplicateName && <small>姓名已使用</small>}
          <button className="outline" disabled={disabled} onClick={() => create(d)}>
            建立档案（未入项目）
          </button>
          <button className="primary" disabled={disabled} onClick={() => create(d, true)}>
            建立并加入当前项目
          </button>
        </footer>
      )}
    </>
  )
}
