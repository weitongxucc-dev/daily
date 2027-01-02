import React, { useReducer, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  PanelLeft,
  PanelRight,
  Search,
  Sun,
  Moon,
  Bell,
  Settings,
  Users,
  AudioLines,
  LibraryBig,
  Folder,
  Plus,
  MessagesSquare,
  ChevronLeft,
  UserRound,
  X,
} from 'lucide-react'
import {
  T,
  P,
  B,
  S,
  db,
  ui,
  topic,
  pending,
  switchProject,
  guard,
  archive,
  task,
  workGuard,
  temporary,
  roster,
} from './store'
import {
  Face,
  Icon,
  Row,
  Field,
  Dialog,
  Grant,
  Project,
  set,
  change,
  go,
  hub,
  panel,
  chat,
  bind,
  count,
  group,
  subject,
  Tick,
  flip,
  Switch,
} from './ui'
import { Editor, editor, collapse, toggle } from './editor'
import { Service, DemoService } from './models'
import { Chat, Topics } from './chat'
import { Work, WorkModal, Skills, Connections, Decisions, Handover } from './work'
const openJob = (b, j) => go(b, '工作', { job: j })
const openThread = (q) => chat(B(q.bot), q)
const decisions = () => P().tasks.filter((j) => j.status === '待我决定')
function Rail() {
  return (
    <aside className="sidebar">
      <div className="bar">
        <button className="logo" onClick={() => panel('今日工作')}>
          <span>D</span>Daily
        </button>
        <span className="grow" />
        <Icon glyph={Search} label="搜索" act={() => panel('搜索')} />
        <Icon glyph={PanelLeft} label="收起侧栏" act={() => set({ aside: false })} />
      </div>
      <div className="grow scroll">
        <button onClick={() => panel('快捷会议')}>
          <AudioLines />
          快捷会议
        </button>
        <button onClick={() => panel('资料库')}>
          <LibraryBig />
          资料库
        </button>
        <button aria-current="page" className="selected" onClick={() => hub()}>
          <Users />
          助手与能力
        </button>
        <h4>企业项目</h4>
        {T().projects.map((p, i) => (
          <button
            key={p.id}
            aria-pressed={p === P()}
            className={p === P() ? 'selected' : ''}
            onClick={() => switchTo(i, db.example)}
          >
            <Folder />
            {p.name}
          </button>
        ))}
        <div className="bar">
          <button className="grow" onClick={() => panel('全部会话')}>
            <MessagesSquare />
            全部会话
          </button>
          <Icon glyph={Plus} label="新建会话" act={() => panel('新建会话')} />
        </div>
        {P()
          .threads.slice(0, 6)
          .map((q) => (
            <button key={q.id} className="thread" onClick={() => openThread(q)}>
              <span className="ell">{ui.q?.group && !q.group ? '私聊话题' : subject(q)}</span>
            </button>
          ))}
      </div>

      <div className="bar">
        <button onClick={() => panel('今日工作')}>
          <UserRound />我
        </button>
        <span className="grow" />
        <Icon glyph={Bell} label="待我决定" act={() => panel('待我决定')} />
        <Icon glyph={ui.dark ? Sun : Moon} label="切换主题" act={() => set({ dark: !ui.dark })} />
        <Icon glyph={Settings} label="全局设置" act={() => panel('全局设置')} />
      </div>
    </aside>
  )
}
function switchTo(i, demo) {
  switchProject(i, demo)
  set({ aside: innerWidth > 850 && ui.aside })
}

