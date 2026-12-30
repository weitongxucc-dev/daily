import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type DB, transaction } from '../db/index.ts'
import { check, denied, HostError, required } from '../errors.ts'
import { available, event, gate, independent, record } from './delivery-record.ts'

export function ghProbe(path = process.env.PATH) {
  const root = mkdtempSync(join(tmpdir(), 'daily-gh-'))
  try {
    const result = spawnSync('gh', ['--version'], {
      cwd: root, encoding: 'utf8', timeout: 3000, env: { PATH: path, HOME: root, GH_CONFIG_DIR: root,
        GH_NO_UPDATE_NOTIFIER: '1', GH_PROMPT_DISABLED: '1', LC_ALL: 'C' }
    })
    return { engine: 'gh', available: result.status === 0 && result.stdout.startsWith('gh version ') }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

export function reconcileGit(db: DB, projectId: string, attemptId: string, actor: string, receipt: string, applied: boolean) {
  return transaction(db, () => {
    const a = db.prepare('SELECT * FROM delivery_git_attempts WHERE projectId=? AND attemptId=?')
      .get(required(projectId), required(attemptId)) ?? denied()
    gate(a.status === 'unknown', '这项操作已经核对。')
    check(typeof applied === 'boolean')
    const status = applied ? 'succeeded' : 'failed'
    check(db.prepare('UPDATE delivery_git_attempts SET status=?,receipt=? WHERE attemptId=?')
      .run(status, required(receipt), attemptId).changes === 1)
    event(db, String(a.deliveryId), 'reconcile', { attemptId, actor: required(actor), receipt, status })
    return status
  })
}

const hash = (data: string) => createHash('sha256').update(data).digest('hex')
type Verify = (source: string) => { passed: number, total: number }
type Workspace = {
  submit: (deliveryId: string, authorId: string, source: string) => string
  integrate: (deliveryId: string, reviewerId: string, verify: Verify) => string
  inspect: (deliveryId: string, reviewerId: string, verify: Verify) => ReturnType<Verify>
}

// The only transfer target is a private local bare repository. No caller-supplied
// command, path, branch or executable. The verifier receives bytes, never a writer.
export async function withGitDelivery<T>(db: DB, projectId: string, upstreamId: string, itemId: string,
  use: (workspace: Workspace) => T | Promise<T>): Promise<T> {
  const root = mkdtempSync(join(tmpdir(), 'daily-git-'))
  try {
    const origin = join(root, 'origin.git'), repo = join(root, 'work.git')
    const dev = join(root, 'dev-42'), review = join(root, 'review-44')
    const env = { PATH: process.env.PATH, HOME: root, TMPDIR: root, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file', GIT_CEILING_DIRECTORIES: root,
      GIT_AUTHOR_NAME: 'Developer', GIT_AUTHOR_EMAIL: 'dev@example.invalid',
      GIT_COMMITTER_NAME: 'Delivery', GIT_COMMITTER_EMAIL: 'delivery@example.invalid' }
    const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c','core.hooksPath=/dev/null', ...args],
      { cwd, env, input: '', stdio: 'pipe', timeout: 10000, encoding: 'utf8' }).trim()
    for (const path of [repo, origin]) git(root, 'init','--bare','--template=','--initial-branch=main',path)
    const base = git(repo, 'commit-tree', git(repo, 'mktree'), '-m','Baseline')
    git(repo, 'update-ref','refs/heads/main',base)
    git(repo, 'worktree','add','-b','dev-42',dev,base)
    git(repo, 'worktree','add','-b','review-44',review,base)
    const head = (cwd: string, ref = 'HEAD') => git(cwd, 'rev-parse','--verify',ref)
    const load = (id: string) => {
      const d = record(db, projectId, id)
      const entry = d.items.find(i => i.itemId === itemId && i.kind === 'online_software')
      if (d.upstreamId !== upstreamId || !entry) denied()
      return { d, entry }
    }
    function transfer(id: string, action: 'submit' | 'integrate', sha: string, parent: string, verify?: Verify) {
      const attemptId = randomUUID()
      transaction(db, () => {
        const { d, entry } = load(id)
        available(db, d)
        gate(d.stage === 'produced' && !entry.proof && !d.attempts.some(a => a.itemId === itemId && a.action === action),
          '该版本已处理，请勿重复提交。')
        check(db.prepare(`INSERT INTO delivery_git_attempts VALUES(?,?,?,?,?,?,?,'unknown',NULL,?)`)
          .run(attemptId, projectId, id, itemId, action, sha, parent, Date.now()).changes === 1)
      })
      const ref = action === 'submit' ? 'refs/heads/dev-42' : 'refs/heads/main'
      try {
        // Fast-forward only. Both the local integration and transport follow the durable intent.
        if (action === 'integrate') git(repo, 'update-ref',ref,sha,parent)
        check(head(repo, ref) === sha)
        git(repo, 'send-pack',origin,ref + ':' + ref)
        check(head(origin, ref) === sha)
      } catch {
        throw new HostError('GIT_UNKNOWN', '无法确认交付结果，请人工核对后再继续。', 409)
      }
      if (verify) {
        const report = inspect(id, load(id).d.reviewerId, verify)
        if (report.passed !== report.total) throw new HostError('GIT_UNKNOWN', '合并后检查未通过，请人工核对。', 409)
      }
      transaction(db, () => {
        check(db.prepare(`UPDATE delivery_git_attempts SET status='succeeded',receipt=?
          WHERE attemptId=? AND status='unknown'`).run(sha, attemptId).changes === 1)
        event(db, id, action, { itemId, sha, parent })
      })
      return sha
    }
    function inspect(id: string, reviewerId: string, verify: Verify) {
      const { d, entry } = load(id)
      gate(d.reviewerId === reviewerId, '请由指定复验人核对。')
      independent(db, projectId, reviewerId, d.authorId)
      const submitted = d.attempts.find(a => a.itemId === itemId && a.action === 'submit')
      gate(submitted && submitted.status === 'succeeded' && head(origin,'refs/heads/dev-42') === submitted.head,
        '请先确认原任务已提交当前版本。')
      gate(!d.frozenAt && (!d.stale || d.clauses.some(c => c.status === 'return' && !c.redRef)),
        '当前版本已封存。')
      const target = { reviewerId, itemId, sha: submitted.head, reproduction: Boolean(d.stale) }
      // Revoke the previous pass before entering the verifier. A crash cannot preserve an old green result.
      transaction(db, () => {
        const current = load(id)
        gate(!current.d.frozenAt && current.d.stale === d.stale, '该版本已发生变化。')
        if (!d.stale && current.entry.proof) {
          db.prepare("UPDATE delivery_packages SET stage='produced',manifestDigest=NULL WHERE deliveryId=?").run(id)
          db.prepare('UPDATE delivery_items SET proof=NULL WHERE deliveryId=? AND itemId=?').run(id, itemId)
          db.prepare("UPDATE delivery_clauses SET status='needs_review',greenRef=NULL WHERE deliveryId=?").run(id)
          db.prepare("UPDATE work_items SET status='todo',delivery_review='needs_review' WHERE itemId=?").run(d.reviewItemId)
        }
        event(db, id, 'testing', target)
      })
      git(review,'merge','--ff-only',String(submitted.head))
      const source = readFileSync(join(review,'artifact'), 'utf8')
      check(head(review) === submitted.head && hash(source) === entry.digest)
      let report: ReturnType<Verify>
      try {
        report = verify(source)
      } catch {
        throw new HostError('GIT_UNKNOWN', '未能确认检查结果，请人工核对。', 409)
      }
      check(Number.isSafeInteger(report.total) && report.total > 0 && Number.isSafeInteger(report.passed) &&
        report.passed >= 0 && report.passed <= report.total)
      event(db, id, 'test', { ...target, passed: report.passed, total: report.total })
      return report
    }
    return await use({
      submit(id, authorId, source) {
        const { d, entry } = load(id)
        available(db, d)
        gate(d.authorId === authorId && entry.digest === hash(source) && !entry.proof &&
          !d.attempts.some(a => a.itemId === itemId), '请由原执行人提交匹配的新版成果。')
        const parent = head(repo,'refs/heads/main')
        check(head(dev) === parent && !git(dev,'status','--porcelain'))
        writeFileSync(join(dev,'artifact'), source)
        git(dev,'add','artifact')
        const sha = git(dev,'commit-tree',git(dev,'write-tree'),'-p',parent,'-m','#42 v' + d.version)
        git(dev,'update-ref','refs/heads/dev-42',sha,parent)
        return transfer(id,'submit',sha,parent)
      },
      inspect,
      integrate(id, reviewerId, verify) {
        const { d } = load(id)
        available(db, d)
        const report = inspect(id, reviewerId, verify)
        gate(report.passed === report.total, '测试未通过，请先修复。')
        const sha = head(review), parent = head(repo,'refs/heads/main')
        check(head(dev) === sha && head(repo, sha + '^') === parent)
        return transfer(id,'integrate',sha,parent,verify)
      }
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
