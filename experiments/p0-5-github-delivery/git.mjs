import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

export const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const suite = readFileSync(new URL('./checks.mjs', import.meta.url))
const reporter = pathToFileURL(join(import.meta.dirname, 'reporter.mjs')).href
const devRef = 'refs/heads/dev-42'
const mainRef = 'refs/heads/main'

// Only used with a fresh experiment directory. No inherited Git config, hooks,
// repository selection, credentials or network transports.
export class LocalGit {
  constructor(root) {
    this.origin = join(root, 'origin.git')
    this.repo = join(root, 'work.git')
    this.dev = join(root, 'dev-42')
    this.review = join(root, 'review-44')
    this.env = {
      PATH: process.env.PATH, HOME: root, TMPDIR: root, LC_ALL: 'C', GIT_CEILING_DIRECTORIES: root,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file',
      GIT_AUTHOR_NAME: 'Developer 42', GIT_AUTHOR_EMAIL: 'dev@example.invalid',
      GIT_COMMITTER_NAME: 'Local integration', GIT_COMMITTER_EMAIL: 'ci@example.invalid',
      GIT_AUTHOR_DATE: '2025-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2025-01-01T00:00:00Z'
    }
    for (const path of [this.origin, this.repo]) {
      this.git(root, 'init', '--bare', '--template=', '--initial-branch=main', path)
    }
    const empty = this.git(this.repo, 'mktree')
    const base = this.git(this.repo, 'commit-tree', empty, '-m', 'Baseline')
    this.git(this.repo, 'update-ref', mainRef, base)
    this.transfer('merge', base)
    this.git(this.repo, 'worktree', 'add', '-b', 'dev-42', this.dev, base)
    this.git(this.repo, 'worktree', 'add', '-b', 'review-44', this.review, base)
  }

  git(cwd, ...args) {
    return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd, env: this.env, stdio: 'pipe', input: '', encoding: 'utf8', timeout: 10000
    }).trim()
  }

  head(cwd, ref = 'HEAD') { return this.git(cwd, 'rev-parse', '--verify', ref) }

  update(source, version) {
    if (this.git(this.dev, 'status', '--porcelain')) throw Error('dirty developer tree')
    const base = this.head(this.origin, mainRef)
    this.git(this.dev, 'merge', '--ff-only', base)
    writeFileSync(join(this.dev, 'reminder.mjs'), source)
    writeFileSync(join(this.dev, 'checks.mjs'), suite)
    this.git(this.dev, 'add', 'reminder.mjs', 'checks.mjs')
    const tree = this.git(this.dev, 'write-tree')
    if (tree === this.head(this.dev, 'HEAD^{tree}')) throw Error('unchanged output')
    const head = this.git(this.dev, 'commit-tree', tree, '-p', base, '-m', '#42 v' + version)
    this.git(this.dev, 'update-ref', devRef, head, base)
    return { head, base }
  }

  integrate({ head, base }) {
    this.assertRemote('submit', head)
    this.assertRemote('merge', base)
    const tree = this.git(this.repo, 'merge-tree', '--write-tree', base, head)
    const sha = this.git(this.repo, 'commit-tree', tree, '-p', base, '-p', head, '-m', 'Integrate #42')
    this.git(this.repo, 'update-ref', mainRef, sha, base)
    return sha
  }

  assertRemote(action, sha) {
    const ref = action === 'submit' ? devRef : mainRef
    if (this.head(this.origin, ref) !== sha) throw Error('remote SHA changed')
  }

  transfer(action, sha) {
    const ref = action === 'submit' ? devRef : mainRef
    if (this.head(this.repo, ref) !== sha) throw Error('local SHA changed')
    this.git(this.repo, 'send-pack', this.origin, ref + ':' + ref)
    this.assertRemote(action, sha)
  }

  check(sha, version) {
    if (this.git(this.review, 'status', '--porcelain')) throw Error('dirty review tree')
    this.git(this.review, 'merge', '--ff-only', sha)
    if (this.head(this.review) !== sha || !suite.equals(readFileSync(join(this.review, 'checks.mjs')))) {
      throw Error('review target changed')
    }
    const run = spawnSync(process.execPath, ['--test', '--test-reporter=' + reporter, 'checks.mjs'], {
      cwd: this.review, env: { ...this.env, RECHECK: version > 1 ? '1' : '0' },
      encoding: 'utf8', timeout: 10000
    })
    if (run.error) throw run.error
    const { passed, failed } = JSON.parse(run.stdout)
    if (passed.length + failed.length !== (version > 1 ? 7 : 6) ||
        run.status !== (failed.length ? 1 : 0)) throw Error('incomplete test run')
    return { sha, passed, failed, digest: digest(readFileSync(join(this.review, 'reminder.mjs'))) }
  }
}
