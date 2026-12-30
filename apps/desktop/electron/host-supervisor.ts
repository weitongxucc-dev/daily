import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const entry = fileURLToPath(new URL('../../host/src/index.ts', import.meta.url))
const unavailable = () => new Error('工作台暂时无法连接，请重新打开。')

export function restartDelay(failures: number) {
  return Number.isSafeInteger(failures) && failures > 0 && failures <= 6
    ? Math.min(500 * 2 ** (failures - 1), 10000) : null
}

export class HostSupervisor {
  private dataDir: string
  private child?: ChildProcess
  private ready?: Promise<string>
  private origin?: string
  private closing = new AbortController()
  private stopped?: Promise<void>
  private failures = 0

  constructor(dataDir: string) { this.dataDir = dataDir }
  get pid() { return this.child?.pid }
  get closed() { return this.closing.signal.aborted || (this.failures > 0 && restartDelay(this.failures) === null) }
  get url() {
    if (!this.origin || this.closing.signal.aborted) throw unavailable()
    return this.origin
  }

  start(): Promise<string> {
    if (this.closing.signal.aborted) return Promise.reject(unavailable())
    if (!this.ready) this.ready = this.launch()
    return this.ready
  }

  private async launch(): Promise<string> {
    while (!this.closing.signal.aborted) {
      if (this.failures) {
        const delay = restartDelay(this.failures)
        if (delay === null) break
        try {
          await sleep(delay, undefined, { signal: this.closing.signal })
        } catch { break }
      }
      if (this.closing.signal.aborted) break
      const child = spawn(process.execPath, ['--experimental-strip-types', entry], {
        shell: false, stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', HOST: '127.0.0.1', PORT: '0', DAILY_DATA_DIR: this.dataDir }
      })
      this.child = child
      let since = 0
      const closed = new Promise<void>(resolve => {
        child.once('close', () => {
          this.child = undefined
          this.origin = undefined
          if (since && !this.closing.signal.aborted) {
            this.failures = Date.now() - since > 60000 ? 1 : this.failures + 1
            this.ready = this.launch()
            // Consumers observe unavailability through url and the event stream.
            void this.ready.catch(() => { this.origin = undefined })
          }
          resolve()
        })
      })
      try {
        const port = await new Promise<number>((resolve, reject) => {
          const timeout = setTimeout(() => reject(unavailable()), 8000)
          let line = ''
          child.once('error', () => reject(unavailable()))
          child.once('close', () => { clearTimeout(timeout); reject(unavailable()) })
          child.stdout.on('data', chunk => {
            line += chunk.toString()
            if (!line.includes('\n')) return
            clearTimeout(timeout)
            try {
              const { port } = JSON.parse(line.split('\n')[0])
              if (!Number.isInteger(port) || port < 1 || port > 65535) throw unavailable()
              resolve(port)
            } catch { reject(unavailable()) }
          })
        })
        const origin = 'http://127.0.0.1:' + port
        for (let i = 0; i < 12 && this.child === child && !this.closing.signal.aborted; i++) {
          try {
            const res = await fetch(origin + '/health', { redirect: 'error', signal: AbortSignal.timeout(500) })
            if (res.ok && (await res.json()).ok === true && this.child === child && !this.closing.signal.aborted) {
              since = Date.now()
              return this.origin = origin
            }
          } catch {
            if (this.child !== child || this.closing.signal.aborted) break
          }
          await sleep(100)
        }
      } catch {
        if (this.closing.signal.aborted) throw unavailable()
      }
      await this.terminate(child, closed)
      this.failures++
    }
    throw unavailable()
  }

  private async terminate(child: ChildProcess, closed: Promise<void>) {
    if (this.child !== child) return
    child.kill('SIGTERM')
    const force = setTimeout(() => {
      if (this.child === child) child.kill('SIGKILL')
    }, 5000)
    await closed
    clearTimeout(force)
  }

  stop() {
    if (this.stopped) return this.stopped
    this.closing.abort()
    const child = this.child
    const exit = child && this.terminate(child, new Promise(resolve => child.once('close', () => resolve())))
    // Abort also rejects the startup promise. Join it while the child is being reaped.
    this.stopped = Promise.all([exit, this.ready?.catch(() => undefined)]).then(() => undefined)
    return this.stopped
  }
}
