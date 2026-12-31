import { randomUUID } from 'node:crypto'
import { HostError, required } from '../errors.ts'
import type { HarnessAdapter } from './index.ts'
import type { Engine } from './mcp-config.ts'
import type { CliOptions } from './process.ts'
import { ClaudeCliAdapter, CodexCliAdapter, PiRpcAdapter, OpenCodeCliAdapter } from './cli-adapters.ts'

const adapters = { claude: ClaudeCliAdapter, codex: CodexCliAdapter, pi: PiRpcAdapter, opencode: OpenCodeCliAdapter }
export type Model = HarnessAdapter | ({ engine: Engine } & CliOptions)

// Only host-owned adapters/options are accepted here. No task tools, project files or inbox for a JSON turn.
export async function runStructuredPrompt<T>(model: Model, prompt: string, validate: (value: unknown) => T) {
  const adapter = 'execute' in model ? model : new adapters[model.engine](model)
  const runId = randomUUID()
  const output = await adapter.execute({
    projectId: '', botId: '', itemId: '', runId, title: '结构化研判', structured: true,
    prompt: '只返回规定的单个 JSON 对象，不加解释或代码围栏。禁止输出本机路径、密钥或诊断信息。' + required(prompt),
    workMode: 'read_only', signal: new AbortController().signal, checkpointStep: 0, fencingToken: 0
  }, () => undefined)
  try {
    return validate(JSON.parse(output))
  } catch {
    throw new HostError('INVALID_MODEL_OUTPUT', '助手返回的内容不完整，请重新核对。', 502)
  }
}
