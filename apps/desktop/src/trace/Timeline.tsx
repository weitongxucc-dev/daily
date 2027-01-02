import { Fragment } from 'react'
import type { TraceData } from '../../electron/transport.ts'

export type Span = TraceData['spans'][number]
export function groupSteps<K>(spans: Span[], key: (s: Span) => K) {
  const groups = new Map<K, Span[]>()
  for (const s of spans) {
    const id = key(s)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(s)
  }
  return groups
}
export const roles = new Map([['user','用户'], ['assistant','助手'], ['tool','工具'], ['peer','协作']])
const lanes = new Map([['input','输入'], ['model','助手'], ['tool','工具'], ['peer','协作']])
export const seconds = (ms: number) => ms / 1000 + ' 秒'
export function duration(s: Span) {
  const ms = s.endMs - s.startMs
  return ms < 1000 ? ms + ' 毫秒' : seconds(ms)
}

export function Badge({span}: {span: Span}) {
  return <span className="trace-role" data-role={span.role}>{roles.get(span.role) ?? '其他'}</span>
}

export function Timeline({data, total, active, visible, select, width}: {
  data: TraceData, total: number, active?: Span, visible: Set<string>, select: (s: Span) => void, width: number
}) {
  const groups = groupSteps(data.spans, s => s.lane)
  const intervals = Math.min(width < 520 ? 2 : 4, total)
  const ticks = Array.from({length: intervals + 1}, (_, i) => Math.round(total * i / (intervals || 1)))
  const percent = (n: number) => total ? 100 * n / total : 0
  return <div className="trace-timeline" aria-label="执行时间轴">
    <span/>
    <div className="trace-scale">{ticks.map(t =>
      <span key={t} style={{left: percent(t) + '%'}}>{seconds(t)}</span>)}</div>
    {Array.from(groups, ([lane, spans]) => {
      // Keep simultaneous steps individually reachable, including all-zero runs.
      const ends: number[] = []
      const track = Math.max(1, width - 72)
      const marks = spans.map(s => {
        const left = percent(s.startMs - data.run.startMs)
        const size = percent(s.endMs - s.startMs)
        const x = Math.min(left * track / 100, track - 6)
        let row = ends.findIndex(end => end <= x)
        if (row === -1) row = ends.length
        ends[row] = x + Math.max(6, size * track / 100)
        return <button key={s.id} aria-label={'定位' + s.title} title={s.title + ' · ' + duration(s)}
          disabled={!visible.has(s.id)} aria-pressed={active === s} data-role={s.role}
          onClick={() => select(s)} style={{top: row * 16, left: 'min(' + left + '%, 100% - 6px)', width: size + '%'}}/>
      })
      return <Fragment key={lane}>
        <small>{lanes.get(lane) ?? '其他'}</small>
        <div className="trace-track" style={{height: ends.length * 16}}>
          {ticks.map(t => <i key={t} style={{left: percent(t) + '%'}}/>)}
          {marks}
        </div>
      </Fragment>
    })}
  </div>
}
