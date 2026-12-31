import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, closeSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type DB, LATEST_VERSION, version } from '../db/index.ts'
import { check, fields, HostError, publicText, required } from '../errors.ts'

function checksum(path: string) {
  const digest = createHash('sha256')
  const buf = Buffer.alloc(64 * 1024)
  const fd = openSync(path, 'r')
  try {
    for (;;) {
      const n = readSync(fd, buf)
      if (!n) break
      digest.update(buf.subarray(0, n))
    }
    return digest.digest('hex')
  } finally {
    closeSync(fd)
  }
}

function standalone(path: string) {
  return ['-journal','-wal','-shm'].every(suffix => !existsSync(path + suffix))
}

export function verifyBackup(path: string, expectedSha256: string) {
  const invalid = new HostError('INVALID_BACKUP', '备份不完整或版本不匹配，请选择其他备份。', 409)
  try {
    if (!lstatSync(path).isFile() || !standalone(path) || checksum(path) !== expectedSha256) throw invalid
    const reader = new DatabaseSync(path, { readOnly: true })
    try {
      if (reader.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
          version(reader) !== LATEST_VERSION || reader.prepare('PRAGMA foreign_key_check').get()) throw invalid
      return { ok: true, sha256: expectedSha256, version: LATEST_VERSION, integrity: 'ok' }
    } finally {
      reader.close()
    }
  } catch {
    throw invalid
  }
}

export function exportBackup(db: DB, destPath: string) {
  const directory = dirname(destPath)
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (!lstatSync(directory).isDirectory() || !standalone(destPath)) throw new Error()
    const staging = mkdtempSync(join(directory, '.daily-'))
    try {
      const path = join(staging, 'snapshot.sqlite')
      db.prepare('VACUUM INTO ?').run(path)
      chmodSync(path, 0o600)
      const fd = openSync(path, 'r')
      try {
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      const result = verifyBackup(path, checksum(path))
      // Publish only a complete, verified inode. Never overwrite an existing backup.
      linkSync(path, destPath)
      return result
    } finally {
      rmSync(staging, { recursive: true, force: true })
    }
  } catch (error) {
    if (error instanceof HostError) throw error
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new HostError('BACKUP_EXISTS', '已有同名备份，请换个名称。', 409)
    }
    throw new HostError('BACKUP_FAILED', '备份未完成，请检查本机存储空间和写入权限。', 500)
  }
}

export function backup(db: DB, action: 'export' | 'verify', data: Record<string,unknown>) {
  fields(data, action === 'export' ? ['name'] : ['name','sha256'])
  const name = action === 'export' && data.name === undefined ? randomUUID() + '.sqlite' : publicText(data.name)
  check(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}\.(sqlite|db)$/.test(name), '请使用简短的备份名称。')
  const file = required(db.prepare("SELECT file FROM pragma_database_list WHERE name='main'").get()?.file)
  const directory = join(dirname(file), 'backups')
  const path = join(directory, name)
  if (action === 'export') return { name, ...exportBackup(db, path) }
  check(existsSync(directory) && lstatSync(directory).isDirectory(), '找不到备份。')
  return { name, ...verifyBackup(path, required(data.sha256)) }
}
