import { CaptureManager, type AudioOptions } from '../audio/capture.ts'
import { notify } from './events.ts'
import { randomUUID } from 'node:crypto'
import { bot, item, project } from '../db/index.ts'
import { check, fields, HostError, required } from '../errors.ts'
import { edit, type Changes, type Target } from '../settings/policy.ts'
import { compare, snapshot, type Snapshot } from '../settings/snapshot.ts'
import { ghCli, type GhRunner } from './engineering.ts'
import { TerminalManager } from './terminal.ts'
import { Runner } from './runner.ts'
import { getBotQueue, updateProfile } from './identity.ts'

export class Host extends Runner {
  gh: GhRunner = ghCli
  readonly terminals = new TerminalManager(this)
  readonly audio: CaptureManager

  constructor(db: ConstructorParameters<typeof Runner>[0], adapters?: ConstructorParameters<typeof Runner>[1],
    options?: AudioOptions) {
    super(db, adapters)
    this.audio = new CaptureManager(db, options)
  }

  protected change<T>(projectId: string | undefined, write: () => T) {
    const result = super.change(projectId, write)
    this.terminals.recheck()
    return result
  }

  async shutdown() {
    const results = await Promise.allSettled([super.shutdown(), this.audio.shutdown(), this.terminals.shutdown()])
    for (const result of results) if (result.status === 'rejected') throw result.reason
  }

  projects() {
    return this.db.prepare('SELECT * FROM projects').all()
  }

  createProject(name: string) {
    const projectId = randomUUID()
    this.db.prepare('INSERT INTO projects VALUES(?,?)').run(projectId, required(name))
    return { projectId, name }
  }

  bots(projectId?: string) {
    if (projectId === undefined) return this.db.prepare('SELECT * FROM bots').all()
    return this.db.prepare(`SELECT b.*,coalesce(m.active,0) AS member FROM bots b
      LEFT JOIN project_memberships m ON m.botId=b.botId AND m.projectId=?`).all(project(this.db, projectId))
  }

  createBot(name: string) {
    const botId = randomUUID()
    this.db.prepare('INSERT INTO bots(botId,name,active) VALUES(?,?,1)').run(botId, required(name))
    return bot(this.db, botId)
  }

  getBotQueue(botId: string, projectId: string) {
    return getBotQueue(this.db, botId, projectId)
  }

  patchBot(botId: string, patch: { active?: boolean, hidden?: boolean, projectId?: string, member?: boolean,
    name?: string, role?: string }) {
    fields(patch, ['active', 'hidden', 'projectId', 'member', 'name', 'role'])
    const db = this.db
    return this.change(patch.projectId, () => {
      const current = bot(db, botId)
      if ('member' in patch || 'projectId' in patch) {
        fields(patch, ['projectId', 'member'])
        check(typeof patch.member === 'boolean')
        const projectId = project(db, required(patch.projectId))
        db.prepare(`INSERT INTO project_memberships VALUES(?,?,?)
          ON CONFLICT(projectId,botId) DO UPDATE SET active=excluded.active`).run(projectId, botId, Number(patch.member))
        notify(db, { type: 'home.updated', projectId })
        return { ...current, member: Number(patch.member) }
      }
      check(Object.keys(patch).length)
      updateProfile(db, botId, patch)
      if ('hidden' in patch) {
        check(typeof patch.hidden === 'boolean')
        db.prepare('UPDATE bots SET hidden=? WHERE botId=?').run(Number(patch.hidden), botId)
      }
      if ('active' in patch) {
        check(typeof patch.active === 'boolean')
        if (!patch.active && current.always_active) throw new HostError('ALWAYS_ACTIVE', '首席幕僚需要一直在岗。', 409)
        db.prepare('UPDATE bots SET active=? WHERE botId=?').run(Number(patch.active), botId)
        for (const row of db.prepare('SELECT projectId FROM project_memberships WHERE botId=?').all(botId)) {
          notify(db, { type: 'home.updated', projectId: String(row.projectId) })
        }
      }
      return bot(db, botId)
    })
  }

  deleteBot(botId: string) {
    if (bot(this.db, botId).always_active) throw new HostError('ALWAYS_ACTIVE', '首席幕僚需要一直在岗。', 409)
    // Keep historical identities. Only unused custom members can be physically removed.
    try {
      this.db.prepare('DELETE FROM bots WHERE botId=?').run(botId)
    } catch (error) {
      if ((error as {errcode?: number}).errcode === 787) {
        throw new HostError('BOT_IN_USE', '这位助手已有工作记录，可以选择停用。', 409)
      }
      throw error
    }
    return { botId }
  }

  createItem(projectId: string, title: string, executorMode: 'self' | 'single_bot', botId?: string) {
    project(this.db, projectId)
    check(executorMode === 'self' || executorMode === 'single_bot')
    if (executorMode === 'self') check(botId === undefined)
    else bot(this.db, required(botId))
    const itemId = randomUUID()
    this.db.prepare('INSERT INTO work_items(itemId,projectId,title,executorMode,botId) VALUES(?,?,?,?,?)')
      .run(itemId, projectId, required(title, '请填写工作标题。'), executorMode, botId ?? null)
    notify(this.db, { type: 'home.updated', projectId })
    return { itemId, projectId, title, executorMode, botId }
  }

  items(projectId: string, itemId?: string) {
    if (itemId !== undefined) return [item(this.db, projectId, itemId)]
    return this.db.prepare('SELECT * FROM work_items WHERE projectId=?').all(project(this.db, projectId))
  }

  searchItems(projectId: string, text: string) {
    project(this.db, projectId)
    required(text, '请输入要查找的内容。')
    // FTS5 trigram MATCH produces no tokens below three Unicode characters.
    const short = [...text].length < 3
    const condition = short ? 'instr(f.title,?)>0' : 'work_items_fts MATCH ?'
    return this.db.prepare(`SELECT w.* FROM work_items_fts f JOIN work_items w USING(projectId,itemId)
      WHERE w.projectId=? AND ${condition}`).all(projectId, short ? text : '"' + text.replaceAll('"', '""') + '"')
  }

  configure(target: Target, action: 'set' | 'default' | 'follow', changes?: Changes) {
    return this.change(target?.projectId, () => {
      edit(this.db, target, action, changes)
      return this.settings(target)
    })
  }

  snapshot(projectId?: string) {
    return snapshot(this.db, projectId)
  }

  diff(projectId: string | undefined, candidate: Snapshot) {
    return compare(this.db, projectId, candidate)
  }

  restore(projectId: string | undefined, candidate: Snapshot) {
    return this.change(projectId, () => {
      const changes = this.diff(projectId, candidate)
      for (const { target, after } of changes) {
        edit(this.db, target, 'follow')
        if (after) edit(this.db, target, 'set', after)
      }
      return this.snapshot(projectId)
    })
  }
}
