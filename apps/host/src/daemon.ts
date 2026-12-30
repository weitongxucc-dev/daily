import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openDatabase, type DB } from './db/index.ts'
import { HostError } from './errors.ts'
import { listen } from './server.ts'
import { Host } from './service/host.ts'

export function nextRestartDelayMs(consecutiveCrashes: number) {
  if (!Number.isSafeInteger(consecutiveCrashes) || consecutiveCrashes < 1 || consecutiveCrashes > 6) return null
  return Math.min(500 * 2 ** (consecutiveCrashes - 1), 10_000)
}

function lock(directory: string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const path = join(directory, 'host.lock')
  const owner = JSON.stringify({ pid: process.pid, nonce: randomUUID() })
  const busy = new HostError('HOST_BUSY', '工作台已在运行，请勿重复打开。', 409)
  // An OS-backed writer lock serializes stale PID replacement and dies with its owner.
  // Keep it separate from the application database so MCP writers can still commit.
  const guard = new DatabaseSync(join(directory, 'host.guard'))
  try {
    guard.exec('BEGIN IMMEDIATE')
    if (existsSync(path)) {
      const corrupt = new HostError('HOST_LOCK_CORRUPT', '运行锁文件已损坏，请检查后再试。', 409)
      const content = readFileSync(path, 'utf8')
      let pid
      try {
        pid = JSON.parse(content)?.pid
      } catch {
        throw corrupt
      }
      if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 0x7fffffff) throw corrupt
      try {
        process.kill(pid, 0)
        throw busy
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw busy
      }
      unlinkSync(path)
    }
    writeFileSync(path, owner, { mode: 0o600, flag: 'wx' })
  } catch (error) {
    guard.close()
    if ((error as { errcode?: number }).errcode === 5) throw busy
    throw error
  }
  return () => {
    try {
      if (existsSync(path) && readFileSync(path, 'utf8') === owner) unlinkSync(path)
    } finally {
      guard.close()
    }
  }
}

type Options = { dataDir?: string, port?: number, host?: string, adapters?: ConstructorParameters<typeof Host>[1],
  audio?: ConstructorParameters<typeof Host>[2] }

export async function startHostDaemon(options: Options = {}) {
  const directory = options.dataDir ?? join(homedir(), '.daily')
  const release = lock(directory)
  let db: DB | undefined
  function cleanup() {
    try {
      db?.close()
    } finally {
      release()
    }
  }
  try {
    db = openDatabase(join(directory, 'daily.sqlite'))
    const service = new Host(db, options.adapters, {
      probeBinary: process.env.DAILY_AUDIO_PROBE || join(import.meta.dirname, '../.build/probe'),
      captureBinary: process.env.DAILY_AUDIO_CAPTURE || join(import.meta.dirname, '../.build/capture'),
      ...options.audio
    })
    const recovery = service.recoverOnStartup()
    const server = await listen(service, options.port, options.host)
    let closing: Promise<void> | undefined
    function onSignal() {
      void close().catch(() => {
        console.error('工作台未能正常关闭。')
        process.exitCode = 1
      })
    }
    async function shutdown() {
      try {
        const stopped = new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
        server.closeStreams()
        server.closeAllConnections()
        await Promise.all([service.shutdown(), stopped])
      } finally {
        process.off('SIGINT', onSignal)
        process.off('SIGTERM', onSignal)
        cleanup()
      }
    }
    function close() { return closing ??= shutdown() }
    process.on('SIGINT', onSignal)
    process.on('SIGTERM', onSignal)
    return { service, server, recovery, close }
  } catch (error) {
    cleanup()
    throw error
  }
}
