import { type DB, item, project } from '../db/index.ts'
import { check, denied, fields, HostError, required } from '../errors.ts'

export type Target = { projectId?: string, botId?: string, itemId?: string }
export type Preferences = { engine: string, permissions: string[], budget: number }
export type Changes = Partial<Preferences>
export type Scope = 'global' | 'project' | 'bot' | 'task'
const factory: Preferences = { engine: 'scripted', permissions: ['execute', 'tool'], budget: 60 }
const engines = ['scripted', 'claude', 'codex', 'pi', 'opencode']
const keys = Object.keys(factory) as (keyof Preferences)[]

export function cents(amount: number) {
  check(typeof amount === 'number' && amount >= 0 && Number.isSafeInteger(Math.round(amount * 100))
    && Math.round(amount * 100) / 100 === amount, '请输入非负金额，最多保留两位小数。')
  return Math.round(amount * 100)
}

export function validate(value: unknown): asserts value is Changes {
  fields(value, keys)
  if ('engine' in value) check(typeof value.engine === 'string' && engines.includes(value.engine))
  if ('permissions' in value) {
    check(Array.isArray(value.permissions) && value.permissions.every(p => typeof p === 'string' && p.trim()))
  }
  if ('budget' in value) cents(value.budget as number)
}

// The target identifies one layer. A task's executor comes from the item, never the caller.
export function locate(db: DB, target: Target) {
  fields(target, ['projectId', 'botId', 'itemId'])
  const { projectId, botId, itemId } = target
  if (projectId === undefined) {
    check(botId === undefined && itemId === undefined)
    return { scope: 'global' as const }
  }
  project(db, projectId)
  if (itemId !== undefined) {
    check(botId === undefined)
    const row = item(db, projectId, itemId)
    return { scope: 'task' as const, executor: row.botId as string | null }
  }
  if (botId !== undefined) {
    // Revocation stops execution, but does not invalidate a settings backup.
    if (!db.prepare('SELECT 1 FROM project_memberships WHERE projectId=? AND botId=?')
      .get(projectId, required(botId))) denied()
    return { scope: 'bot' as const, executor: botId }
  }
  return { scope: 'project' as const }
}

function readLayer(db: DB, scope: Scope, target: Target): Changes {
  const row = db.prepare(`SELECT json_remove(value,'$.speech') value FROM settings_overrides
    WHERE scope=? AND projectId IS ? AND botId IS ? AND itemId IS ?`)
    .get(scope, target.projectId ?? null, target.botId ?? null, target.itemId ?? null)
  return row ? JSON.parse(String(row.value)) : {}
}

export function resolve(db: DB, target: Target, capabilities: readonly string[]) {
  const { scope, executor } = locate(db, target)
  const { projectId } = target
  const layers: [Scope, Changes][] = [['global', readLayer(db, 'global', {})]]
  if (projectId) layers.push(['project', readLayer(db, 'project', { projectId })])
  if (executor) layers.push(['bot', readLayer(db, 'bot', { projectId, botId: executor })])
  if (scope === 'task') layers.push(['task', readLayer(db, 'task', target)])

  let engine = factory.engine
  let permissions = [...new Set(capabilities)]
  const limits: Partial<Record<Scope, number>> = {}
  const origins: Record<keyof Preferences, Scope> = { engine: 'global', permissions: 'global', budget: 'global' }
  for (const [level, values] of layers) {
    const layer = level === 'global' ? { ...factory, ...values } : values
    if (layer.engine) {
      engine = layer.engine
      origins.engine = level
    }
    if (layer.permissions) {
      const allowed = permissions.filter(p => layer.permissions!.includes(p))
      if (allowed.length < permissions.length) origins.permissions = level
      permissions = allowed
    }
    if (layer.budget !== undefined) {
      if (layer.budget < Math.min(...Object.values(limits))) origins.budget = level
      limits[level] = layer.budget
    }
  }
  const sources = Object.fromEntries(keys.map(key => [key, origins[key] === 'global' ? '全局默认'
    : origins[key] === 'project' && scope !== 'project' ? '跟随项目' : '单独指定']))
  return { scope, engine, pinned: layers.some(([s, v]) => s === 'bot' && !!v.engine),
    permissions, budget: Math.min(...Object.values(limits)), limits, origins, sources,
    isExplicitOverride: Object.fromEntries(keys.map(key => [key, Object.hasOwn(layers.at(-1)![1], key)])),
    override: layers.at(-1)![1] }
}

