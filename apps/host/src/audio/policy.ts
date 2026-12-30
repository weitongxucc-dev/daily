import { type DB, project, transaction } from '../db/index.ts'
import { check, fields, HostError, required } from '../errors.ts'

export const engines = ['whisper', 'qwen3_asr', 'sensevoice'] as const
export type Engine = typeof engines[number]
type Policy = { captureEnabled: boolean, liveAsrEnabled: boolean, offlineOnly: boolean, asrEngine: Engine }
const defaults: Policy = { captureEnabled: true, liveAsrEnabled: true, offlineOnly: true, asrEngine: 'whisper' }

function validate(value: Partial<Policy>) {
  fields(value, Object.keys(defaults))
  for (const [key, setting] of Object.entries(value)) {
    if (key === 'asrEngine') check(engines.includes(setting as Engine), '请选择本机已有的语音识别方式。')
    else check(typeof setting === 'boolean')
  }
  return value
}

function layer(db: DB, projectId: string | null): Partial<Policy> {
  const row = db.prepare(`SELECT json_extract(value,'$.speech') speech FROM settings_overrides
    WHERE scope=? AND projectId IS ?`).get(projectId === null ? 'global' : 'project', projectId)
  return row?.speech == null ? {} : validate(JSON.parse(String(row.speech)))
}

export function speechPolicy(db: DB, projectId: string | null = null): Policy {
  const global = { ...defaults, ...layer(db, null) }
  if (projectId === null) return global
  const local = layer(db, project(db, projectId))
  return {
    captureEnabled: global.captureEnabled && local.captureEnabled !== false,
    liveAsrEnabled: global.liveAsrEnabled && local.liveAsrEnabled !== false,
    offlineOnly: global.offlineOnly || local.offlineOnly === true,
    asrEngine: local.asrEngine ?? global.asrEngine
  }
}

export function putPolicy(db: DB, input: Partial<Policy> & { scope: 'global' | 'project', projectId?: string }) {
  const { scope, projectId, ...changes } = input
  check(scope === 'global' ? projectId === undefined : scope === 'project' && required(projectId))
  check(Object.keys(validate(changes)).length)
  return transaction(db, () => {
    const id = projectId === undefined ? null : project(db, projectId)
    const value = JSON.stringify({ speech: { ...layer(db, id), ...changes } })
    db.prepare(`INSERT INTO settings_overrides VALUES(?,?,NULL,NULL,?)
      ON CONFLICT DO UPDATE SET value=json_patch(value,excluded.value)`).run(scope, id, value)
    return speechPolicy(db, id)
  })
}

export function requireCapture(db: DB, projectId: string | null) {
  if (!speechPolicy(db, projectId).captureEnabled) {
    throw new HostError('CAPTURE_DISABLED', '录音已关闭，仍可使用手记。', 403)
  }
}
