import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { type DB, project } from '../db/index.ts'
import { check, fields, HostError, required } from '../errors.ts'

export function git(cwd: string, ...args: string[]) {
  try {
    return execFileSync('git', ['-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false', ...args],
      { shell: false, cwd, encoding: 'utf8', timeout: 15_000, stdio: 'pipe', input: '',
        env: { PATH: process.env.PATH, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_ALLOW_PROTOCOL: 'file', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' } }).trim()
  } catch {
    throw new HostError('REPO_INVALID', '无法使用所选项目目录，请检查后再试。')
  }
}

function validate(path: string) {
  check(isAbsolute(required(path)))
  try {
    const root = realpathSync(path)
    check(realpathSync(git(root, 'rev-parse','--show-toplevel')) === root)
    return { root, revision: git(root, 'rev-parse','--verify','HEAD^{commit}') }
  } catch {
    throw new HostError('REPO_INVALID', '请选择已有版本记录的本机项目目录。')
  }
}

export function bindRepo(db: DB, projectId: string, input: { path: string }) {
  fields(input, ['path'])
  project(db, projectId)
  const { root } = validate(input.path)
  check(db.prepare(`INSERT INTO project_repos VALUES(?,?,?) ON CONFLICT(projectId)
    DO UPDATE SET path=excluded.path,bindingId=excluded.bindingId`).run(projectId, root, randomUUID()).changes === 1)
  return { bound: true }
}

export function repoStatus(db: DB, projectId: string) {
  const row = db.prepare('SELECT path FROM project_repos WHERE projectId=?').get(project(db, projectId))
  if (row) validate(String(row.path))
  return { bound: !!row }
}

export function writeDenied(): never {
  throw new HostError('PERMISSION_DENIED', '请检查项目目录、写入权限和本次人工批准。', 403)
}

export function boundRepo(db: DB, projectId: string) {
  const row = db.prepare('SELECT * FROM project_repos WHERE projectId=?').get(projectId)
  if (!row) writeDenied()
  try {
    const repo = validate(String(row.path))
    if (repo.root === row.path) return { ...repo, bindingId: row.bindingId }
  } catch (error) {
    if (!(error instanceof HostError)) throw error
  }
  return writeDenied()
}

// A private, shallow object store keeps even the index, refs, hooks and remotes off the bound repo.
export async function withWorktree(repo: ReturnType<typeof boundRepo>, execute: (dir: string) => Promise<string>) {
  const temp = mkdtempSync(join(tmpdir(), 'daily-work-'))
  const dir = join(temp, 'workspace')
  try {
    const store = join(temp, 'base.git')
    git(temp, 'init','--bare','--template=',store)
    git(store, 'fetch','--no-tags','--depth=1','--no-recurse-submodules',repo.root,repo.revision)
    git(store, 'worktree','add','--detach',dir,repo.revision)
    try {
      const output = await execute(dir)
      // Include newly created files as well as staged edits. Never store patch bodies or local paths.
      git(dir, 'add','--intent-to-add','--all','--','.')
      const summary = git(dir, 'diff','--no-ext-diff','--no-textconv','--shortstat',repo.revision,'--')
      return { output, summary: summary || '本次没有文件改动。' }
    } finally {
      git(store, 'worktree','remove','--force',dir)
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
