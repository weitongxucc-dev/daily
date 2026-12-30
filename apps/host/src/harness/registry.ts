import { HostError } from '../errors.ts'
import { ScriptedAdapter, type HarnessAdapter } from './index.ts'
import { ClaudeCliAdapter, CodexCliAdapter, PiRpcAdapter, OpenCodeCliAdapter } from './cli-adapters.ts'

export class EngineRegistry {
  private engines = new Map<string, HarnessAdapter>()

  constructor(adapters: HarnessAdapter[] = [new ClaudeCliAdapter(), new CodexCliAdapter(),
    new PiRpcAdapter(), new OpenCodeCliAdapter()]) {
    for (const adapter of [new ScriptedAdapter(), ...adapters]) this.engines.set(adapter.id, adapter)
  }

  resolve(engine = 'scripted') {
    const adapter = this.engines.get(engine)
    if (!adapter) throw new HostError('ENGINE_MISSING', '所选助手暂时不可用，请检查本机设置。')
    return adapter
  }
}
