import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function probe() {
  const cwd = mkdtempSync(join(import.meta.dirname, '.run-'))
  const bin = '/Users/Zhuanz/.local/bin'
  const env = {
    HOME: cwd, TMPDIR: join(cwd, 'tmp'), PATH: bin + ':/opt/homebrew/bin:/usr/bin:/bin',
    PI_OFFLINE: '1', DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
  }
  function run(name, args) {
    const result = spawnSync(join(bin, name), args, { cwd, env, encoding: 'utf8', timeout: 8000 })
    if (result.error) throw result.error
    if (result.status !== 0) throw Error(name + ' failed: ' + (result.status ?? result.signal))
    return result.stdout.trim()
  }
  async function handshake(name, args, request) {
    const child = spawn(join(bin, name), args, { cwd, env, timeout: 8000 })
    const closed = once(child, 'close')
    const frames = []
    child.stderr.resume() // Do not retain provider diagnostics or host identifiers.
    child.stdin.write(JSON.stringify(request) + '\n')
    try {
      for await (const line of createInterface({ input: child.stdout })) {
        const frame = JSON.parse(line)
        frames.push(frame)
        if (frame.id === request.id) {
          if (name === 'codex') child.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n')
          child.stdin.end()
        }
      }
    } finally {
      if (!child.stdin.writableEnded) child.stdin.end()
      const [code, signal] = await closed
      if (code !== 0) throw Error(name + ' handshake exit ' + (code ?? signal))
    }
    if (!frames.some(frame => frame.id === request.id)) throw Error(name + ' missing reply')
    return frames
  }
  try {
    mkdirSync(env.TMPDIR)
    const observations = {}
    const flags = {
      claude: ['stream-json', '--strict-mcp-config', '--no-session-persistence'],
      codex: ['app-server', '[experimental]'],
      pi: ['--mode', 'rpc', '--offline', '--no-session', '--no-skills']
    }
    for (const [name, expected] of Object.entries(flags)) {
      const version = run(name, ['--version'])
      const help = run(name, ['--help'])
      observations[name] = { version, flags: expected.filter(flag => help.includes(flag)) }
    }

    const codex = await handshake('codex', ['app-server', '--listen', 'stdio://'],
      { id: 1, method: 'initialize', params: { clientInfo: { name: 'experiment', version: '1' } } })
    observations.codex.initialized = Boolean(codex.find(m => m.id === 1)?.result?.userAgent)
    observations.codex.events = codex.filter(m => m.method).map(m => m.method)
    const [pi] = (await handshake('pi', ['--mode', 'rpc', '--offline', '--no-session', '--no-skills',
      '--no-context-files', '--no-mcp', '--no-tools', '--no-themes', '--no-prompt-templates',
      '--no-extensions'], { id: 'BX-0681', type: 'get_state' })).filter(m => m.id === 'BX-0681')
    observations.pi.getState = pi?.type === 'response' && pi.command === 'get_state' && pi.success
    observations.pi.modelAvailable = Boolean(pi?.data?.model?.id && pi.data.model.id !== 'unknown')
    return observations
  } finally {
    rmSync(cwd, { recursive: true })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(await probe()))
