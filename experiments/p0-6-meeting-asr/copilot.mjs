import { DatabaseSync } from 'node:sqlite'

// Host binds the authorized scope at mount time. The caller gets no database or SQL handle.
export function mountCopilot(path, projectId) {
  if (typeof projectId !== 'string' || !projectId.trim()) throw new Error('请先选择项目')
  const db = new DatabaseSync(path, { readOnly: true })
  const shown = new Set()

  function read(scope, status, topic) {
    if (scope !== projectId || status !== 'confirmed') throw new Error('没有权限查看这项资料')
    return db.prepare(`SELECT factId,intervalMinutes,anchorMinute,evidenceRef FROM Fact
      WHERE projectId=? AND status='confirmed' AND topic=? ORDER BY factId`).all(projectId, topic)
  }

  // The semantic layer supplies the time and topic. A mismatch warrants a question, not a verdict.
  function suggest(utterance, { topic, hour, minute }) {
    const start = performance.now()
    if (utterance.projectId !== projectId) throw new Error('没有权限查看这项资料')
    if (utterance.status !== 'final' || !utterance.utteranceId || !utterance.meetingId ||
        !Number.isInteger(hour) || hour < 0 || hour > 23 ||
        !Number.isInteger(minute) || minute < 0 || minute > 59) return null
    const key = JSON.stringify([utterance.meetingId, utterance.utteranceId])
    if (shown.has(key)) return null
    const fact = read(projectId, 'confirmed', topic).find(f =>
      f.evidenceRef && Number.isInteger(f.anchorMinute) && Number.isInteger(f.intervalMinutes) &&
      f.intervalMinutes > 0 && (hour * 60 + minute - f.anchorMinute) % f.intervalMinutes !== 0)
    if (!fact) return null
    shown.add(key)
    const time = [hour, minute].map(n => String(n).padStart(2, '0')).join(':')
    return {
      question: `记录显示每 ${fact.intervalMinutes} 分钟批同步，请确认 ${time} 是送达时间还是打开时间？`,
      evidenceRef: fact.evidenceRef, utteranceId: utterance.utteranceId, startMs: utterance.startMs,
      latencyMs: performance.now() - start
    }
  }
  return Object.freeze({ read, suggest, close: () => db.close() })
}
