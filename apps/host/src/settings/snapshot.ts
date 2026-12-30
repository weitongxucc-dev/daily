import { type DB, project } from '../db/index.ts'
import { HostError, check, fields } from '../errors.ts'
import { locate, validate, type Changes, type Target } from './policy.ts'
import { isDeepStrictEqual } from 'node:util'

type Entry = { target: Target, value: Changes }
export type Snapshot = { version: number, projectId: string | null, entries: Entry[] }

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze)
    Object.freeze(value)
  }
  return value
}

// Global and customer snapshots are separate. Neither can replace the other's rows.
export function snapshot(db: DB, projectId?: string): Snapshot {
  if (projectId !== undefined) project(db, projectId)
  const entries = db.prepare(`SELECT botId,itemId,json_remove(value,'$.speech') value FROM settings_overrides
    WHERE projectId IS ? AND json_remove(value,'$.speech') <> '{}' ORDER BY scope,botId,itemId`).all(projectId ?? null).map(row => {
    const target: Target = projectId ? { projectId } : {}
    if (row.botId) target.botId = String(row.botId)
    if (row.itemId) target.itemId = String(row.itemId)
    return { target, value: JSON.parse(String(row.value)) }
  })
  return freeze({ version: 1, projectId: projectId ?? null, entries })
}

function key({ target }: Entry) {
  return JSON.stringify([target.projectId, target.botId, target.itemId])
}

export function compare(db: DB, projectId: string | undefined, candidate: Snapshot) {
  if (candidate?.version !== 1) throw new HostError('SNAPSHOT_VERSION', '暂不支持这个版本的备份，原设置已保留。')
  fields(candidate, ['version', 'projectId', 'entries'])
  check(candidate.projectId === (projectId ?? null) && Array.isArray(candidate.entries))
  const current = snapshot(db, projectId)
  const before = new Map(current.entries.map(e => [key(e), e]))
  const after = new Map<string, Entry>()
  for (const entry of candidate.entries) {
    fields(entry, ['target', 'value'])
    check(entry.target && entry.target.projectId === projectId && !after.has(key(entry)))
    locate(db, entry.target)
    validate(entry.value)
    check(Object.keys(entry.value).length)
    after.set(key(entry), entry)
  }
  return [...new Set([...before.keys(), ...after.keys()])].flatMap(id => {
    const a = before.get(id), b = after.get(id)
    return isDeepStrictEqual(a, b) ? [] : [{ target: (a ?? b)!.target, before: a?.value, after: b?.value }]
  })
}
