import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Plus, Waypoints } from 'lucide-react'
import { api, useData, refresh, engineNames, type Bot } from './lib/bridge.ts'
import { Empty, Inline, Read, useAction } from './Common.tsx'

const sections: Record<string, string> = { basics: '基本情况', org: '组织架构', process: '工作流程', systems: '业务系统', signals: '关注信号' }
type Fact = { blockId: string, section: string, content: string, conflict_pending: number }
export function Facts({ id }: { id: string }) {
  const path = '/projects/' + id + '/facts'
  const facts = useData<Fact[]>(path)
  const impacts = useData<{status: string}[]>('/projects/' + id + '/graph/impacts')
  const [section, set] = useState('basics')
  return <div className="page">
    <h1>企业档案</h1>
    <p>记下你目前了解的情况，随时补充。</p>
    <Inline label="添加项目事实" id={'fact-' + id} autoFocus={false} save={async content => {
      await api(path, 'POST', { section, content, actor: 'human', confirmationTier: 'raw_record', provenanceRefs: ['手动记录'] })
      facts.retry()
    }}>
      <select aria-label="事实分类" value={section} onChange={e => set(e.target.value)}>
        {Object.entries(sections).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </Inline>
    <Read source={impacts}>{rows => {
      const pending = rows.filter(r => r.status === 'pending_review')
      return pending.length > 0 && <p>有 {pending.length} 项变更影响待复核</p>
    }}</Read>
    <Read source={facts}>{rows => <details open><summary>项目概览 · {rows.length} 条记录</summary>
      {Object.entries(sections).map(([key, label]) => {
        const list = rows.filter(f => f.section === key)
        return <section className="line" key={key}><strong>{label}</strong>
          {!list.length && <small>待了解</small>}
          {list.map(f => <article key={f.blockId}>{f.content} {!!f.conflict_pending && <small>待核对</small>}</article>)}
        </section>
      })}
    </details>}</Read>
  </div>
}

type Task = { itemId: string, title: string, status: string, botId?: string, runId?: string,
  runStatus?: string, decision?: string, needsIndependentReview: boolean }
const columns = { queued: '待安排', active: '进行中', review: '待你确认', done: '已完成' }
const statuses: Record<string, string> = { paused: '已暂停', failed: '未完成', cancelled: '已取消', running: '正在执行',
  review: '等待确认', in_progress: '进行中', todo: '待启动', done: '已完成' }
type BoardData = Record<keyof typeof columns, Task[]>
type Actions = { id: string, trace: (run: string) => void }

function Card({ id, item, trace, bots, open, toggle }: Actions & {
  item: Task, bots: Bot[], open: boolean, toggle: () => void
}) {
  const { run, busy, notice } = useAction()
  const ref = useRef<HTMLElement>(null)
  const settings = useData<{engine: string}>(open && item.botId && item.status === 'todo'
    ? '/settings?projectId=' + id + '&itemId=' + item.itemId : '')
  useEffect(() => { if (open) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [open])
  const path = '/work-items/' + item.itemId + '/'
  function act(endpoint: string) {
    void run(async () => {
      const result = await api<{runId?: string}>(endpoint, 'POST', { projectId: id })
      refresh('home.updated')
      if (result.runId && (endpoint.endsWith('/runs') || endpoint.endsWith('/resume'))) trace(result.runId)
    })
  }
  const controls = '/runs/' + item.runId + '/'
  const decision = item.status === 'in_progress' ? 'submit' : item.needsIndependentReview ? 'verify' : 'accept'
  return <article className={'card' + (open ? ' selected' : '')} ref={ref}>
    <button className="title" aria-expanded={open} onClick={toggle}>{item.title}<ChevronDown/></button>
    <small>{item.botId ? bots.find(b => b.botId === item.botId)?.name ?? '助手' : '我自己'} · {statuses[item.status] ?? '待核对'}</small>
    {open && <>
      {item.botId && item.status === 'todo' && <Read source={settings} error="暂时无法读取任务的执行设置。">{s =>
        <p>执行方式 · {engineNames[s.engine]}{s.engine !== 'scripted' && '，可能产生费用'}</p>}</Read>}
      {item.decision === 'permission' && <p>需要启用助手并授权参与项目。</p>}
      {item.decision === 'unknown' && <p>请先核对上次操作的结果。</p>}
      <div className="row wrap">
        {item.status === 'todo' && <button className="primary" disabled={busy || !!item.decision || (!!item.botId && !settings.data)}
          onClick={() => act(path + (item.botId ? 'runs' : 'run'))}>启动</button>}
        {item.runStatus === 'running' && <button disabled={busy} onClick={() => act(controls + 'pause')}>暂停</button>}
        {item.runStatus === 'paused' && <button disabled={busy} onClick={() => act(controls + 'resume')}>续跑</button>}
        {['running','paused'].includes(item.runStatus ?? '') &&
          <button disabled={busy} onClick={() => act(controls + 'cancel')}>取消</button>}
        {item.runId && <button onClick={() => trace(item.runId!)}><Waypoints/>轨迹</button>}
      </div>
      {['in_progress','review'].includes(item.status) && !['unknown','failed'].includes(item.decision ?? '') &&
        <Inline id={decision + item.itemId} autoFocus={false}
          label={decision === 'submit' ? '填写完成说明' : decision === 'verify' ? '填写复核依据' : '填写验收依据'}
          save={async detail => {
            await api(path + 'decide', 'POST', { projectId: id, actor: 'human', decision, detail })
            refresh('home.updated')
          }}/>}
      {notice}
    </>}
  </article>
}

export function Board({ id, trace, focus }: Actions & {focus?: string}) {
  const board = useData<BoardData>('/projects/' + id + '/board')
  const bots = useData<Bot[]>('/bots?projectId=' + id)
  const [adding, add] = useState(false)
  const [chosen, choose] = useState('')
  const [selected, select] = useState(focus)
  const bot = bots.data?.find(b => b.botId === chosen && b.active)
  const grant = useAction()
  function close() { add(false); choose('') }
  return <div className="boardPage">
    <div className="row between"><h1>任务看板</h1>
      <button disabled={adding} onClick={() => add(true)}><Plus/>新建任务</button></div>
    {bots.error && <p role="alert">暂时无法读取项目助手。<button type="button" onClick={bots.retry}>重新加载</button></p>}
    {adding && <Inline label="任务标题" id={'item-' + id} cancel={close}
      disabled={!!chosen && !bot?.member} save={async title => {
        const item = await api<Task>('/work-items', 'POST', { projectId: id, title,
          executorMode: bot ? 'single_bot' : 'self', botId: bot?.botId })
        close(); trace(''); select(item.itemId); board.retry()
      }}>
      <div className="row wrap">
        <select aria-label="执行者" value={chosen} onChange={e => choose(e.target.value)}>
          <option value="">我自己做</option>
          {bots.data?.filter(b => b.active).map(b =>
            <option value={b.botId} key={b.botId}>{b.name}{!b.member && ' · 待授权'}</option>)}
        </select>
        {bot && !bot.member && <button type="button" disabled={grant.busy} onClick={() => grant.run(async () => {
          await api('/bots', 'PATCH', { projectId: id, botId: bot.botId, member: true })
          bots.retry()
        })}>授权参与本项目</button>}{grant.notice}
      </div>
    </Inline>}
    <Read source={board}>{data => <div className="columns">
      {(Object.keys(columns) as (keyof BoardData)[]).map(key => <section key={key}>
        <h3>{columns[key]} <small>{data[key].length}</small></h3>
        {data[key].map(item => <Card key={item.itemId} id={id} item={item} trace={trace} bots={bots.data ?? []}
          open={selected === item.itemId} toggle={() => {
            trace('')
            select(selected === item.itemId ? undefined : item.itemId)
          }}/>)}
      </section>)}
    </div>}</Read>
  </div>
}

type Delivery = { deliveryId: string, issue: string, version: number, stage: string, stale: number }
const stages: Record<string, string> = { produced: '已制作', accepted: '已验收', verified: '已验证', effective: '已生效',
  signed: '已签收', improved: '改善达标' }
function Portal({ id, delivery }: { id: string, delivery: string }) {
  const data = useData<Delivery & { items: { position: number, documented: number }[], handovers: {total:number, completed:number} }>(
    '/deliveries/' + delivery + '/portal?projectId=' + id)
  return <Read source={data}>{d => <section className="line">
    <h2>第 {d.version} 版 · {d.stale ? '待复核' : stages[d.stage] ?? '待确认'}</h2>
    {d.items.map(i => <p key={i.position}>交付项 {i.position} · {i.documented ? '已附凭据' : '待补充'}</p>)}
    <p>交接完成 {d.handovers.completed} 项，共 {d.handovers.total} 项</p>
  </section>}</Read>
}
export function Deliveries({ id, client, toggle }: { id: string, client: boolean, toggle: () => void }) {
  const list = useData<Delivery[]>('/projects/' + id + '/deliveries')
  return <div className="page"><div className="row between"><h1>交付清单</h1>
    <button onClick={toggle}>{client ? '退出客户视图' : '独立客户视图'}</button></div>
    <Read source={list}>{rows => rows.length ? rows.map(d => client ?
      <Portal key={d.deliveryId} id={id} delivery={d.deliveryId}/> :
      <section className="line" key={d.deliveryId}><strong>{d.issue}</strong>
        <p>第 {d.version} 版 · {d.stale ? '待复核' : stages[d.stage] ?? '待确认'}</p></section>) :
      <Empty>还没有交付记录。</Empty>}</Read>
  </div>
}
