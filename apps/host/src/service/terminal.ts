import { randomUUID } from 'node:crypto'
import { realpathSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { bot, item, membership } from '../db/index.ts'
import { check, denied, fields, HostError, redact, required } from '../errors.ts'
import { runChild } from '../harness/process.ts'
import { boundRepo } from '../harness/worktree.ts'
import type { Host } from './host.ts'

type Output = { seq: number, text: string }
type Session = {
  terminalId: string, projectId: string, itemId: string, botId: string | null, bindingId: unknown,
  state: 'running' | 'stopped' | 'completed' | 'failed', seq: number, ring: Output[],
  controller: AbortController, done: Promise<void>
}
type Request = { actor: string, itemId: string, command: string, args: string[] }
const capacity = 128

// Only a human may launch a project script. No inline programs, shell, caller cwd or environment.
function program(root: string, command: string, args: string[]) {
  check(command === 'node' && Array.isArray(args))
  if (args.length === 1 && args[0] === '--test') return args
  check(args.length === 1 || (args.length === 2 && ['--check','--test'].includes(args[0])))
  const file = required(args.at(-1))
  check(/^[\w./-]+\.[cm]?js$/.test(file) && !file.startsWith('-') && !file.startsWith('/') &&
    !file.split('/').includes('..'))
  try {
    const path = join(root, file)
    check(realpathSync(path) === path && path.startsWith(root + sep) && statSync(path).isFile())
  } catch {
    throw new HostError('INVALID_PROGRAM', '请在当前项目中选择可运行的文件。')
  }
  return args
}

export class TerminalManager {
  private sessions = new Map<string, Session>()
  private host: Host
  private closing = false

  constructor(host: Host) { this.host = host }

  private authorize(projectId: string, itemId: string) {
    const { db } = this.host
    const task = item(db, projectId, itemId)
    if (task.botId) {
      membership(db, projectId, String(task.botId))
      if (!bot(db, String(task.botId)).active) denied()
    }
    const { permissions } = this.host.settings({ projectId, itemId })
    if (!permissions.includes('execute') || !permissions.includes('tool')) denied()
    return task.botId as string | null
  }

  start(projectId: string, input: Request) {
    fields(input, ['actor','itemId','command','args'])
    if (input.actor !== 'human' || this.closing) denied()
    const { itemId, command } = input
    const botId = this.authorize(projectId, itemId)
    const { root, bindingId } = boundRepo(this.host.db, projectId)
    check(!root.includes('*') && !root.includes(','), '当前项目路径不支持在此启动终端。')
    const validated = program(root, command, input.args)
    const args = ['--permission', '--allow-fs-read=' + root, '--allow-fs-write=' + root]
    if (validated[0] === '--test') args.push('--experimental-test-isolation=none')
    args.push(...validated)
    for (const session of this.sessions.values()) {
      if (session.state === 'running' && session.itemId === itemId) {
        throw new HostError('BUSY', '这项工作正在运行，请先停止。', 409)
      }
      if (this.sessions.size >= 64 && session.state !== 'running') this.sessions.delete(session.terminalId)
    }
    check(this.sessions.size < 64, '请先停止部分工作。')
    const terminalId = randomUUID(), controller = new AbortController()
    const session: Session = { projectId, terminalId, itemId, botId, bindingId, seq: 0, state: 'running',
      controller, done: Promise.resolve(), ring: [] }
    this.sessions.set(terminalId, session)
    let privateKey = false
    session.done = runChild(controller.signal, {
      executable: process.execPath, args, cwd: root, env: { LC_ALL: 'C', PATH: '/usr/bin:/bin' },
      continuous: true, stopOnStdoutEnd: false, rpc: false, input: '', onLine: line => {
        if (/-----BEGIN .*PRIVATE KEY/.test(line)) privateKey = true
        const text = privateKey ? '【已隐藏】' : redact(line).slice(0, 2048)
        if (/-----END .*PRIVATE KEY/.test(line)) privateKey = false
        const entry = { seq: ++session.seq, text }
        session.ring[(entry.seq - 1) % capacity] = entry
        this.host.events.publish({ type: 'terminal.output', projectId, terminalId, ...entry })
        return false
      }
    }).then(() => this.finish(session, controller.signal.aborted ? 'stopped' : 'completed'), error => {
      this.finish(session, error.name === 'AbortError' ? 'stopped' : 'failed')
    })
    return this.read(projectId, terminalId)
  }

  private finish(session: Session, state: Session['state']) {
    session.state = state
    const { terminalId, projectId, seq } = session
    this.host.events.publish({ type: 'terminal.exit', projectId, terminalId, seq, state })
  }

  private lookup(projectId: string, terminalId: string) {
    const session = this.sessions.get(terminalId)
    if (!session || session.projectId !== projectId) denied()
    return session
  }

  read(projectId: string, terminalId: string) {
    const { itemId, state, seq, ring } = this.lookup(projectId, terminalId)
    return { terminalId, itemId, state, seq, output: [...ring].sort((a,b) => a.seq - b.seq) }
  }

  async stop(projectId: string, terminalId: string) {
    const session = this.lookup(projectId, terminalId)
    session.controller.abort()
    await session.done
    return this.read(projectId, terminalId)
  }

  recheck() {
    for (const s of this.sessions.values()) {
      if (s.state !== 'running') continue
      try {
        if (this.authorize(s.projectId, s.itemId) !== s.botId ||
            boundRepo(this.host.db, s.projectId).bindingId !== s.bindingId) s.controller.abort()
      } catch (error) {
        s.controller.abort()
        if (!(error instanceof HostError)) throw error
      }
    }
  }

  async shutdown() {
    this.closing = true
    await Promise.all([...this.sessions.values()].map(s => {
      s.controller.abort()
      return s.done
    }))
  }
}
