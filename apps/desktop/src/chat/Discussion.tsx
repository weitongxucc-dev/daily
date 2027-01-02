import { useState } from 'react'
import { LockKeyhole } from 'lucide-react'
import { api, refresh, type Bot, type Conversation, type Dissent } from '../lib/bridge.ts'
import { useAction } from '../Common.tsx'
import { nameOf } from './chat-model.ts'

const verdicts: Record<string,string> = {
  counter_evidence: '存在反证', insufficient_evidence: '证据不足', alternative_exists: '另有可行方案'
}
const resolutions: Record<string,string> = {
  adopt_dissent: '采纳异议', keep_with_rationale: '说明理由并保留原案', defer_evidence: '暂缓并补充证据'
}
const sections: Record<string,string> = {
  background: '背景', facts: '事实', problem: '问题', causes: '原因', goals: '目标', options: '方案',
  consensus: '共识', disputes: '分歧', risks: '风险', validation: '验证', metrics: '指标', recommendation: '建议'
}

function Decision({ item, author, resolve }: {
  item: Dissent, author: string, resolve: (resolution: string, note: string) => Promise<void>
}) {
  const [decision, select] = useState('')
  const [note, set] = useState('')
  const {run, busy, notice} = useAction()
  return <div className="dissent">
    <strong>盲审分歧 · {author} · {verdicts[item.verdict]}</strong>
    {item.rationale && <div>{item.rationale}</div>}
    <div className="row wrap">
      <select aria-label="处理方式" value={decision} disabled={busy} onChange={e => select(e.target.value)}>
        <option value="">选择处理方式</option>
        {Object.entries(resolutions).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
      <input aria-label="处理理由" placeholder="写下处理理由" disabled={busy} value={note} onChange={e => set(e.target.value)}/>
      <button disabled={!decision || !note.trim() || busy}
        onClick={() => void run(() => resolve(decision, note.trim()))}>确认处理</button>
    </div>
    {notice}
  </div>
}

export function Discussion({ chat, bots, retry }: {chat: Conversation, bots: Bot[], retry: () => void}) {
  const {run, busy, notice} = useAction()
  const pending = chat.dissents?.filter(d => d.status === 'open' && d.draftVersion === chat.version) ?? []
  const history = chat.dissents?.filter(d => !pending.includes(d))
  const blocks = chat.blocks?.filter(b => b.content) ?? []
  async function act(action: string, data?: object) {
    try {
      await api('/conversations/' + chat.conversationId + action, action ? 'POST' : 'PATCH',
        { projectId: chat.projectId, actor:'human', ...data })
    } finally { retry() }
  }
  return <div className="review">
    <div className="row wrap">
      <details>
        <summary>立项工作稿 · 第 {chat.version} 版</summary>
        <small>主笔 · {nameOf(bots, chat.authorBotId)}</small>
        {blocks.map(b => <p key={b.section}><strong>{sections[b.section]}</strong>　{b.content}</p>)}
        {!blocks.length && <p>工作稿还没有内容。</p>}
        {history?.map(d => <p key={d.dissentId}>第 {d.draftVersion} 版 · {verdicts[d.verdict]}
          {d.rationale?.trim() && ' · ' + d.rationale}
          {d.resolution ? ' · ' + resolutions[d.resolution] + ' · ' + d.note : ' · 旧版未处理'}</p>)}
      </details>
      {chat.frozenAt ? <small className="row end"><LockKeyhole/>立项稿已冻结</small> : <>
        {!!pending.length ? <small>待处理分歧 {pending.length} 项</small>
          : !!chat.pending_independent_review && <small>等待独立审查</small>}
        {chat.factDeltaPending && <button disabled={busy}
          onClick={() => void run(() => act('', {factRev: chat.factRev}))}>已核对最新事实</button>}
        <button className="end" disabled={busy} onClick={() => void run(() => act('/freeze'))}>
          <LockKeyhole/>冻结立项稿</button>
      </>}
    </div>
    {notice}
    {pending.map(d => <Decision key={d.dissentId} item={d} author={nameOf(bots, d.reviewerBotId)}
      resolve={(resolution, note) => act('/dissents/' + d.dissentId + '/resolve', {resolution, note})}/>)}
  </div>
}

export function Grant({ project, bots }: {project: string, bots: Bot[]}) {
  const {run, busy, notice} = useAction()
  const missing = bots.filter(b => b.active && !b.member)
  const [chosen, set] = useState<string[]>(['fdeer'])
  const selected = missing.filter(b => chosen.includes(b.botId))
  if (!missing.length) return null
  return <details className="grant" open={missing.some(b => b.botId === 'fdeer')}>
    <summary>授权助手参与项目</summary>
    <div className="row wrap">
      {missing.map(b => <label key={b.botId}>
        <input type="checkbox" checked={chosen.includes(b.botId)} disabled={busy || b.botId === 'fdeer'}
          onChange={e => set(e.target.checked ? [...chosen,b.botId] : chosen.filter(id => id !== b.botId))}/>
        {b.name}{b.botId === 'fdeer' && '（讨论必需）'}</label>)}
      <button disabled={busy || !selected.length} onClick={() => void run(async () => {
        for (const {botId} of selected) await api('/bots', 'PATCH', {projectId:project, botId, member:true})
        refresh('/bots?projectId=' + project)
      })}>确认授权</button>
    </div>
    {notice}
  </details>
}
