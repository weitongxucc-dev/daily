import { randomUUID } from 'node:crypto'
import { type DB, item, project, transaction } from '../db/index.ts'
import { check, denied, fields, required } from '../errors.ts'

type Subscription = { itemId: string, targetType: 'client_reply' | 'pr_ci' | 'post_launch_metric',
  wakePolicy: 'failure' | 'decision' }
type Event = { kind: 'failure' | 'decision' | 'pending' | 'success' | 'disconnect' | 'timeout', at?: number }
const select = `SELECT watcherId,projectId,itemId,target_type targetType,wake_policy wakePolicy,
  last_checked_at lastCheckedAt,status FROM event_watchers WHERE projectId=?`

function watcher(db: DB, projectId: string, id: string) {
  return db.prepare(select + ' AND watcherId=?').get(required(projectId), required(id)) ?? denied()
}

export function watchers(db: DB, projectId: string) {
  return db.prepare(select + ' ORDER BY rowid').all(project(db, projectId))
}

export function createWatcher(db: DB, projectId: string, input: Subscription) {
  fields(input, ['itemId','targetType','wakePolicy'])
  const { itemId, targetType, wakePolicy } = input
  check(['client_reply','pr_ci','post_launch_metric'].includes(targetType))
  check(['failure','decision'].includes(wakePolicy))
  return transaction(db, () => {
    item(db, projectId, itemId)
    const id = randomUUID()
    db.prepare(`INSERT INTO event_watchers(watcherId,projectId,itemId,target_type,wake_policy,status)
      VALUES(?,?,?,?,?,'watching')`).run(id, projectId, itemId, targetType, wakePolicy)
    return watcher(db, projectId, id)
  })
}

export function evaluateWatcher(db: DB, projectId: string, id: string, event: Event, wake?: (itemId: string) => void) {
  fields(event, ['kind','at'])
  const { kind, at } = event
  check(at === undefined || (Number.isSafeInteger(at) && at >= 0))
  check(['failure','decision','pending','success','disconnect','timeout'].includes(kind))
  const result = transaction(db, () => {
    const row = watcher(db, projectId, id)
    if (row.status !== 'watching' || (at !== undefined && row.lastCheckedAt !== null && at <= Number(row.lastCheckedAt))) {
      return { ...row, triggered: false }
    }
    const checkedAt = at ?? Math.max(Date.now(), Number(row.lastCheckedAt))
    const status = kind === 'disconnect' || kind === 'timeout' ? 'unknown'
      : kind === row.wakePolicy ? 'woken' : 'watching'
    const updated = db.prepare(`UPDATE event_watchers SET status=?,last_checked_at=?
      WHERE projectId=? AND watcherId=? AND status='watching'`).run(status, checkedAt, projectId, id)
    check(updated.changes === 1)
    return { ...row, status, lastCheckedAt: checkedAt, triggered: status === 'woken' }
  })
  // Only the winning evaluator can dispatch, and only after COMMIT.
  if (result.triggered) wake?.(String(result.itemId))
  return result
}
