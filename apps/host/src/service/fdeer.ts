import { randomUUID } from 'node:crypto'
import { type DB, project, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, publicText, required } from '../errors.ts'
import { type Model, runStructuredPrompt } from '../harness/llm-caller.ts'
import { evidence } from './context.ts'
import { notify } from './events.ts'

type Decision = { projectId: string, actor: string }
type Task = { key: string, title: string, botId: string | null, dependsOn: string[] }

function roster(db: DB, projectId: string) {
  return db.prepare(`SELECT b.botId,b.name,b.role FROM bots b JOIN project_memberships m USING(botId)
    WHERE m.projectId=? AND b.active=1 AND m.active=1 AND b.botId<>'fdeer' ORDER BY b.botId`)
    .all(project(db, projectId))
}

function parsePlan(value: unknown): Task[] {
  fields(value, ['items'])
  check(Array.isArray(value.items) && value.items.length > 0 && value.items.length <= 50)
  const prior = new Set<string>()
  return value.items.map((row: unknown) => {
    fields(row, ['key','title','botId','dependsOn'])
    const key = publicText(row.key), title = publicText(row.title)
    const botId = row.botId === null ? null : required(row.botId)
    check(key.length <= 80 && title.length <= 500 && !prior.has(key))
    const links = row.dependsOn
    check(Array.isArray(links) && links.every(id => prior.has(required(id))) && new Set(links).size === links.length)
    prior.add(key)
    return { key, title, botId, dependsOn: links }
  })
}

function assign(tasks: Task[], available: ReturnType<typeof roster>) {
  return tasks.map(task => {
    const botId = available.some(b => b.botId === task.botId) ? task.botId : null
    return { ...task, botId, executorMode: botId ? 'single_bot' : 'self' }
  })
}

function read(db: DB, projectId: string, id: string) {
  const row = db.prepare('SELECT * FROM work_item_plans WHERE projectId=? AND planId=?')
    .get(required(projectId), required(id)) ?? denied()
  return { ...row, planId: id, status: String(row.status), items: JSON.parse(String(row.items)) }
}

export function plans(db: DB, projectId: string) {
  return db.prepare('SELECT * FROM work_item_plans WHERE projectId=? ORDER BY rowid DESC')
    .all(project(db, projectId)).map(row => ({ ...row, items: JSON.parse(String(row.items)) }))
}

export async function draftPlan(db: DB, projectId: string, input: { goal: string }, model?: Model) {
  fields(input, ['goal'])
  const goal = publicText(input.goal)
  const bots = roster(db, projectId)
  if (!model) throw new HostError('MODEL_UNAVAILABLE', '请先设置可用的助手。', 409)
  const prompt = '把目标拆成一至五十项可验收工作，按依赖顺序排列。只从名单选适合的助手，无人适合则 botId 为 null。' +
    '格式 {"items":[{"key":"a","title":"具体任务","botId":null,"dependsOn":[]}]}。' +
    '每项四个字段必填，key 为唯一字符串，dependsOn 仅引用前面任务的 key。' + evidence({ goal, bots })
  const proposed = assign(await runStructuredPrompt(model, prompt, parsePlan), bots)
  return transaction(db, () => {
    const items = assign(proposed, roster(db, projectId))
    const planId = randomUUID()
    check(db.prepare(`INSERT INTO work_item_plans(planId,projectId,goal,items,createdAt) VALUES(?,?,?,?,?)`)
      .run(planId, projectId, goal, JSON.stringify(items), Date.now()).changes === 1)
    return read(db, projectId, planId)
  })
}

function decide(db: DB, id: string, input: Decision, status: 'confirmed' | 'rejected') {
  fields(input, ['projectId','actor'])
  const { projectId, actor } = input
  if (actor !== 'human') denied()
  return transaction(db, () => {
    const plan = read(db, projectId, id)
    if (plan.status !== 'draft') throw new HostError('REVIEWED', '这份计划已处理。', 409)
    let items = plan.items
    if (status === 'confirmed') {
      const ids = new Map<string,string>()
      const insert = db.prepare(`INSERT INTO work_items(itemId,projectId,title,executorMode,botId,status)
        VALUES(?,?,?,?,?,'todo')`)
      const link = db.prepare(`INSERT INTO work_item_dependencies(projectId,itemId,dependsOnItemId) VALUES(?,?,?)`)
      items = assign(items, roster(db, projectId)).map(task => {
        const itemId = randomUUID()
        check(insert.run(itemId, projectId, task.title, task.executorMode, task.botId).changes === 1)
        for (const key of task.dependsOn) check(link.run(projectId, itemId, required(ids.get(key))).changes === 1)
        ids.set(task.key, itemId)
        return { ...task, itemId }
      })
    }
    check(db.prepare(`UPDATE work_item_plans SET status=?,items=?,decidedAt=? WHERE planId=? AND status='draft'`)
      .run(status, JSON.stringify(items), Date.now(), id).changes === 1)
    notify(db, { type: 'home.updated', projectId })
    return read(db, projectId, id)
  })
}

export function confirmPlan(db: DB, id: string, input: Decision) {
  return decide(db, id, input, 'confirmed')
}

export function rejectPlan(db: DB, id: string, input: Decision) {
  return decide(db, id, input, 'rejected')
}
