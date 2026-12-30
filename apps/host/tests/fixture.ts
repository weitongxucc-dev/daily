import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { openDatabase } from '../src/db/index.ts'
import { Host } from '../src/service/host.ts'
import { type HarnessAdapter, ScriptedAdapter, type Context } from '../src/harness/index.ts'

export function fixture(t: TestContext, adapter: HarnessAdapter = new ScriptedAdapter(), botId = 'fdeer') {
  const dir = mkdtempSync(join(tmpdir(), 'daily-host-009-'))
  const path = join(dir, 'test.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let db = openDatabase(path)
  t.after(() => db.close())
  const host = new Host(db, adapter)
  const { projectId } = host.createProject('项目甲')
  const other = host.createProject('项目乙').projectId
  if (botId !== 'fdeer') host.patchBot(botId, { active: true })
  host.patchBot(botId, { projectId, member: true })
  const { itemId } = host.createItem(projectId, '核对', 'single_bot', botId)
  function reopen() {
    db.close()
    db = openDatabase(path)
    return new Host(db, adapter)
  }
  return { dir, path, host, db, projectId, itemId, botId, other, reopen }
}

export class Pending extends ScriptedAdapter {
  calls: Context[] = []
  release!: () => void
  private wait = new Promise<void>(resolve => { this.release = resolve })

  async execute(context: Context) {
    this.calls.push(context)
    await this.wait
    return '迟到的结果'
  }
}
