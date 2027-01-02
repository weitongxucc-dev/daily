import { randomUUID } from 'node:crypto'
import { type DB, project } from '../db/index.ts'
import { check, denied, HostError, fields, publicText, redact } from '../errors.ts'

type Request = { name: string, provider: string, permission: string, scopes?: string[] }
const readScopes = ['read','calendar:read','document:read','bitable:read']
const writeScopes = ['write','comment','merge','create']

function manifest(row: Record<string,unknown>) {
  return { ...row, scopes: JSON.parse(String(row.scopes)) }
}

export function connectors(db: DB, projectId: string) {
  return db.prepare('SELECT * FROM mcp_connectors WHERE projectId=? ORDER BY rowid')
    .all(project(db, projectId)).map(manifest)
}

// Store a provider and reviewed scopes only. No caller-supplied executable, environment or credentials.
export function proposeConnector(db: DB, projectId: string, input: Request) {
  fields(input, ['name','provider','permission','scopes'])
  const { permission, scopes = [] } = input
  const name = publicText(input.name).trim()
  const provider = publicText(input.provider).normalize('NFKC').trim().toLowerCase()
  for (const value of [name, provider]) {
    check(/^[\p{L}\p{N}_-]{1,64}$/u.test(value) && redact(value) === value)
  }
  check(['read_only','write_approval','full_access'].includes(permission))
  check(Array.isArray(scopes))
  const feishu = [name,provider].some(v => ['feishu','lark','飞书'].some(key =>
    v.normalize('NFKC').toLowerCase().replaceAll(/[_-]/g,'').includes(key)))
  if (feishu && (permission !== 'read_only' || scopes.some(s => !readScopes.includes(s)))) {
    throw new HostError('READ_ONLY', '飞书目前仅支持读取日程、指定文档和多维表。', 403)
  }
  check(scopes.every(s => readScopes.includes(s) || (permission !== 'read_only' && writeScopes.includes(s))))
  const row = db.prepare(`INSERT INTO mcp_connectors(connectorId,projectId,name,provider,permission,scopes)
    VALUES(?,?,?,?,?,?) ON CONFLICT(projectId,name) DO NOTHING RETURNING *`)
    .get(randomUUID(), project(db, projectId), name, provider, permission, JSON.stringify(scopes))
  if (!row) throw new HostError('DUPLICATE_CONNECTOR', '这个项目已有同名连接器。', 409)
  return manifest(row)
}

export function reviewConnector(db: DB, projectId: string, id: string, input: { actor: string, decision: string }) {
  fields(input, ['actor','decision'])
  if (input.actor !== 'human') denied()
  const { decision } = input
  check(['approve','reject','disable','enable'].includes(decision))
  const previous = decision === 'disable' ? 'enabled' : decision === 'enable' ? 'disabled' : 'pending_review'
  const status = decision === 'reject' ? 'rejected' : decision === 'disable' ? 'disabled' : 'enabled'
  return manifest(db.prepare(`UPDATE mcp_connectors SET status=?
    WHERE projectId=? AND connectorId=? AND status=? RETURNING *`).get(status, projectId, id, previous) ?? denied())
}
