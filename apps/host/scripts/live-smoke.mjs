import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// DAILY_LIVE_SMOKE=1 node --experimental-strip-types scripts/live-smoke.mjs <engine>
if (process.env.DAILY_LIVE_SMOKE !== '1') {
  console.log('未开启真实调用，已跳过。')
} else {
  const engine = process.argv[2]
  const directory = mkdtempSync(join(tmpdir(), 'daily-smoke-'))
  try {
    const { openDatabase } = await import('../src/db/index.ts')
    const { Host } = await import('../src/service/host.ts')
    const db = openDatabase(join(directory, 'smoke.sqlite'))
    try {
      const host = new Host(db)
      if (!['claude', 'codex', 'pi', 'opencode'].includes(engine)) throw new Error('请选择助手。')
      host.configure({}, 'set', { engine })
      const { projectId } = host.createProject('本机验证')
      host.patchBot('fdeer', { projectId, member: true })
      const { itemId } = host.createItem(projectId, '请只回复「收到」。', 'single_bot', 'fdeer')
      const run = await host.run(projectId, itemId)
      if (run.status !== 'completed') throw new Error('未完成。')
      console.log('助手已完成本机验证。')
    } finally {
      db.close()
    }
  } catch (error) {
    process.exitCode = 1
    console.error('本机验证未完成，请检查助手授权和本机设置。')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
