import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const home = mkdtempSync(join(import.meta.dirname, '.gh-'))
process.on('exit', () => rmSync(home, { recursive: true }))

// Local help only. No repository, account names, tokens or network requests.
for (const args of [['--version'], ['issue', 'view', '--help'], ['pr', 'view', '--help'],
  ['pr', 'checks', '--help'], ['run', 'view', '--help']]) {
  const result = spawnSync('gh', args, {
    cwd: home, encoding: 'utf8', env: {
      PATH: process.env.PATH, HOME: home, XDG_STATE_HOME: home, GH_NO_UPDATE_NOTIFIER: '1'
    }
  })
  const ok = result.status === 0
  const version = ok && args[0] === '--version' ? result.stdout.split('\n')[0] : ''
  console.log('gh', args.join(' '), result.error?.code ?? result.status, version)
  if (!ok) process.exitCode = 1
}
