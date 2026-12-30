import { useState } from 'react'
import { Mic, Pause, Plus } from 'lucide-react'
import { api, useData, type AudioCheck, type Speech } from './lib/bridge.ts'
import { Inline, Read, useAction } from './Common.tsx'

type Line = { utteranceId: string, text: string, speakerLabel: string, classification: string, status: string }
type Meeting = { meetingId: string, createdAt: number, title: string, status: string, summary?: string, utterances: Line[] }
const states: Record<string, string> = { recording: '录音中', paused: '未在录音', disconnected: '录音已中断', archived: '已归档' }

export function MeetingRoom({ split }: { split: boolean }) {
  const history = useData<Meeting[]>('/meetings')
  const [id, select] = useState('')
  const detail = useData<Meeting>(id ? '/meetings?meetingId=' + id : '', 4000)
  const check = useData<AudioCheck>('/audio/preflight')
  const models = useData<{engine: string, status: string}[]>('/audio/models')
  const policy = useData<Speech>('/audio/policy')
  const ready = models.data?.some(m => m.engine === policy.data?.asrEngine && m.status === 'ready')
  const action = useAction()
  const meeting = detail.data
  const recording = meeting?.status === 'recording'
  const archived = meeting?.status === 'archived'
  const lines = meeting?.utterances ?? []
  const insights = lines.filter(line => line.classification !== 'discussion')
  const path = '/meetings/' + id
  function sync(row: Meeting) {
    select(row.meetingId)
    history.retry()
    detail.retry()
  }
  async function record() {
    const status = recording ? 'paused' : 'recording'
    sync(await api<Meeting>(id ? path : '/meetings', id ? 'PATCH' : 'POST', { status, projectId: null }))
  }
  return <div className="room">
    <div className="row between wrap">
      <h1>{meeting?.title ?? '快捷会议'}</h1>
      <div className="row">
        {id && !recording && <button disabled={action.busy} onClick={() => select('')}><Plus/>新会议</button>}
        {!archived && <button className="primary" disabled={action.busy || (!!id && !meeting)
          || (!recording && !policy.data?.captureEnabled)} onClick={() => action.run(record)}>
          {recording ? <><Pause/>暂停录音</> : <><Mic/>开始录音</>}</button>}
      </div>
    </div>
    {action.notice}
    {id ? <Read source={detail}>{m => <small>{states[m.status]} · {new Date(m.createdAt).toLocaleString('zh-CN')}</small>}</Read>
      : <div className="row wrap">
        <Read source={policy}>{p => <small>{!p.captureEnabled ? '录音已关闭' :
          !p.liveAsrEnabled ? '实时转写已关闭' : ready ? '本机可转写' : '转写尚未就绪'}</small>}</Read>
        <Read source={check}>{c => <small>{c.mic.configured && c.mic.deviceAvailable ?
          '检测到麦克风' : '麦克风待检查，可先写手记'}</small>}</Read>
        {models.error && <button onClick={models.retry}>重新检查转写</button>}
      </div>}
    <div className={'streams' + (split ? ' stacked' : '')}>
      <section>
        <h2>会议记录</h2>
        <div className="scroll" key={'transcript-' + id}>
          {!id && <p>尚未开始。录音或提交一条手记后，会议会保存在本机。</p>}
          {meeting && !lines.length && <p>还没有发言记录。</p>}
          {lines.map(line => <article key={line.utteranceId}>
            <small>{line.speakerLabel}{line.status !== 'final' && ' · 待核对'}</small>
            <div>{line.text}</div>
          </article>)}
        </div>
        {!archived && <Inline key={id} id={'line-' + id} label="写下手记或发言" autoFocus={false}
          disabled={action.busy || (!!id && !meeting)}
          save={async text => {
            if (!id) sync(await api<Meeting>('/meetings', 'POST', { note: text }))
            else {
              await api(path + '/utterances', 'POST', { projectId: null, text, speakerLabel: '我的手记',
                startMs: Math.max(0, Date.now() - meeting!.createdAt) })
              detail.retry()
            }
          }}/>}
      </section>
      <section>
        <h2>讨论要点</h2>
        <div className="scroll">
          {!insights.length && !meeting?.summary && <p>已标注的共识、分歧和行动会显示在这里。</p>}
          {insights.map(line => <article key={line.utteranceId}>{line.text}</article>)}
          {meeting?.summary && <article><small>会议纪要</small><div>{meeting.summary}</div></article>}
        </div>
        {meeting && !archived && <Inline key={id} id={'archive-' + id} label="填写纪要并归档" autoFocus={false}
          disabled={action.busy} save={async summary => {
            sync(await api<Meeting>(path + '/archive', 'POST', { projectId: null, summary }))
          }}/>}
      </section>
    </div>
    {!id && <Read source={history}>{rows => rows.length > 0 && <div className="history">
      <h3>最近会议</h3>
      {rows.map(row => <button key={row.meetingId} onClick={() => select(row.meetingId)}>
        {row.title} · {new Date(row.createdAt).toLocaleString('zh-CN')} · {states[row.status]}</button>)}
    </div>}</Read>}
  </div>
}
