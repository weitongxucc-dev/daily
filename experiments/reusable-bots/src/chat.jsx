import React, { useLayoutEffect, useRef } from 'react'
import {
  ArrowUp,
  Copy,
  MessagesSquare,
  Brain,
  BookOpen,
  FileCheck2,
  ShieldCheck,
  Link2,
  Users,
} from 'lucide-react'
import {
  ui,
  T,
  P,
  B,
  S,
  threads,
  guard,
  roster,
  missingTool,
  linkOK,
  memories,
  snapshot,
  stamp,
  jobs,
  memo,
} from './store'
import {
  subject,
  group,
  Face,
  Grant,
  Row,
  Tick,
  Dialog,
  Field,
  set,
  panel,
  change,
  flip,
  chat,
} from './ui'
import { ModelButton, ModelInfo } from './models'
import { editor } from './editor'
import { failures } from '@provider/contract'
import { resolveModel, modelError } from './model-contract'

function send(q) {
  const b = B(),
    m = resolveModel(b, q),
    why = guard(b, q, m)
  if (!q.draft.trim() || why) return
  if (q.picked.some((k) => !memories(b, q.group).some((x) => x.id === k)))
    return set({ notice: '记忆失效，请重新选择' })
  const snap = snapshot(b, q, m)
  if (ui.projectDraft[b.id] === q) delete ui.projectDraft[b.id]
  if (!P().threads.includes(q)) P().threads.unshift(q)
  else P().threads = [q, ...P().threads.filter((t) => t !== q)]
  const answer = [
    b.soul,
    ...snap.skills.map((x) => x.method),
    snap.memory.length ? '本轮参考 ' + snap.memory.length + ' 条已选内容。' : '',
    b.rule,
  ]
    .filter(Boolean)
    .join(' ')
  q.messages.push({ question: q.draft.trim(), answer, time: snap.time, snap })
  Object.assign(q, { turn: null, draft: '', picked: [], skills: [] })
  set({ notice: '' })
}
function bActive(q) {
  return B(q.bot).active && S(B(q.bot)).grant
}
function Actions({ text, time }) {
  return (
    <div className="bar actions">
      <small>{time}</small>
      <button
        aria-label="复制"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
            set({ notice: '已复制' })
          } catch (error) {
            set({ notice: '复制失败，请手动选择' })
          }
        }}
      >
        <Copy />
      </button>
    </div>
  )
}
function Message({ x, q }) {
  return (
    <section className="message">
      <div className="turn mine" tabIndex={0}>
        <p>{x.question}</p>
        <Actions text={x.question} time={x.time} />
      </div>
      {x.snap ? (
        <div className="turn" tabIndex={0}>
          <div className="bar">
            <Face n={26} pic={x.snap.pic} />
            <b>{x.snap.name}</b>
            <small>{x.snap.model.modelId}</small>
          </div>
          <p>{x.answer}</p>
          <div className="bar wrap tools">
            <button onClick={() => panel('本轮记录', { snap: x.snap })}>
              <FileCheck2 />
              本轮记录
            </button>
            {!x.review && q.group && bActive(q) && (
              <button onClick={() => panel('独立复核', { x, q, author: x.snap.model })}>
                <ShieldCheck />
                独立复核
              </button>
            )}
            {!q.group && !B().ended && (
              <button
                onClick={() =>
                  x.saved
                    ? editor(B(), '记忆与权限')
                    : panel('留为记忆', { x, text: '', zone: '仅私聊' })
                }
              >
                {x.saved ? '查看记忆' : '留为记忆'}
              </button>
            )}
            {!B(x.snap.botId)?.ended && (
              <button onClick={() => panel('改进建议', { x, b: B(x.snap.botId) })}>改进建议</button>
            )}
            <Actions text={x.answer} time={x.time} />
          </div>
        </div>
      ) : (
        <small>未记录回复</small>
      )}
    </section>
  )
}
export function Topics() {
  const b = B(),
    draft = ui.projectDraft[b.id]
  return (
    <section className="topics">
      <h2>最近话题</h2>
      {draft && <Row name="继续草稿" hint={draft.draft} act={() => chat(b, draft)} />}
      {threads().map((q) => (
        <Row
          key={q.id}
          name={subject(q)}
          hint={(q.group ? '群聊' : '私聊') + ' · ' + (q.messages.at(-1)?.time || '待发送')}
          act={() => chat(b, q)}
          icon={MessagesSquare}
        />
      ))}
      {!threads().length && !draft && <p className="dim">暂无话题</p>}
    </section>
  )
}
export function Chat() {
  const b = B(),
    q = ui.q,
    box = useRef(),
    why = guard(b, q),
    missing = missingTool(b, q),
    s = S(),
    alt = s.backup && resolveModel(b, { turn: s.backup })
  useLayoutEffect(() => {
    box.current.scrollTop = box.current.scrollHeight
  }, [q, q.messages.length])
  const j = jobs().find((j) => j.id === q.job)
  return (
    <div className="chat">
      <div className="flow" ref={box}>
        <div className="reading">
          {!q.messages.length && (
            <p className="greeting">{q.group ? q.members.map((id) => B(id).name).join('、') : b.goal}</p>
          )}
          {q.messages.map((x, i) => (
            <Message q={q} key={i} x={x} />
          ))}
        </div>
      </div>
      {b.ended ? (
        <div className="composer bar">
          <small>任期已结束</small>
          {q.group && <button onClick={() => panel('选择答复人', { q })}>选择答复人</button>}
        </div>
      ) : (
        <div className="composer">
          {why && (
            <div className="bar wrap">
              <span className="danger">已暂停 · {why}</span>
              <Grant />
              {s.grant && missing && linkOK(missing) && (
                <button onClick={() => panel('授权工具', { b, k: missing })}>授权{missing}</button>
              )}
              {alt &&
                !modelError(alt) &&
                modelError(resolveModel(b, q)) &&
                alt.sourceKind ===
                  T().service.models.find(
                    (m) =>
                      m.connectionId ===
                      (
                        q.turn ||
                        q.session ||
                        s.model ||
                        P().defaults[b.slot] ||
                        T().service.defaults[b.slot]
                      )?.connectionId,
                  )?.sourceKind && (
                  <button onClick={() => change(q, { turn: s.backup })}>仅本轮改用 {alt.modelId}</button>
                )}
            </div>
          )}
          <div className="bar wrap chips">
            <button onClick={() => panel('本轮记忆', { q })}>
              <Brain />
              本轮记忆 {q.picked.length || ''}
            </button>
            <button onClick={() => panel('本轮技能', { q })}>
              <BookOpen />
              本轮技能 {q.skills.join('、')}
            </button>
            {!b.chief && (
              <button onClick={() => panel('关联任务', { q })}>
                <Link2 />
                {j?.title || '关联任务'}
              </button>
            )}
            {q.group ? (
              <button className="end" onClick={() => panel('选择答复人', { q })}>
                <Face b={b} n={18} />
                {b.name} 答复
              </button>
            ) : (
              <button className="end" onClick={group}>
                <Users />
                新建群聊
              </button>
            )}
          </div>
          <textarea
            aria-label="消息"
            placeholder="写下你的问题…"
            value={q.draft}
            onChange={(e) => {
              change(q, { draft: e.target.value })
              if (e.target.value.endsWith('$')) panel('本轮技能', { q })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send(q)
              }
            }}
          />
          <div className="bar">
            <ModelButton q={q} />
            <button
              aria-label="发出"
              className="primary end"
              disabled={!!why || !q.draft.trim()}
              onClick={() => send(q)}
            >
              <ArrowUp />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
export function Trace({ snap: x }) {
  return (
    <>
      <h2>
        {x.name} · {x.role} · 岗位第 {x.roleRev} 版
      </h2>
      <p>
        {x.project} · {x.group ? '群聊' : '私聊'} · {x.time}
      </p>
      <h3>所用模型</h3>
      <ModelInfo m={x.model} />
      <h3>本轮记忆</h3>
      {x.memory.map((m) => (
        <p key={m.id}>
          {m.text}
          <small>{m.source}</small>
        </p>
      ))}
      {!x.memory.length && '未选入'}
      <h3>本轮技能</h3>
      {x.skills.map((k) => (
        <p key={k.title}>
          {k.title} · 第 {k.v} 版<small>{k.method}</small>
        </p>
      ))}
      {!x.skills.length && '未调用'}
      {x.reviewOf && <small>独立复核 · 已关联原回复</small>}
      <h3>访问边界</h3>
      {x.settings.readOnly && <small>只读访问</small>}
      <p>
        {x.scope} · 授权第 {x.model.grantVersion} 版 · 获准工具 {x.access.join('、') || '无'} ·
        未调用外部工具
      </p>
      <details>
        <summary>当时的工作规程</summary>
        <p>{x.goal}</p>
        <p>
          {x.soul} · {x.tone}
        </p>
        <p>{x.rule}</p>
      </details>
    </>
  )
}
export function ChatModal() {
  const title = ui.modal,
    d = ui.data,
    { q, x } = d,
    b = B()
  let body
  switch (title) {
    case '选择答复人':
      body = (
        <>
          {roster()
            .filter((y) => q.members.includes(y.id) && !y.chief && y.active && S(y).grant)
            .map((y) => (
              <Row
                key={y.id}
                name={y.name}
                hint={guard(y) || y.role}
                act={() => {
                  chat(y, q)
                }}
              >
                <Face b={y} />
              </Row>
            ))}
        </>
      )
      break
    case '本轮记录':
      body = <Trace snap={d.snap} />
      break
    case '本轮记忆': {
      const list = memories(b, q.group)
      body = (
        <>
          {list.map((m) => (
            <Tick key={m.id} on={q.picked.includes(m.id)} act={() => flip(q.picked, m.id)}>
              {m.text}
            </Tick>
          ))}
          {!list.length && <p>没有可用记忆。</p>}
          <button
            onClick={() => {
              q.picked = q.picked.filter((k) => list.some((m) => m.id === k))
              panel(null)
            }}
          >
            完成
          </button>
        </>
      )
      break
    }
    case '本轮技能':
      body = (
        <>
          {q.skills
            .filter((k) => !b.pins[k])
            .map((k) => (
              <button key={k} onClick={() => flip(q.skills, k)}>
                移除已卸下的{k}
              </button>
            ))}
          {Object.entries(b.pins).map(([k, v]) => (
            <Tick
              key={k}
              on={q.skills.includes(k)}
              disabled={!T().installed[k]}
              act={() => {
                flip(q.skills, k)
                if (q.draft.endsWith('$')) q.draft = q.draft.slice(0, -1)
              }}
            >
              {k} · 第 {v} 版 {!T().installed[k] ? '待安装' : ''}
            </Tick>
          ))}
          {!Object.keys(b.pins).length && <p>还没有装备技能。</p>}
          <button onClick={() => panel(null)}>完成</button>
        </>
      )
      break
    case '关联任务':
      body = (
        <>
          {jobs().map((j) => (
            <Row
              key={j.id}
              name={j.title}
              act={() => {
                q.job = j.id
                panel(null)
              }}
            />
          ))}
          <button
            onClick={() => {
              q.job = null
              panel(null)
            }}
          >
            解除关联
          </button>
        </>
      )
      break
    case '留为记忆':
    case '改进建议':
      body = (
        <>
          <Field o={d} k="text" label={title === '留为记忆' ? '记住什么' : '改进方法'} area />
          {title === '留为记忆' && (
            <Field o={d} k="zone" label="可见范围" options={['仅私聊', '项目事实']} />
          )}
          <button
            disabled={
              !d.text?.trim() || S(d.b || b).mem.some((m) => m.blocked && m.text === d.text.trim())
            }
            className="primary"
            onClick={() => {
              if (title === '留为记忆') {
                S().mem.push(memo(d.text.trim(), d.zone === '仅私聊' ? 2 : 1, 7, '来自私聊 · ' + x.time))
                x.saved = true
              } else S(d.b || b).mem.push(memo(d.text.trim(), 3, 0, '反馈 · ' + x.time))
              panel(null)
            }}
          >
            {title === '留为记忆' ? '保存 7 天' : '送交经验审阅'}
          </button>
        </>
      )
      break
    case '独立复核': {
      const list = roster().filter(
        (y) => !y.chief && y.active && q.members.includes(y.id) && y.id !== x.snap.botId && S(y).grant,
      )
      const reviewer = list.find((y) => y.id === d.who)
      const m = reviewer && resolveModel(reviewer, null, S(reviewer), d)
      const why = d.busy ? failures.in_progress : reviewer && guard(reviewer, null, m)
      body = (
        <>
          {list.map((y) => (
            <button
              key={y.id}
              aria-pressed={reviewer === y}
              className={reviewer === y ? 'selected' : ''}
              onClick={() => change(d, { who: y.id, model: null })}
            >
              <Face b={y} />
              {y.name}
            </button>
          ))}
          {!list.length && <p>群内暂无其他复核人</p>}
          {reviewer && (
            <>
              <h3>选择复核模型</h3>
              <ModelButton b={reviewer} review={d} />
              <p className={why ? 'danger' : ''}>{why || '不同家族 · 可进行独立复核'}</p>
              <button
                className="primary"
                disabled={!!why}
                onClick={() => {
                  if (d.busy || guard(reviewer, null, m)) return
                  d.busy = true
                  const snap = snapshot(
                    reviewer,
                    { group: true, picked: [], skills: [], author: d.author },
                    m,
                  )
                  snap.reviewOf = x.snap.id
                  q.messages.push({
                    question: '独立复核 · ' + x.snap.name + ' 的回复',
                    time: stamp(),
                    review: true,
                    snap,
                    answer: '复核要点 · ' + reviewer.soul,
                  })
                  panel(null)
                }}
              >
                发起复核
              </button>
            </>
          )}
        </>
      )
      break
    }
  }
  return <Dialog title={title}>{body}</Dialog>
}
