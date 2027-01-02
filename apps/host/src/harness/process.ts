import { spawn } from 'node:child_process'
import { HostError } from '../errors.ts'
import type { Context } from './index.ts'

export type CliOptions = { executable?: string, args?: string[], timeoutMs?: number, killGraceMs?: number }
type Request = CliOptions & {
  executable: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, input: string, rpc: boolean,
  onLine: (line: string) => boolean
  continuous?: boolean
  stopOnStdoutEnd?: boolean
}

export function cliError(message = '助手未能完成工作，请检查本机设置后再试。') {
  return new HostError('EXECUTION_FAILED', message, 500)
}

// Keep the lease until the process tree has stopped. Never send diagnostics to the trace.
export async function runProcess(context: Context, request: Request) {
  return runChild(context.signal, request, context)
}

// Continuous recorders flush their last segment on SIGTERM. Drain stdout before returning.
export async function runChild(signal: AbortSignal, request: Request, context?: Context) {
  const { runId = '', fencingToken = 0, leaseTtlMs = 60_000, renewLease } = context ?? {}
  const { executable, args, cwd, env, timeoutMs = 600_000, killGraceMs = 500 } = request
  signal.throwIfAborted()
  // Recheck ownership after preparing the private config and before starting a paid process.
  renewLease?.(runId, fencingToken)
  signal.throwIfAborted()
  const group = process.platform !== 'win32'
  const child = spawn(executable, args, { shell: false, cwd, env, detached: group, stdio: 'pipe' })
  let failure: Error | undefined
  let escalation: NodeJS.Timeout | undefined
  let reapCheck: NodeJS.Timeout | undefined
  let stderr = Buffer.alloc(0)
  let pending = ''
  let closed = false, stopping = false
  const done = Promise.withResolvers<void>()

  function send(sig: NodeJS.Signals | 0) {
    if (!child.pid) return false
    try {
      if (!group) return child.kill(sig)
      process.kill(-child.pid, sig)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') failure = cliError('助手未能正常停止。')
      return false
    }
  }

  function finishReap() {
    clearInterval(reapCheck)
    clearTimeout(escalation)
    escalation = undefined
    if (closed) done.resolve()
  }

  function stopTree() {
    if (stopping || !send('SIGTERM')) return
    stopping = true
    // The CLI can close its pipes while its descendants are still exiting.
    if (group) reapCheck = setInterval(() => {
      if (!send(0)) finishReap()
    }, 15)
    escalation = setTimeout(() => {
      if (group ? send(0) : !closed) send('SIGKILL')
      finishReap()
    }, killGraceMs)
  }

  function fail(error: Error) {
    if (failure) return
    failure = error
    stopTree()
  }
  const abort = () => request.continuous ? stopTree() : fail(new DOMException('工作已停止。', 'AbortError'))
  const broken = () => fail(cliError())
  signal.addEventListener('abort', abort, { once: true })
  const deadline = request.continuous ? undefined : setTimeout(() => fail(cliError('等待助手响应超时，请稍后再试。')), timeoutMs)
  const heartbeat = renewLease && setInterval(() => {
    if (failure) return
    try {
      renewLease(runId, fencingToken)
    } catch (error) {
      fail(error instanceof HostError ? error : cliError('无法保持工作进度，已停止执行。'))
    }
  }, Math.max(1, Math.min(15_000, Math.floor(leaseTtlMs / 4))))

  function line(value: string) {
    if (!value.trim() || failure) return
    try {
      if (value.length > 1024 * 1024) throw cliError()
      if (request.onLine(value) && request.rpc && !child.stdin.writableEnded) child.stdin.end()
    } catch (error) {
      fail(error instanceof HostError ? error : cliError('无法读取助手的回复，请检查本机设置。'))
    }
  }
  child.on('error', broken)
  child.stdin.on('error', broken)
  child.stderr.on('error', broken).on('data', (chunk: Buffer) => {
    if (stderr.length < 4096) stderr = Buffer.concat([stderr, chunk.subarray(0, 4096 - stderr.length)])
  })
  child.stdout.setEncoding('utf8').on('error', broken).on('data', (chunk: string) => {
    if (failure) return
    const lines = (pending + chunk).split('\n')
    pending = lines.pop()!
    for (const value of lines) line(value)
    if (pending.length > 1024 * 1024) fail(cliError('助手的回复过长，请分次处理。'))
  }).on('end', () => {
    line(pending)
    // A recorder disconnects on EOF. A task may still be finishing after its last output.
    if (request.continuous && request.stopOnStdoutEnd !== false) stopTree()
  })
  // A grandchild can outlive the CLI and hold its pipes open.
  child.once('exit', () => { if (group) stopTree() })
  child.once('close', code => {
    closed = true
    const terminated = request.continuous && signal.aborted && code === null
    if (code !== 0 && !failure && !terminated) {
      failure = stderr.length ? cliError() : cliError('助手意外停止，请稍后再试。')
    }
    if (!escalation || !group || !send(0)) finishReap()
  })
  try {
    if (request.rpc) child.stdin.write(request.input)
    else child.stdin.end(request.input)
    await done.promise
    if (failure) throw failure
    if (request.continuous) return
    signal.throwIfAborted()
    renewLease?.(runId, fencingToken)
    signal.throwIfAborted()
  } finally {
    clearTimeout(deadline)
    clearInterval(heartbeat)
    clearTimeout(escalation)
    clearInterval(reapCheck)
    signal.removeEventListener('abort', abort)
  }
}
