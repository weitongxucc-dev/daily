import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync,
  readdirSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { type DB, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, required } from '../errors.ts'
import { gate } from './delivery-record.ts'
import { portal } from './portal.ts'
import { render, type Format } from './export-format.ts'

const filename = (format: Format) => 'delivery.' + (format === 'markdown' ? 'md' : format)
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const conflict = () => new HostError('EXPORT_EXISTS', '目标位置已被占用，请换个名称。', 409)
type Files = { format: Format, targetDir: string, manifestSha256: string, contentSha256: string }

function delivery(db: DB, projectId: string, id: string) {
  return db.prepare('SELECT manifestDigest,stage,stale FROM delivery_packages WHERE projectId=? AND deliveryId=?')
    .get(required(projectId), required(id)) ?? denied()
}

export function listExports(db: DB, projectId: string, id: string) {
  delivery(db, projectId, id)
  return db.prepare(`SELECT exportId,format,manifestSha256,fileCount,createdAt FROM delivery_exports
    WHERE projectId=? AND deliveryId=? ORDER BY rowid`).all(projectId, id)
}

function destination(input: string) {
  check(isAbsolute(required(input)) && !input.split(/[\\/]/).includes('..'))
  const path = resolve(input)
  if (lstatSync(path, { throwIfNoEntry: false })) throw conflict()
  const parent = dirname(path)
  // macOS exposes its standard temporary directories through /var and /tmp.
  const canonical = realpathSync.native(parent)
  const alias = process.platform === 'darwin' && /^\/(var|tmp)(\/|$)/.test(parent)
  check(canonical === parent || (alias && canonical === '/private' + parent))
  check(lstatSync(canonical).isDirectory())
  return join(canonical, basename(path))
}

function matches(path: string, expected: string) {
  try {
    if (!lstatSync(path).isFile()) return false
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.nlink !== 1) return false
      const digest = createHash('sha256')
      const buffer = Buffer.alloc(65536)
      for (;;) {
        const count = readSync(fd, buffer)
        if (!count) return digest.digest('hex') === expected
        digest.update(buffer.subarray(0, count))
      }
    } finally {
      closeSync(fd)
    }
  } catch {
    return false
  }
}

function mismatches(files: Files) {
  const { targetDir, format, manifestSha256, contentSha256 } = files
  const names = [filename(format), 'manifest.json']
  try {
    if (realpathSync.native(targetDir) !== targetDir || !lstatSync(targetDir).isDirectory()) return names
    const bad = names.filter((name, i) => !matches(join(targetDir, name), i ? manifestSha256 : contentSha256))
    // Never echo untrusted names from a modified directory.
    if (readdirSync(targetDir).some(name => !names.includes(name)) && !bad.includes('manifest.json')) {
      bad.push('manifest.json')
    }
    return bad
  } catch {
    return names
  }
}

export function verifyExport(db: DB, projectId: string, id: string, exportId: string) {
  const files = db.prepare(`SELECT format,targetDir,manifestSha256,contentSha256 FROM delivery_exports
    WHERE projectId=? AND deliveryId=? AND exportId=?`).get(required(projectId), required(id), required(exportId))
  if (!files) denied()
  const mismatchedFiles = mismatches(files as Files)
  return { exportId, manifestSha256: files.manifestSha256, verified: !mismatchedFiles.length, mismatchedFiles }
}

export function createExport(db: DB, projectId: string, id: string, data: { format: Format, targetDir: string }) {
  fields(data, ['format','targetDir'])
  const { format } = data
  check(['markdown','html','csv'].includes(format))
  const initial = delivery(db, projectId, id)
  gate(initial.manifestDigest && ['effective','signed','improved','frozen'].includes(String(initial.stage))
    && !initial.stale, '请先完成交付核验。')
  const snapshot = portal(db, projectId, id)
  const content = render(snapshot, format)
  const name = filename(format)
  const contentSha256 = hash(content)
  const manifest = JSON.stringify({ files: [{ name, size: Buffer.byteLength(content), sha256: contentSha256 }] }) + '\n'
  const manifestSha256 = hash(manifest)
  const exportId = randomUUID()
  try {
    const targetDir = destination(data.targetDir)
    const temp = mkdtempSync(join(dirname(targetDir), '.daily-export-'))
    let published = false
    try {
      const options = { mode: 0o600, flag: 'wx' }
      writeFileSync(join(temp, name), content, options)
      writeFileSync(join(temp, 'manifest.json'), manifest, options)
      const files = { targetDir: temp, format, manifestSha256, contentSha256 }
      gate(!mismatches(files).length, '写入后的内容未通过校验。')
      transaction(db, () => {
        const current = delivery(db, projectId, id)
        gate(current.manifestDigest === initial.manifestDigest && !current.stale &&
          current.stage === initial.stage, '交付状态已变化，请重新核对。')
        if (db.prepare('SELECT 1 FROM delivery_exports WHERE targetDir=?').get(targetDir)) throw conflict()
        db.prepare('INSERT INTO delivery_exports VALUES(?,?,?,?,?,?,?,?,?)')
          .run(exportId, projectId, id, format, targetDir, manifestSha256, contentSha256, 1, Date.now())
        // Reserve exclusively. POSIX rename alone can silently replace another empty directory.
        mkdirSync(targetDir, { mode: 0o700 })
        try {
          renameSync(temp, targetDir)
          published = true
        } finally {
          if (!published) rmdirSync(targetDir)
        }
        gate(!mismatches({ ...files, targetDir }).length, '导出未通过校验，请检查文件。')
      })
      return { exportId, format, manifestSha256, fileCount: 1, verified: true }
    } finally {
      if (!published) rmSync(temp, { recursive: true, force: true })
    }
  } catch (error) {
    if (error instanceof HostError) throw error
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw conflict()
    throw new HostError('EXPORT_FAILED', '导出未完成，请检查目标位置和写入权限。', 500)
  }
}