export type Policy = ReturnType<typeof resolve>

export function edit(db: DB, target: Target, action: 'set' | 'follow' | 'default', changes?: Changes) {
  const { scope } = locate(db, target)
  check(['set', 'follow', 'default'].includes(action))
  if (action === 'set') {
    validate(changes)
    check(Object.keys(changes).length)
  } else check(changes === undefined)
  const value = action === 'set' ? { ...readLayer(db, scope, target), ...changes } : factory
  const args = [scope, target.projectId ?? null, target.botId ?? null, target.itemId ?? null]
  // General preferences and speech policy share a scope but reset independently.
  const where = 'scope=? AND projectId IS ? AND botId IS ? AND itemId IS ?'
  const row = db.prepare("SELECT json_extract(value,'$.speech') speech FROM settings_overrides WHERE " + where)
    .get(...args)
  const next = action === 'follow' ? {} : { ...value }
  if (row?.speech) Object.assign(next, { speech: JSON.parse(String(row.speech)) })
  if (!Object.keys(next).length) db.prepare('DELETE FROM settings_overrides WHERE ' + where).run(...args)
  else db.prepare('INSERT INTO settings_overrides VALUES(?,?,?,?,?) ON CONFLICT DO UPDATE SET value=excluded.value')
    .run(...args, JSON.stringify(next))
}

export function requireWrite(policy: Policy) {
  if (!policy.permissions.includes('write')) {
    throw new HostError('PERMISSION_DENIED', '这项工作尚未获得写入权限。', 403)
  }
}

export function preflight(db: DB, target: Required<Target>, policy: Policy, estimates: number[], tools: string[],
  excludeRun?: string, minimumCents = 0) {
  check(Array.isArray(tools) && tools.every(t => required(t)))
  const denied = ['execute', ...tools].filter(p => !policy.permissions.includes(p))
  if (denied.length) throw new HostError('PERMISSION_DENIED', '这项工作需要更多授权，请先确认权限。', 403)
  check(Array.isArray(estimates) && estimates.length)
  const total = Math.max(minimumCents, estimates.reduce((sum, n) => sum + cents(n), 0))
  check(Number.isSafeInteger(total))
  // Device-wide accounting returns a scalar only. All other totals are scoped to this project.
  const used = db.prepare(`SELECT coalesce(sum(reservedCents),0) AS global,
    coalesce(sum(reservedCents) FILTER(WHERE projectId=?),0) AS project,
    coalesce(sum(reservedCents) FILTER(WHERE projectId=? AND botId=?),0) AS bot,
    coalesce(sum(reservedCents) FILTER(WHERE projectId=? AND itemId=?),0) AS task
    FROM runs WHERE status='running' AND runId IS NOT ?`).get(target.projectId, target.projectId, target.botId,
      target.projectId, target.itemId, excludeRun ?? null)!
  const violations = Object.entries(policy.limits).flatMap(([scope, limit]) => {
    const reserved = Number(used[scope])
    if (total + reserved <= cents(limit)) return []
    return [{ scope, limit, total: total / 100, ...(scope === 'global' ? {} : { reserved: reserved / 100 }) }]
  })
  if (violations.length) throw new HostError('BUDGET_EXCEEDED',
    '预计费用超出可用预算，请减少工作量或调整预算。', 409, { violations })
  return total
}
