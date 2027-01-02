import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { type DB, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, publicText, redact, required } from '../errors.ts'
import { boundRepo, git } from '../harness/worktree.ts'
import type { Host } from './host.ts'

export type GhRunner = (args: string[], cwd: string, signal?: AbortSignal) => Promise<string>
export const ghCli: GhRunner = async (args, cwd, signal) => {
  try {
    const { stdout } = await promisify(execFile)('gh', args, {
      cwd, signal, shell: false, timeout: 30_000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, GH_PROMPT_DISABLED: '1',
        GH_NO_UPDATE_NOTIFIER: '1', GH_HOST: 'github.com', LC_ALL: 'C' }
    })
    return stdout
  } catch {
    throw new HostError('REMOTE_UNAVAILABLE', '暂时无法确认远端结果，请检查连接和授权。', 502)
  }
}

export function inspectDiff(db: DB, projectId: string) {
  const { root, revision } = boundRepo(db, projectId)
  const branch = git(root, 'rev-parse','--abbrev-ref','HEAD')
  const summary = git(root, 'diff','--no-ext-diff','--no-textconv','--shortstat',revision,'--')
  const entries = git(root, '--no-optional-locks','status','--porcelain=v2','--no-renames','-z')
    .split('\0').filter(Boolean)
  const count = (kind: string) => entries.filter(e => e.startsWith(kind)).length
  check(git(root, 'rev-parse','HEAD') === revision, '项目版本已变化，请重新查看。')
  return { branch: redact(branch), headSha: revision, summary: redact(summary), status: {
    clean: !entries.length, changed: count('1 '), untracked: count('? '), conflicts: count('u ')
  } }
}

// Pin the remote to the bound repository, never a caller-provided URL or an ambient CLI override.
function target(db: DB, projectId: string) {
  const { root, bindingId } = boundRepo(db, projectId)
  const origin = git(root, 'config','--get','remote.origin.url')
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(origin)
  check(match && !match[1].startsWith('-') && !match[1].includes('..') && redact(match[1]) === match[1], '请核对项目的远端仓库。')
  return { root, bindingId, repository: match[1] }
}

type Kind = 'issues' | 'prs'
const tables = { issues: 'repo_issues', prs: 'repo_pull_requests' }

export function records(db: DB, projectId: string, kind: Kind) {
  const { bindingId, repository } = target(db, projectId)
  const columns = kind === 'prs' ? 'number,title,state,headSha,ciStatus' : 'number,title,state'
  return db.prepare(`SELECT ${columns} FROM ${tables[kind]} WHERE projectId=? AND bindingId=? AND repository=?
    ORDER BY number DESC`).all(projectId, bindingId, repository)
}

function checks(rollup: unknown) {
  if (!Array.isArray(rollup) || !rollup.length) return 'pending'
  const states = rollup.map(c => c?.state ?? (c?.status === 'COMPLETED' ? c.conclusion : null))
  if (states.some(state => ['FAILURE','ERROR','TIMED_OUT','CANCELLED','ACTION_REQUIRED'].includes(state))) return 'failed'
  return states.every(state => state === 'SUCCESS') ? 'passed' : 'pending'
}

function positive(n: unknown): asserts n is number {
  check(Number.isSafeInteger(n) && Number(n) > 0)
}

const syncing = new WeakMap<DB, Set<string>>()
export async function sync(host: Host, projectId: string, kind: Kind) {
  const { db } = host
  const { root, bindingId, repository } = target(db, projectId)
  const pr = kind === 'prs'
  const lock = projectId + ':' + kind
  const active = syncing.get(db) ?? new Set<string>()
  if (active.has(lock)) throw new HostError('SYNC_BUSY', '项目正在同步，请稍后查看。', 409)
  syncing.set(db, active)
  active.add(lock)
  try {
    const columns = 'number,title,state' + (pr ? ',headRefOid,statusCheckRollup' : '')
    const raw = await host.gh([pr ? 'pr' : 'issue','list','--repo',repository,'--state','all',
      '--limit','100','--json',columns], root)
    const rows = JSON.parse(raw)
    check(Array.isArray(rows))
    return transaction(db, () => {
      const current = target(db, projectId)
      check(current.bindingId === bindingId && current.repository === repository)
      const sql = pr ? `INSERT INTO repo_pull_requests VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT DO UPDATE SET title=excluded.title,state=excluded.state,
          headSha=excluded.headSha,ciStatus=excluded.ciStatus`
        : `INSERT INTO repo_issues VALUES(?,?,?,?,?,?)
          ON CONFLICT DO UPDATE SET title=excluded.title,state=excluded.state`
      const save = db.prepare(sql)
      const seen = new Set<number>()
      for (const row of rows) {
        positive(row.number)
        check(!seen.has(row.number) && ['OPEN','CLOSED',...(pr ? ['MERGED'] : [])].includes(row.state))
        seen.add(row.number)
        const values = [projectId, bindingId, repository, row.number, redact(required(row.title)), row.state]
        if (pr) {
          const sha = required(row.headRefOid)
          check(/^[0-9a-f]{40}$/i.test(sha))
          values.push(sha, checks(row.statusCheckRollup))
        }
        save.run(...values)
      }
      return records(db, projectId, kind)
    })
  } catch {
    throw new HostError('SYNC_FAILED', '未能同步项目记录，请核对连接和授权。', 502)
  } finally {
    active.delete(lock)
  }
}

type Action = {
  actor: string, action: string, runId: string, fencingToken: number, idempotencyKey: string,
  number?: number, head?: string, headSha?: string, title?: string, body?: string, timeoutMs?: number
}

function text(value: unknown) {
  const message = publicText(value)
  check(message === redact(message))
  return message
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export function prAction(host: Host, projectId: string, input: Action) {
  const { action, actor, runId, fencingToken, idempotencyKey, timeoutMs } = input
  if (actor !== 'human') denied()
  check(['create','comment','merge'].includes(action))
  const specific = action === 'create' ? ['head','title','body'] : ['number', action === 'merge' ? 'headSha' : 'body']
  fields(input, ['actor','action','runId','fencingToken','idempotencyKey','timeoutMs', ...specific])
  const { repository, root } = target(host.db, projectId)
  const args = ['pr', action, '--repo', repository]
  if (action === 'create') {
    const head = text(input.head)
    check(/^[\w][\w./-]*$/.test(head) && !head.includes('..'))
    args.push('--head', head, '--title=' + text(input.title), '--body=' + text(input.body))
  } else {
    positive(input.number)
    args.push(String(input.number))
    if (action === 'comment') args.push('--body=' + text(input.body))
    else {
      const pr = records(host.db, projectId, 'prs').find(row => row.number === input.number)
      check(pr && pr.state === 'OPEN' && pr.ciStatus === 'passed' && pr.headSha === input.headSha,
        '请先核对最新版本的检查结果。')
      args.push('--merge','--match-head-commit', required(input.headSha))
    }
  }
  positive(fencingToken)
  return host.executeExternalAction({ projectId, runId: required(runId), fencingToken, timeoutMs,
    actionKind: 'pr.' + action, targetSystem: 'github', idempotencyKey: text(idempotencyKey),
    payloadDigest: digest(JSON.stringify(args)), costBucket: 'local', costCents: 0 }, async (key, signal) => {
    const receipt = await host.gh(args, root, signal)
    if (typeof receipt !== 'string' || (!receipt.trim() && action !== 'merge')) return null
    return digest(key + '\n' + receipt)
  })
}
