import { useEffect, useRef, useState } from 'react'
import { Plus, Hexagon, ArrowLeft } from 'lucide-react'
import { api, engineNames, useData, refresh, type Bot, type Engine } from './lib/bridge.ts'
import { clearDraft, Inline, Read, useAction } from './Common.tsx'

function Profile({ bot }: { bot: Bot }) {
  const soul = useData<{content:string}[]>('/bots/' + bot.botId + '/soul')
  return <section><h2>职业人格</h2>
    <Read source={soul}>{rows => <p>{rows[0]?.content ?? '这位助手还没有职业说明。'}</p>}</Read>
    <Inline id={bot.botId} label="更改助手名称" autoFocus={false} save={async name => {
      await api('/bots', 'PATCH', { botId: bot.botId, name })
      refresh('/bots')
    }}/>
  </section>
}

function Member({ bot, select }: {bot: Bot, select: () => void}) {
  const action = useAction()
  return <div className="line"><div className="row between">
    <button className="name" onClick={select}>
      {bot.always_active ? <Hexagon/> : <span className="avatar">{bot.name.slice(0, 1)}</span>}{bot.name}
    </button>
    {bot.always_active ? <small>常驻</small> : <button role="switch" aria-checked={!!bot.active}
      disabled={action.busy} onClick={() => action.run(async () => {
        await api('/bots', 'PATCH', { botId: bot.botId, active: !bot.active })
        refresh('/bots')
      })}>{bot.active ? '已开启' : '已停用'}</button>}
  </div>{action.notice}</div>
}

export function Bots() {
  const bots = useData<Bot[]>('/bots')
  const engines = useData<Engine[]>('/engines/probe')
  const [id, select] = useState('')
  const [adding, add] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  function cancelNewBot() { clearDraft('new-bot'); add(false) }
  useEffect(() => { if (adding) dialog.current?.showModal() }, [adding])
  const current = bots.data?.find(b => b.botId === id)
  return <div className="page">
    <div className="row between">
      <h1>{current ? <button onClick={() => select('')}><ArrowLeft/>{current.name}</button> : '助手与能力'}</h1>
      <button onClick={() => add(true)}><Plus/>新建助手</button>
    </div>
    {adding && <dialog ref={dialog} onCancel={cancelNewBot}>
      <h2>新建助手</h2>
      <Inline id="new-bot" label="助手名称" cancel={cancelNewBot} save={async name => {
        const bot = await api<Bot>('/bots', 'POST', { name })
        add(false); select(bot.botId); bots.retry()
      }}/>
    </dialog>}
    <Read source={bots}>{rows => current ? <Profile key={id} bot={current}/> :
      ['首席幕僚','骨干成员','我的成员'].map((title, index) => {
        const list = rows.filter(b => (b.always_active ? 0 : b.botId.length === 36 ? 2 : 1) === index)
        return list.length > 0 && <section key={title}><h3>{title}</h3>
          {list.map(bot => <Member key={bot.botId} bot={bot} select={() => select(bot.botId)}/>)}
        </section>
      })}</Read>
    <h3>本机执行引擎</h3>
    <Read source={engines}>{rows => rows.filter(r => engineNames[r.engine]).map(r =>
      <div className="line row between" key={r.engine}>{engineNames[r.engine]}
        <small>{r.available ? '已检测到' : '未检测到'}</small></div>)}</Read>
  </div>
}
