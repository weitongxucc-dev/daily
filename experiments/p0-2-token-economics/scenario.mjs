// PRD § BX-0681, seconds relative to 10:00:00.
export const evidence = { ref: 'BX-0681@1', returned: 0, stored: 2, delivered: 480 }

export function calculate(source) {
  return { write: source.stored - source.returned, notify: source.delivered - source.stored,
    ref: source.ref }
}

export function review(draft, reviewer, source) {
  if (reviewer === draft.author) throw Error('self review')
  const checks = ['write', 'notify'].map(item => {
    if (!source || source.ref !== draft.ref) return { item, status: 'insufficient', evidenceRefs: [] }
    const expected = item === 'write' ? source.stored - source.returned : source.delivered - source.stored
    return { item, status: draft[item] === expected ? 'verified' : 'conflict', evidenceRefs: [source.ref] }
  })
  return { reviewer, targetVersion: draft.version, checks }
}

export function approved({ checks }) {
  return checks.length === 2 && ['write', 'notify'].every(item =>
    checks.some(check => check.item === item && check.status === 'verified'
      && check.evidenceRefs.includes(evidence.ref)))
}

// Budget units are independent of the billing bucket. Gate the whole plan before dispatch.
export function start(db, id, budget, plan) {
  if (!Number.isSafeInteger(budget) || budget <= 0) throw Error('invalid budget')
  if (plan.length !== 3 || !plan.every(n => Number.isSafeInteger(n) && n > 0)) throw Error('invalid plan')
  const required = plan.reduce((total, n) => total + n, 0)
  if (required > budget) return { blocked: true, required, budget }
  return db.transaction(() => {
    db.message(id)
    db.write("INSERT INTO tasks(messageId,budget,plan,status) VALUES(?,?,?,'active')",
      id, budget, JSON.stringify(plan))
    return { blocked: false, required, budget }
  })
}

const steps = ['write', 'notify', 'merge']

export function advance(db, id, { fail = false, grant } = {}) {
  return db.transaction(() => {
    const task = db.one('SELECT * FROM tasks WHERE messageId=?', id)
    if (grant) {
      if (task.status !== 'budget_paused') throw Error('task not paused')
      if (!Number.isSafeInteger(grant.budgetDelta) || grant.budgetDelta <= 0
        || !Number.isSafeInteger(task.budget + grant.budgetDelta)
        || typeof grant.actorId !== 'string' || !grant.actorId.trim()) throw Error('invalid grant')
      db.write('INSERT INTO grants VALUES(?,?,?,?)', id, grant.budgetDelta, grant.actorId, new Date().toISOString())
      task.budget += grant.budgetDelta
    } else if (task.status !== 'active') {
      return task.status
    }
    const drafts = db.trace(id).filter(s => s.status === 'done')
    const plan = JSON.parse(task.plan)
    const index = drafts.length
    const title = steps[index]
    if (task.used + plan[index] > task.budget) throw Error('insufficient grant')
    task.used += plan[index]
    const next = fail ? index : index + 1
    const status = next === steps.length ? 'completed'
      : task.used + plan[next] > task.budget ? 'budget_paused' : 'active'
    db.write('UPDATE tasks SET used=?,budget=?,status=? WHERE messageId=?',
      task.used, task.budget, status, id)
    const output = title === 'merge'
      ? Object.assign({}, ...drafts.map(s => s.payload.output))
      : { [title]: calculate(evidence)[title] }
    db.record(id, { bot: title, title, bucket: 'subscription', status: fail ? 'error' : 'done',
      payload: { ref: evidence.ref, inputs: drafts.map(s => s.id), output: fail ? null : output } })
    return status
  })
}

// A persisted, one-shot subscription. Only a decision event may dispatch a diagnosis.
export function event(db, id, kind, at, wake) {
  const triggered = db.transaction(() => {
    const watcher = db.one('SELECT * FROM watchers WHERE messageId=?', id)
    if (watcher.status !== 'watching' || at <= watcher.lastCheckedAt) return false
    const status = kind === 'client_reply' ? 'woken' : kind === 'disconnect' ? 'unknown' : 'watching'
    db.write('UPDATE watchers SET lastCheckedAt=?, status=? WHERE messageId=?', at, status, id)
    db.record(id, { bot: 'watcher', title: kind, lane: 'tool', bucket: 'local',
      startMs: watcher.lastCheckedAt, endMs: at, payload: { status } })
    return status === 'woken'
  })
  if (triggered) wake(at)
}
