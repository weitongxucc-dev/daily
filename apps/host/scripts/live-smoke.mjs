import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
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
    const { bindRepo } = await import('../src/harness/worktree.ts')
    const { appendSoul } = await import('../src/service/identity.ts')
    const { saveEntity, saveFact } = await import('../src/service/graph.ts')
    const { requestApproval, decideApproval } = await import('../src/service/approvals.ts')
    const { draftPlan } = await import('../src/service/fdeer.ts')
    const { openMeeting } = await import('../src/service/meeting.ts')
    const { createModelReviewer, reviewBatch } = await import('../src/service/copilot.ts')
    const db = openDatabase(join(directory, 'smoke.sqlite'))
    try {
      const host = new Host(db)
      if (!['claude', 'codex', 'pi', 'opencode'].includes(engine)) throw new Error('请选择助手。')
      host.configure({}, 'set', { engine, permissions: ['execute','tool','write'] })
      const { projectId } = host.createProject('本机验证')
      const botId = 'xingzhi'
      host.patchBot(botId, { active: true })
      host.patchBot(botId, { projectId, member: true })
      host.patchBot('fdeer', { projectId, member: true })
      const human = { actor: 'human' }
      appendSoul(db, botId, { content: '核对测试材料，遵守授权范围。', updatedBy: 'human' })
      saveFact(db, projectId, { ...human, section: 'basics', content: '核验词是青竹。审核需要两人。',
        confirmationTier: 'confirmed_fact', provenanceRefs: ['测试材料'] })
      saveEntity(db, projectId, { ...human, name: '双人审核', kind: 'rule', status: 'confirmed', evidenceRefs: ['样例'] })
      const repo = join(directory, 'sample')
      mkdirSync(repo)
      const git = (...args) => execFileSync('git', ['-c','core.hooksPath=/dev/null', ...args], {
        shell: false, cwd: repo, encoding: 'utf8', input: '', stdio: 'pipe', env: { HOME: directory,
          PATH: process.env.PATH, GIT_AUTHOR_NAME: 'Daily', GIT_AUTHOR_EMAIL: 'daily@example.invalid',
          GIT_COMMITTER_NAME: 'Daily', GIT_COMMITTER_EMAIL: 'daily@example.invalid' }
      }).trim()
      git('init','-q','--template=')
      git('update-ref','HEAD',git('commit-tree',git('mktree'),'-m','sample'))
      bindRepo(db, projectId, { path: repo })
      const { itemId } = host.createItem(projectId,
        '必须调用 daily_graph 查询双人审核，再将事实中的核验词写入新文件 check.txt，最后只回复核验词。',
        'single_bot', botId)
      const workMode = 'workspace_write'
      const { approvalId } = requestApproval(db, projectId, { itemId, action: workMode, summary: '仅写临时样例' })
      decideApproval(db, approvalId, { ...human, projectId, decision: 'approve' })
      const run = await host.run(projectId, itemId, { workMode, approvalId })
      const outputs = db.prepare('SELECT content FROM artifacts WHERE runId=?').all(run.runId)
      const audited = db.prepare("SELECT 1 FROM graph_audit_log WHERE projectId=? AND botId=? AND outcome='allowed'")
      if (run.status !== 'completed' || !outputs.some(a => a.content.includes('青竹')) ||
          !outputs.some(a => a.content.includes('1 file changed')) || git('status','--porcelain') ||
          !audited.get(projectId, botId)) throw new Error('未通过项目核验。')
      const model = host.modelAdapter({ projectId })
      const plan = await draftPlan(db, projectId, { goal: '把双人审核试点拆成准备和复核两步。' }, model)
      if (plan.status !== 'draft' || !plan.items.length) throw new Error('未生成草案。')
      const { meetingId } = openMeeting(db, { projectId, note: '只需一人审核就能交付吗？请回答。' })
      const batch = await reviewBatch(db, meetingId, { projectId, botId, mention: '@' + botId }, createModelReviewer(model))
      if (!batch.suggestions.length) throw new Error('未收到会议建议。')
      console.log('项目核验、隔离写入、分工草案和会议建议均已完成。')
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
