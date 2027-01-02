import React from 'react'
import { ArrowLeft, FileText, Plus, Lock, BookOpen } from 'lucide-react'
import {
  ui,
  T,
  P,
  S,
  B,
  methods,
  requiredMcp,
  tools,
  linkOK,
  temporary,
  roster,
  workGuard,
  jobs,
  pending,
  stamp,
  pause,
  memo,
  valid,
  zones,
  snapshot,
  topic,
  threads,
  task,
} from './store'
import {
  Dialog,
  Field,
  Tick,
  Face,
  Row,
  Project,
  go,
  draw,
  set,
  change,
  flip,
  panel,
  chat,
  subject,
} from './ui'
import { ChatModal } from './chat'

import { resolveModel } from './model-contract'
import { ModelButton } from './models'

function progress(j, status, note) {
  j.status = status
  j.events.push(stamp() + ' · ' + B().name + ' · ' + note)
  draw()
}
export function Decisions() {
  const list = jobs().filter((j) => j.status === '待我决定')
  return list.length ? (
    <section className="decide">
      <h2>待我决定</h2>
      {list.map((j) => (
        <div key={j.id}>
          <Row name={j.title} hint={j.versions.at(-1).text} act={() => set({ job: j })} />
          <div className="bar">
            <button className="primary" onClick={() => progress(j, '已归档', '由你批准归档')}>
              批准
            </button>
            <button onClick={() => panel('退回补充', { j })}>退回</button>
          </div>
        </div>
      ))}
    </section>
  ) : null
}
export function Work({ files = false }) {
  const j = ui.job,
    b = B(),
    why = workGuard()
  if (files) {
    const list = jobs().filter((j) => j.versions.length)
    return (
      <>
        <h2>工作目录 · {S().folder}</h2>

        {list.map((j) => (
          <Row
            key={j.id}
            name={j.title}
            hint={j.status + ' · 第 ' + j.versions.length + ' 版 · ' + j.versions.at(-1).by}
            icon={FileText}
            act={() => panel('查看版本', { j })}
          />
        ))}
        {!list.length && <p>还没有文件</p>}
      </>
    )
  }
  if (!j)
    return (
      <>
        <div className="bar">
          <h2 className="grow">持续任务</h2>
          {!b.chief && b.active && !S(b).readOnly && (
            <button className="outline" onClick={() => panel('建立任务')}>
              <Plus />
              新任务
            </button>
          )}
        </div>
        {why && jobs().length > 0 && <p className="danger">{why}</p>}
        {jobs().map((j) => (
          <Row
            key={j.id}
            icon={FileText}
            name={j.title}
            hint={j.status + ' · ' + j.events.at(-1)}
            act={() => set({ job: j })}
          />
        ))}
        {!jobs().length && <p className="dim">暂无任务</p>}
      </>
    )
  const latest = j.versions.at(-1)
  return (
    <>
      <button onClick={() => set({ job: null })}>
        <ArrowLeft />
        任务列表
      </button>
      <div className="pair">
        <section>
          <h1>{j.title}</h1>
          <p>
            {b.name} · {j.status}
          </p>
          <h4>完成条件</h4>
          <p>{j.accept}</p>
          <h4>依据</h4>
          <blockquote>{j.evidence}</blockquote>
          {latest && (
            <>
              <Row
                name={'工作稿 · 第 ' + j.versions.length + ' 版'}
                hint={latest.by + ' · ' + latest.time}
                act={() => panel('查看版本', { j })}
              />
              <p>{latest.text}</p>
            </>
          )}
          {why && <p className="danger">执行已暂停 · {why}</p>}
          {resolveModel(b).localEngineering && <ModelButton b={b} mode="edit" />}
          <div className="bar wrap">
            {['待开始', '已暂停', '已退回'].includes(j.status) && (
              <button
                disabled={!!why}
                className="primary"
                onClick={() => {
                  j.traces.push(snapshot(b, null, resolveModel(b)))
                  progress(j, '进行中', '开始任务')
                }}
              >
                {j.status === '待开始' ? '开始任务' : '继续任务'}
              </button>
            )}
            {j.status === '进行中' && (
              <>
                <button onClick={() => progress(j, '已暂停', '人工暂停')}>暂停</button>
                <button
                  className="primary"
                  disabled={!!why}
                  onClick={() => panel('提交工作稿', { j, text: latest?.text })}
                >
                  提交工作稿
                </button>
              </>
            )}
            {j.status === '待我决定' && (
              <>
                <button className="outline" onClick={() => panel('退回补充', { j })}>
                  退回补充
                </button>
                <button className="primary" onClick={() => progress(j, '已归档', '由你确认归档')}>
                  确认归档
                </button>
              </>
            )}
          </div>
        </section>
        <section>
          <h3>关联话题</h3>
          {threads()
            .filter((q) => q.job === j.id)
            .map((q) => (
              <Row key={q.id} name={subject(q)} act={() => chat(b, q)} />
            ))}
          {b.active && (
            <button className="link" onClick={() => chat(b, topic(b, false, j.id))}>
              <Plus />
              另开话题继续
            </button>
          )}
          <h3>过程与交接</h3>
          {j.events.map((x, i) => (
            <p className="event" key={i}>
              {x}
            </p>
          ))}
          {j.traces.map((snap, i) => (
            <Row
              key={i}
              name={snap.name + ' · ' + snap.model.modelId}
              hint={snap.time}
              act={() => panel('本轮记录', { snap })}
            />
          ))}
        </section>
      </div>
    </>
  )
}
export function Memory({ b, s }) {
  return (
    <>
      {zones.map((z, i) =>
        (ui.q?.group && i === 2) || (temporary(b) && i === 0) ? null : (
          <section className="zone" key={z}>
            <div className="bar">
              <b className="grow">{z}</b>
              <button
                onClick={() => panel(i === 0 ? '新增通用规则' : '新增记忆', { b, s, zone: z })}
                aria-label={'新增' + z}
              >
                <Plus />
              </button>
            </div>
            {[...b.rules, ...s.mem]
              .filter((x) => x.zone === i)
              .map((m) => (
                <Row
                  key={m.id}
                  name={m.text}
                  icon={m.locked ? Lock : BookOpen}
                  hint={
                    m.blocked
                      ? '已拉黑'
                      : m.zone !== 3 && !valid(m)
                        ? '已过期'
                        : m.source +
                          (m.until ? ' · ' + new Date(m.until).toLocaleDateString() + ' 到期' : '')
                  }
                  act={m.blocked ? null : () => panel('审阅记忆', { b, s, m, text: m.text })}
                />
              ))}
          </section>
        ),
      )}
    </>
  )
}
export function Skills({ library = false, b = B(), seat }) {
  return (
    <>
      <h2>{library ? '技能库' : '个人技能版本'}</h2>

      {Object.entries(methods).map(([k, v]) => {
        const installed = T().installed[k],
          pin = b?.pins[k],
          dep = requiredMcp[k]
        return (
          <div className="item" key={k}>
            <div className="bar wrap">
              <div className="grow">
                <b>{k}</b>
                <small>
                  {library
                    ? '内置 · ' + (installed ? '已安装第 ' + installed + ' 版' : '待安装')
                    : pin
                      ? '锁定第 ' + pin + ' 版 · ' + v[pin - 1]
                      : '未装备'}
                </small>
              </div>
              {!installed ? (
                <button onClick={() => panel('审核并安装', { k })}>审核并安装</button>
              ) : library ? (
                <button onClick={() => change(T().installed, { [k]: installed === 2 ? 1 : 2 })}>
                  {installed === 2 ? '库回滚' : '升级技能库'}
                </button>
              ) : (
                <>
                  {[1, 2].map((n) => (
                    <button
                      key={n}
                      aria-label={k + '第 ' + n + ' 版'}
                      aria-pressed={pin === n}
                      className={pin === n ? 'selected' : ''}
                      onClick={() => change(b.pins, { [k]: n })}
                    >
                      第 {n} 版
                    </button>
                  ))}
                  {pin && (
                    <button
                      onClick={() => {
                        delete b.pins[k]
                        draw()
                      }}
                    >
                      卸下
                    </button>
                  )}
                </>
              )}
            </div>
            {dep && (
              <small
                className={linkOK(dep) && (library || seat.access.includes(dep)) ? 'ok' : 'missing'}
              >
                {dep} · {linkOK(dep) && (library || seat.access.includes(dep)) ? '可用' : '待授权'}
              </small>
            )}
          </div>
        )
      })}
    </>
  )
}
export function Connections() {
  return (
    <>
      <h2>连接器</h2>
      <Project />

      {tools.map((k) => {
        const l = P().links[k],
          allowed = !P().restricted || k === '企业图谱'
        function update(changes) {
          Object.assign(l, changes)
          if (!linkOK(k))
            for (const b of T().bots)
              if (b.needs.includes(k) || S(b).access.includes(k)) pause(b, k + ' 已不可用')
          draw()
        }
        return (
          <div className="item" key={k}>
            <div className="bar wrap">
              <div className="grow">
                <b>{k}</b>
                <small>
                  {l.enabled ? '已启用' : '未启用'} · {l.online ? '已连通' : '未连接'} ·{' '}
                  {linkOK(k) ? '项目可用' : allowed ? '本项目不可用' : '仅限本机，无法使用'}
                </small>
              </div>
              {!l.enabled ? (
                <button disabled={!allowed} onClick={() => panel('审核连接器', { k })}>
                  审核并安装
                </button>
              ) : (
                <>
                  <button
                    onClick={() =>
                      l.online
                        ? panel('断开连接', { k, applyChange: () => update({ online: false }) })
                        : update({ online: true })
                    }
                  >
                    {l.online ? '断开连接' : '连接'}
                  </button>
                  <button
                    disabled={!l.online && !l.grant}
                    onClick={() =>
                      l.grant
                        ? panel('撤销项目授权', { k, applyChange: () => update({ grant: false }) })
                        : update({ grant: true })
                    }
                  >
                    {l.grant ? '撤销项目授权' : '授权本项目'}
                  </button>
                </>
              )}
            </div>
            <small>
              岗位依赖 ·{' '}
              {roster()
                .filter((b) => b.needs.includes(k))
                .map((b) => b.name)
                .join('、') || '无'}
            </small>
          </div>
        )
      })}
    </>
  )
}
export function Handover() {
  const title = ui.modal,
    d = ui.data,
    b = d.b,
    all = title === '停用'
  const p = P(),
    list = pending(b),
    s = S(b)
  const other = all && T().projects.some((y) => y !== p && (pending(b, y).length || S(b, y).running))
  const candidates = roster().filter((y) => y !== b && !y.chief && !workGuard(y))
  const receiver = candidates.find((x) => x.id === d.receiver),
    needed = list.length || s.running || title === '离岗交接'
  function done() {
    if (other || (needed && !receiver)) return
    if (receiver) {
      for (const j of list) {
        j.owner = receiver.id
        if (j.status === '进行中') j.status = '已暂停'
        j.events.push(stamp() + ' · ' + b.name + ' 交给 ' + receiver.name + '，待接手确认')
      }
      if (s.running) {
        const target = S(receiver)
        target.routine = s.routine
        target.when = s.when
        target.running = false
        s.routine = ''
      }
    }
    const note = b.name + ' · ' + title + ' · ' + (receiver ? '交给 ' + receiver.name : '无在途工作')
    p.history.push(note)
    for (const pr of all ? T().projects : [p]) {
      const seat = S(b, pr)
      Object.assign(seat, {
        grant: false,
        readOnly: false,
        access: [],
        running: false,
        joined: false,
        version: (seat.version || 0) + 1,
      })
    }
    if (all) b.active = false
    if (title === '结束任期') {
      b.ended = stamp()
      b.active = false
      ui.lastConfig = null
    }
    go(receiver || null, '工作', { notice: note })
  }
  return (
    <Dialog
      title={title + '前交接'}
      foot={
        <>
          <button onClick={() => panel(null)}>取消</button>
          <button className="primary" disabled={!!other || (!!needed && !receiver)} onClick={done}>
            确认{title}
          </button>
        </>
      }
    >
      <Project />
      <h3>
        {b.name} · {list.length} 项未结
      </h3>
      {list.map((j) => (
        <Row
          key={j.id}
          name={j.title}
          hint={j.status + ' · ' + j.versions.length + ' 版成果 · ' + j.accept}
        />
      ))}
      <p>运行中的计划 · {s.running ? s.routine : '无'}</p>
      {other ? (
        <p className="danger">请先移交其他项目工作</p>
      ) : needed ? (
        <>
          <h3>移交给</h3>
          {candidates.map((y) => (
            <button
              key={y.id}
              disabled={s.running && !!S(y).routine}
              aria-pressed={receiver === y}
              className={receiver === y ? 'selected' : ''}
              onClick={() => change(d, { receiver: y.id })}
            >
              <Face b={y} />
              {y.name}
              {s.running && S(y).routine ? ' · 已有计划' : ''}
            </button>
          ))}
          {!candidates.length && <p>没有可接手的成员</p>}
        </>
      ) : null}
      <p>
        {title === '结束任期'
          ? '保留历史，撤权并归档成员'
          : all
            ? '停用并解除全部项目授权'
            : '移出项目并撤销访问'}
      </p>
    </Dialog>
  )
}
export function WorkModal() {
  const title = ui.modal,
    d = ui.data,
    { m, k, j } = d,
    b = d.b || B(),
    s = d.s || (b && S(b))
  let body
  switch (title) {
    case '撤销项目授权':
    case '断开连接':
    case '撤销访问':
      body = (
        <>
          <p>
            {d.k || b.name} · {P().name}
          </p>
          <button
            className="danger outline"
            onClick={() => {
              d.applyChange()
              panel(null)
            }}
          >
            确认{title}
          </button>
        </>
      )
      break
    case '授权工具':
      body = (
        <>
          <p>
            {P().name} · {b.name} · {k}
          </p>
          <button
            className="primary"
            disabled={!s.grant || !s.joined || !linkOK(k)}
            onClick={() => {
              if (s.grant && s.joined && linkOK(k) && !s.access.includes(k)) {
                s.access.push(k)
                s.version = (s.version || 0) + 1
              }
              panel(null)
            }}
          >
            允许读取{k}
          </button>
        </>
      )
      break
    case '授予访问':
      body = (
        <>
          <Project />
          <p>{b.name} · 话题、任务与工作稿</p>
          {tools.map((k) => (
            <Tick key={k} on={d.access.includes(k)} act={() => flip(d.access, k)}>
              {k} · {linkOK(k) ? '允许读取' : '待连接器授权'}
            </Tick>
          ))}
          <button
            className="primary"
            onClick={() => {
              s.readOnly = false
              s.version = (s.version || 0) + 1
              s.grant = true
              s.access = d.access
              if (workGuard(b)) pause(b, '授权已调整')
              panel(null)
            }}
          >
            确认授权
          </button>
        </>
      )
      break
    case '审核连接器':
    case '审核并安装':
      body = (
        <>
          <h3>{k}</h3>
          <p>{methods[k]?.join('。') || '仅读取已授权资料'}</p>

          <button
            className="primary"
            onClick={() => {
              if (methods[k]) T().installed[k] = 1
              else P().links[k].enabled = true
              panel(null)
            }}
          >
            确认安装
          </button>
        </>
      )
      break
    case '新增通用规则':
      body = ['标注依据与不确定项', '区分事实与推断', '列出待确认的问题'].map((text) => (
        <button
          className="line"
          disabled={b.rules.some((m) => m.text === text)}
          key={text}
          onClick={() => {
            b.rules.push({ ...memo(text, 0, 0, '内置方法'), locked: true })
            panel(null)
          }}
        >
          {text}
        </button>
      ))
      break
    case '新增记忆':
    case '审阅记忆': {
      const blocked = [...(temporary(b) ? [] : b.rules), ...s.mem].some(
        (x) => x.blocked && x.text === d.text?.trim(),
      )
      body = (
        <>
          <Field o={d} k="text" label="记忆内容" area />
          {!m && (
            <Field
              o={d}
              k="zone"
              label="归属"
              options={zones.slice(1).filter((z) => !ui.q?.group || z !== zones[2])}
            />
          )}
          {m?.zone === 3 && (
            <button
              disabled={blocked || !d.text?.trim()}
              onClick={() => {
                Object.assign(m, { zone: 1, locked: true, text: d.text.trim(), source: '人工审阅' })
                panel(null)
              }}
            >
              通过为项目事实
            </button>
          )}
          {blocked && <p className="danger">这条内容已拉黑。</p>}
          <div className="bar wrap">
            {!temporary(b) &&
              m?.zone === 3 &&
              m.safe &&
              m.text === d.text &&
              !b.rules.some((x) => x.text === m.text) && (
                <button
                  onClick={() => {
                    b.rules.push(memo(m.text, 0, 0, '人工审阅'))
                    s.mem = s.mem.filter((x) => x !== m)
                    panel(null)
                  }}
                >
                  批准为通用规则
                </button>
              )}
            {m && (
              <button
                className="danger"
                onClick={() => {
                  m.blocked = true
                  for (const q of [...threads(b), ui.q].filter(Boolean))
                    q.picked = q.picked.filter((x) => x !== m.id)
                  panel(null)
                }}
              >
                撤销并拉黑
              </button>
            )}
            <button
              className="primary"
              disabled={blocked || !d.text?.trim() || (m?.zone === 0 && m.text !== d.text)}
              onClick={() => {
                if (m)
                  Object.assign(m, {
                    safe: m.safe && m.text === d.text.trim(),
                    text: d.text.trim(),
                    locked: true,
                  })
                else s.mem.push(memo(d.text.trim(), zones.indexOf(d.zone)))
                panel(null)
              }}
            >
              {m ? '编辑并锁定' : '保存记忆'}
            </button>
          </div>
          {m && (
            <>
              <h4>有效期</h4>
              {[7, 30, 0, -1].map((n) => (
                <button
                  key={n}
                  onClick={() => {
                    m.until = n ? Date.now() + n * 86400000 : 0
                    panel(null)
                  }}
                >
                  {n === 0 ? '长期' : n === -1 ? '立即到期' : n + ' 天'}
                </button>
              ))}
            </>
          )}
        </>
      )
      break
    }
    case '建立任务':
      body = (
        <>
          <Field o={d} k="title" label="目标" />
          <Field o={d} k="evidence" label="依据" area />
          <Field o={d} k="accept" label="完成条件" />
          <button
            className="primary"
            disabled={![d.title, d.evidence, d.accept].every((x) => x?.trim())}
            onClick={() => {
              const job = task(b.id, d.title, d.evidence, d.accept)
              P().tasks.unshift(job)
              set({ job, modal: null })
            }}
          >
            建立任务
          </button>
        </>
      )
      break
    case '退回补充':
    case '提交工作稿':
      body = (
        <>
          <Field o={d} k="text" label={title === '退回补充' ? '需要补充什么' : '工作稿内容'} area />
          <button
            className="primary"
            disabled={!d.text?.trim()}
            onClick={() => {
              if (title === '退回补充') progress(j, '已退回', '你退回补充 · ' + d.text)
              else {
                j.versions.push({ by: b.name, text: d.text, time: stamp() })
                progress(j, '待我决定', '提交第 ' + j.versions.length + ' 版')
              }
              panel(null)
            }}
          >
            确认{title}
          </button>
        </>
      )
      break
    case '查看版本':
      body = (
        <>
          <h2>{j.title}</h2>
          {j.versions.map((v, i) => (
            <button
              key={i}
              aria-pressed={(d.version ?? j.versions.length - 1) === i}
              className={(d.version ?? j.versions.length - 1) === i ? 'selected' : ''}
              onClick={() => change(d, { version: i })}
            >
              第 {i + 1} 版
            </button>
          ))}
          <blockquote>{j.versions[d.version ?? j.versions.length - 1].text}</blockquote>
          <small>{j.evidence}</small>
        </>
      )
      break
    default:
      return <ChatModal />
  }
  return <Dialog title={title}>{body}</Dialog>
}
