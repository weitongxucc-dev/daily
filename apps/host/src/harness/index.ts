import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'

// Inspect executable metadata only. Do not spawn a CLI, load a profile or expose paths.
export function probe(env = { PATH: process.env.PATH ?? '' }) {
  const dirs = env.PATH.split(delimiter).filter(isAbsolute)
  return ['claude', 'codex', 'pi', 'opencode', 'git'].map(engine => ({
    engine, available: dirs.some(dir => {
      const file = join(dir, engine)
      try {
        accessSync(file, constants.X_OK)
        return statSync(file).isFile()
      } catch (error) {
        if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code!)) return false
        throw error
      }
    })
  }))
}

export type Step = import('../service/economics.ts').Cost & {
  role: 'assistant' | 'tool', title: string, content: string, artifact?: string
}
export type WorkMode = 'read_only' | 'workspace_write'
export type Context = { prompt: string, workMode: WorkMode, workspaceDir?: string, protectedRepo?: string,
  structured?: boolean, projectId: string, itemId: string, botId: string, runId: string,
  title: string, signal: AbortSignal, fencingToken: number, checkpointStep: number,
  dbPath?: string, leaseTtlMs?: number, renewLease?: (runId: string, fencingToken: number) => void }
export interface HarnessAdapter {
  readonly id: string
  readonly capabilities: readonly string[]
  readonly requiredPermissions: readonly string[]
  // checkpointStep counts committed emissions, excluding input and terminal trace entries.
  // Start at this zero-based offset. External writes must go through executeExternalAction.
  execute(context: Context, emit: (step: Step) => void): Promise<string>
}

export class ScriptedAdapter implements HarnessAdapter {
  readonly id = 'scripted'
  readonly capabilities = ['execute', 'tool']
  readonly requiredPermissions: string[]
  readonly scenario: 'complete' | 'tool' | 'fail' | 'cancel'

  constructor(scenario: ScriptedAdapter['scenario'] = 'complete') {
    this.scenario = scenario
    this.requiredPermissions = scenario === 'tool' ? ['tool'] : []
  }

  async execute({ signal, checkpointStep }: Context, emit: (step: Step) => void) {
    signal.throwIfAborted()
    if (this.scenario === 'tool' && checkpointStep === 0) emit({ role: 'tool', title: '核对样例', content: '已核对离线样例。' })
    if (this.scenario === 'fail') throw new Error('Scripted failure')
    if (this.scenario === 'cancel') throw new DOMException('Cancelled', 'AbortError')
    signal.throwIfAborted()
    return '离线演练已完成。'
  }
}
