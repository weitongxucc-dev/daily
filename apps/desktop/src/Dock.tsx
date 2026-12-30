import { useLayoutEffect, useRef, useState } from 'react'
import { Globe, Settings2, Waypoints, X } from 'lucide-react'
import { api, engineNames, useData, refreshSpeechPolicy, type Speech } from './lib/bridge.ts'
import { Empty, Read, useAction } from './Common.tsx'

export type Tool = '轨迹' | '浏览器' | '设置'
type TraceData = { run: {adapter: string}, spans: {role: string, status: string, startMs: number, endMs: number}[] }
const roles: Record<string, string> = { user: '接收任务', assistant: '助手处理', tool: '使用工具', peer: '协作核对' }

function Trace({ project, run }: {project: string, run: string}) {
  const data = useData<TraceData>(project && run ? '/traces/' + run + '?projectId=' + project : '')
  if (!run || !project) return <Empty>从看板打开已启动的任务，查看执行轨迹。</Empty>
  return <Read source={data}>{trace => <>
    <h2>执行轨迹</h2>
    {trace.run.adapter === 'scripted' && <p>本次为离线演练。</p>}
    {trace.spans.map((s, i) => <article key={i} className="line">
      <strong>{roles[s.role] ?? '处理任务'}</strong>
      <small>{new Date(s.startMs).toLocaleTimeString('zh-CN')} · {
        s.status === 'done' ? '已完成' : s.status === 'error' ? '未完成' : '处理中'}</small>
    </article>)}
  </>}</Read>
}

function Browser({ project }: {project: string}) {
  const box = useRef<HTMLDivElement>(null)
  const [address, change] = useState('')
  const [problem, show] = useState('')
  useLayoutEffect(() => {
    const bridge = window.daily
    if (!box.current || !bridge) return
    const observer = new ResizeObserver(() => {
      if (box.current) void bridge.browser({ action: 'resize', bounds: box.current.getBoundingClientRect().toJSON() })
        .catch(() => show('网页大小未能调整，请重新打开。'))
    })
    observer.observe(box.current)
    return () => {
      observer.disconnect()
      void bridge.browser({ action: 'close' }).catch(() => console.warn('项目网页未能关闭。'))
    }
  }, [project])
  if (!project) return <Empty>先选择企业项目，网页资料将按项目分开保存。</Empty>
  if (!window.daily) return <Empty>请在桌面应用中打开项目网页，以分开保存不同项目的登录信息。</Empty>
  return <div className="browser"><form className="row" onSubmit={async e => {
    e.preventDefault()
    const ok = await window.daily!.browser({ action: 'open', projectId: project,
      url: address.trim(), bounds: box.current!.getBoundingClientRect().toJSON() }).catch(() => false)
    show(ok ? '' : '页面无法打开，请检查网页地址。')
  }}><input type="url" required placeholder="输入完整网页地址" value={address} onChange={e => change(e.target.value)}/>
    <button>打开</button></form><div className="space" ref={box}>{problem}</div></div>
}

function Settings() {
  const settings = useData<{ budget: number, engine: string }>('/settings')
  const policy = useData<Speech>('/audio/policy')
  const action = useAction()
  return <>
    <h2>工作偏好</h2>
    <Read source={settings}>{s => <>
      <p>默认执行方式 · {engineNames[s.engine]}</p>
      <form key={s.budget} className="row" onSubmit={e => {
        e.preventDefault()
        const budget = Number(new FormData(e.currentTarget).get('budget'))
        void action.run(async () => {
          await api('/settings', 'PATCH', { target: {}, action: 'set', changes: { budget } })
          settings.retry()
        })
      }}>
        <label>全局预算<input required name="budget" type="number" step="0.01" min="0" defaultValue={s.budget}/></label>
        <button className="primary" disabled={action.busy}>保存</button>
      </form>
    </>}</Read>
    <h3>语音设置</h3>
    <Read source={policy}>{p => <>
      {(['captureEnabled','liveAsrEnabled','offlineOnly'] as const).map((key, i) =>
        <label key={key} className="line row between">{['允许录音','实时转写','仅使用本机识别'][i]}
          <input type="checkbox" checked={p[key]} disabled={action.busy} onChange={() => action.run(async () => {
            await api('/audio/policy', 'PUT', { scope: 'global', [key]: !p[key] })
            refreshSpeechPolicy()
          })}/>
        </label>)}
    </>}</Read>
    {action.notice}
  </>
}

export function Dock({ project, run, tool, choose, close }: {
  project: string, run: string, tool: Tool, choose: (t: Tool) => void, close: () => void
}) {
  return <aside className="dock">
    <header className="row">
      {(['轨迹','浏览器','设置'] as const).map((label, i) =>
        <button key={label} aria-pressed={tool === label} onClick={() => choose(label)}>
          {[<Waypoints/>, <Globe/>, <Settings2/>][i]}{label}</button>)}
      <button className="end" aria-label="关闭工作区" onClick={close}><X/></button>
    </header>
    <div className="dockbody">
      {tool === '轨迹' ? <Trace project={project} run={run}/> :
        tool === '浏览器' ? <Browser key={project} project={project}/> : <Settings/>}
    </div>
  </aside>
}