function Member({ b }) {
  const j = pending(b).find((j) => j.status === '待我决定') || pending(b)[0]
  const status = j ? j.status + ' · ' + j.title : S(b).running ? S(b).routine : ''
  const on = ui.editor?.b === b
  return (
    <div className={'member bar ' + (!b.active ? 'rest ' : '') + (on ? 'selected' : '')}>
      <button className="grow" aria-pressed={on} onClick={() => (b.active ? go(b) : editor(b))}>
        <Face b={b} n={44} />
        <span className="grow">
          <b>{b.name}</b>
          <small>
            {b.role}
            {temporary(b) && (b.ended ? ' · 任期已结束' : ' · 临时任务')}
          </small>
        </span>
        {status && (
          <span className={'status ell ' + (j?.status === '待我决定' ? 'link' : 'dim')}>{status}</span>
        )}
      </button>
      {b.active ? (
        <>
          <div className="bar hover">
            <button onClick={() => chat(b)}>对话</button>
            <button onClick={() => editor(b)}>配置</button>
          </div>
          {!b.chief ? <Switch b={b} /> : <small>常驻</small>}
        </>
      ) : (
        <button className="hover" onClick={() => change(b, { active: true })}>
          启用
        </button>
      )}
    </div>
  )
}
function Hub() {
  const team = roster()
  return (
    <>
      <div className="bar wrap">
        <h1 className="grow">助手与能力</h1>
        {ui.tab === 'Bot' && (
          <button className="primary" onClick={() => editor()}>
            <Plus />
            新建 Bot
          </button>
        )}
      </div>
      <nav className="tabs">
        {['Bot', '技能', '连接器'].map((tab) => (
          <button key={tab} aria-pressed={tab === ui.tab} onClick={() => hub(tab)}>
            {tab}
          </button>
        ))}
        {ui.tab === 'Bot' && <small className="end">{count()}</small>}
      </nav>
      {ui.tab === 'Bot' ? (
        ['首席幕僚', '骨干成员', '我的成员'].map((label, i) => {
          const list = [
            team.filter((b) => b.chief),
            team.filter((b) => b.builtin && !b.chief),
            team.filter((b) => !b.builtin),
          ][i]
          return (
            <section className="chapter" key={label}>
              <h4>{label}</h4>
              {list.map((b) => (
                <Member b={b} key={b.id} />
              ))}
              {!list.length && <small>尚无成员</small>}
            </section>
          )
        })
      ) : ui.tab === '技能' ? (
        <Skills library />
      ) : (
        <Connections />
      )}
    </>
  )
}
function Person({ b }) {
  return (
    <>
      <div className="bar wrap">
        <Face b={b} n={56} />
        <div className="grow">
          <h1>{b.name}</h1>
          <small>
            {b.role}
            {temporary(b) && (b.ended ? ' · 任期已结束' : ' · 临时任务')}
          </small>
        </div>
        <Grant />
        {temporary(b) && !b.ended && !pending(b).length && (
          <button className="outline" onClick={() => panel('结束任期', { b })}>
            结束任期
          </button>
        )}
        {b.active && (
          <button className="primary" onClick={() => chat(b, topic(b))}>
            <Plus />
            新话题
          </button>
        )}
      </div>
      <nav className="tabs">
        {['工作', '对话'].map((v) => (
          <button key={v} aria-pressed={ui.section === v} onClick={() => set({ section: v, job: null })}>
            {v}
          </button>
        ))}
        <button className="end" onClick={group}>
          <Users />
          新建群聊
        </button>
      </nav>
      {ui.section === '对话' ? (
        <Topics />
      ) : ui.job ? (
        <Work />
      ) : (
        <div className="pair">
          <section>
            <Decisions />
            <Work />
          </section>
          <section>
            <Work files />
            <Topics />
          </section>
        </div>
      )}
    </>
  )
}
function Group({ d }) {
  const list = roster().filter((b) => !b.chief && b.active)
  const members = d.ids.map((id) => B(id))
  const grant = members.some((b) => !S(b).grant)
  function start() {
    for (const b of members) {
      const s = S(b)
      if (!s.grant)
        Object.assign(s, {
          joined: true,
          grant: true,
          readOnly: true,
          version: (s.version || 0) + 1,
          access: [],
        })
    }
    const b = members.find((b) => !guard(b) && S(b).reply !== '仅旁听') || members[0]
    const q = {
      ...topic(b, true),
      members: [T().bots[0].id, ...d.ids],
      title: d.title.trim(),
      draft: d.title,
      routes: {},
    }
    P().threads.unshift(q)
    chat(b, q)
  }
  return (
    <Dialog
      title="新建群聊"
      foot={
        <button className="primary end" onClick={start} disabled={!members.length || !d.title.trim()}>
          {grant ? '确认授权并开始讨论' : '开始讨论'}
        </button>
      }
    >
      <Field focus o={d} k="title" label="议题" ph="这次讨论什么？" />
      {list.map((b) => (
        <Tick key={b.id} on={d.ids.includes(b.id)} act={() => flip(d.ids, b.id)}>
          <Face b={b} />
          <span className="grow">
            <b>{b.name}</b>
            <small>
              {b.role}
              {temporary(b) && (b.ended ? ' · 任期已结束' : ' · 临时任务')}
            </small>
          </span>
          {!S(b).grant && <small>确认后授只读</small>}
        </Tick>
      ))}
      {!list.length && <p>请先启用专业成员</p>}
    </Dialog>
  )
}
function Overlay() {
  const title = ui.modal,
    d = ui.data
  if (!title) return null
  if (['停用', '移出项目', '离岗交接', '结束任期'].includes(title)) return <Handover />
  let body
  switch (title) {
    case '全局设置':
      body = <Service />
      break
    case '快捷会议':
      body = <p>未连接会议服务</p>
      break
    case '资料库':
      body = (
        <>
          {P().tasks.some((j) => j.versions.length)
            ? P()
                .tasks.filter((j) => j.versions.length)
                .map((j) => <Row key={j.id} name={j.title} act={() => panel('查看版本', { j })} />)
            : '当前项目尚无成果。'}
        </>
      )
      break
    case '全部会话':
      body = P().threads.length
        ? P().threads.map((q) => (
            <Row key={q.id} name={subject(q)} hint={B(q.bot).name} act={() => openThread(q)} />
          ))
        : '还没有会话。'
      break
    case '新建群聊':
      return <Group d={d} />
    case '新建会话':
      body = (
        <>
          <Row name="新建群聊" act={group} />
          {roster()
            .filter((b) => b.active)
            .map((b) => (
              <Row key={b.id} name={b.name} act={() => chat(b, topic(b))}>
                <Face b={b} />
              </Row>
            ))}
        </>
      )
      break
    case '搜索':
      body = (
        <>
          {title === '搜索' && <Field o={d} k="q" label="查找姓名或岗位" />}
          {roster()
            .filter((b) => (b.name + b.role).includes(d.q || ''))
            .map((b) => (
              <Row
                key={b.id}
                name={b.name}
                hint={pending(b).length + ' 项未结 · ' + (S(b).running ? '计划已开启' : b.role)}
                act={() => (b.active ? go(b) : editor(b))}
              >
                <Face b={b} />
              </Row>
            ))}
        </>
      )
      break
    case '今日工作':
    case '待我决定':
      body = (
        <>
          <p>
            {count()} · {decisions().length} 项待我决定
          </p>
          {decisions().map((j) => (
            <Row name={j.title} key={j.id} act={() => openJob(B(j.owner), j)} />
          ))}
        </>
      )
      break
    default:
      return <WorkModal />
  }
  return (
    <Dialog title={title}>
      {body}
      <p role="status">{ui.notice}</p>
    </Dialog>
  )
}
function Demo() {
  const b = ui.editor?.live ? ui.editor.b : B()
  const s = b && S(b)
  const ready = s?.running && !workGuard(b) && !pending(b).some((j) => j.routine === s.routine)
  const close = () => set({ demoOpen: false, result: '' })
  return (
    <div className="demo">
      <button
        className="dim"
        aria-expanded={!!ui.demoOpen}
        onClick={() => (ui.demoOpen ? close() : set({ demoOpen: true, result: '' }))}
      >
        演示 ▾
      </button>
      {ui.demoOpen && (
        <section className="pop scroll">
          <small>离线演练 · 仅用虚构资料</small>
          <button onClick={() => switchTo(0, !db.example)}>
            {db.example ? '返回空白项目' : '加载示例项目'}
          </button>
          <DemoService />
          <button
            disabled={!ready}
            onClick={() => {
              P().tasks.push({
                ...task(b.id, s.routine, '例行计划 · ' + s.when, '交我确认'),
                routine: s.routine,
              })
              close()
            }}
          >
            演练一次检查{b && ' · ' + b.name}
          </button>
          <hr />
          <b>演练存档</b>
          <small>本机未加密 · 恢复会替换当前进度</small>
          {['存档', '恢复', '清除'].map((a) => (
            <button
              key={a}
              onClick={() => {
                try {
                  archive(a)
                  set({ demoOpen: true, result: '已' + a })
                } catch (error) {
                  set({ result: '未完成，请检查存储与存档' })
                }
              }}
            >
              {a === '存档' ? '手动保存演练' : a + '存档'}
            </button>
          ))}
          <small role="status">{ui.result}</small>
        </section>
      )}
    </div>
  )
}
function Divider() {
  function resize(value) {
    set({ width: Math.max(45, Math.min(50, value)) })
  }
  return (
    <div
      role="separator"
      aria-label="调整右栏宽度"
      aria-orientation="vertical"
      aria-valuemin={45}
      aria-valuemax={50}
      aria-valuenow={ui.width || 48}
      tabIndex={0}
      className="divider"
      onKeyDown={(e) => {
        if (['ArrowLeft', 'ArrowRight'].includes(e.key))
          resize((ui.width || 48) + (e.key === 'ArrowLeft' ? 1 : -1))
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        set({ drag: true })
      }}
      onLostPointerCapture={() => set({ drag: false })}
      onPointerMove={(e) => {
        if (!ui.drag) return
        const box = e.currentTarget.parentElement.getBoundingClientRect()
        resize((100 * (box.right - e.clientX)) / box.width)
      }}
    />
  )
}
function App() {
  const [, render] = useReducer((n) => n + 1, 0)
  bind(render)
  useEffect(() => {
    const key = (e) => {
      if (document.querySelector('dialog[open]')) return
      if (e.metaKey || e.ctrlKey) {
        if (e.key === 'k') panel('搜索')
        else if (e.key === 'b') set({ aside: !ui.aside })
        else if (e.key === '\\') toggle()
        else return
        e.preventDefault()
      } else if (e.key === 'Escape') {
        const menu = document.querySelector('.menu[open]')
        if (ui.demoOpen) set({ demoOpen: false })
        else if (menu) menu.open = false
        else if (ui.editor) collapse()
        else if (innerWidth <= 850) set({ aside: false })
      }
    }
    const outside = (e) => {
      if (ui.demoOpen && !e.target.closest('.demo')) set({ demoOpen: false })
      const menu = document.querySelector('.menu[open]')
      if (menu && !menu.contains(e.target)) menu.open = false
      if (innerWidth <= 850 && ui.aside && !e.target.closest('.sidebar,dialog')) set({ aside: false })
    }
    const resize = () => set({ aside: innerWidth > 850 })
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', outside)
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointerdown', outside)
    }
  }, [])
  useEffect(() => {
    if (!ui.notice) return
    const timer = setTimeout(() => set({ notice: '' }), 2800)
    return () => clearTimeout(timer)
  }, [ui.notice])
  document.documentElement.classList.toggle('dark', ui.dark)
  const b = B(),
    q = ui.q
  return (
    <>
      {ui.aside && <Rail />}
      <div
        className={
          'workspace' +
          (ui.editor ? ' opened' : '') +
          (ui.full ? ' full' : '') +
          (ui.drag ? ' dragging' : '')
        }
        style={{ '--right': (ui.width || 48) + '%' }}
      >
        <main inert={!!ui.full}>
          <header>
            {!ui.aside && <Icon glyph={PanelLeft} label="展开侧栏" act={() => set({ aside: true })} />}
            {q ? (
              <button className="grow title" onClick={() => go(b)}>
                <ChevronLeft />
                <span className="ell">
                  {b.name} · {subject(q)}
                </span>
              </button>
            ) : (
              <>
                {b && (
                  <button onClick={() => hub()}>
                    <ChevronLeft />
                    Bot
                  </button>
                )}
                <span className="grow ell">
                  <Project />
                </span>
              </>
            )}
            {b && !b.ended && (
              <button
                className="config"
                aria-label="档案与配置"
                aria-expanded={!!ui.editor}
                onClick={toggle}
              >
                <PanelRight />
                <span>{q ? '档案与配置' : '配置'}</span>
              </button>
            )}
            <Demo />
          </header>
          {q ? <Chat /> : <div className="paper">{b ? <Person b={b} /> : <Hub />}</div>}
        </main>
        <aside className="dock" aria-label="档案与配置" aria-hidden={!ui.editor}>
          <Editor />
        </aside>
        {ui.editor && !ui.full && <Divider />}
      </div>
      <Overlay key={ui.modal} />
      {ui.notice && !ui.modal && (
        <button className="toast" role="status" onClick={() => set({ notice: '' })}>
          {ui.notice}
          <X />
        </button>
      )}
    </>
  )
}
if (location.hash === '#create') editor()
createRoot(document.getElementById('root')).render(<App />)
