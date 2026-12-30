import { HostError } from '../errors.ts'
import type { Context, HarnessAdapter, Step } from './index.ts'
import { withMcpConfig, type Engine } from './mcp-config.ts'
import { cliError, runProcess, type CliOptions } from './process.ts'

const flags = {
  claude: ['--print', '--verbose', '--output-format', 'stream-json', '--no-session-persistence',
    '--tools', '', '--allowedTools', 'mcp__daily-graph', 'mcp__agent-mail'],
  codex: ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config',
    '--sandbox', 'read-only'],
  pi: ['--mode', 'rpc', '--no-session', '--no-extensions', '--no-skills', '--no-context-files'],
  opencode: ['run', '--format', 'json', '--standalone']
}

function cents(amount: unknown) {
  if (typeof amount !== 'number' || amount < 0 || !Number.isSafeInteger(Math.round(amount * 100))) return null
  return Math.round(amount * 100)
}

function stream(engine: Engine, emit: (step: Step) => void) {
  let output = '', completed = false
  function message(text: unknown, amount?: unknown) {
    if (typeof text !== 'string' || !text.trim()) return
    output = text
    const costCents = cents(amount)
    emit({ role: 'assistant', title: '助手回复', content: text, costCents,
      costBucket: costCents === null ? 'estimated' : 'api_actual' })
  }
  function charge(amount: unknown) {
    const costCents = cents(amount)
    if (costCents !== null) emit({ role: 'assistant', title: '用量记录', content: '已收到本次费用。',
      costBucket: 'api_actual', costCents })
  }
  function onLine(line: string) {
    const event = JSON.parse(line)
    const { type, item, part, message: msg } = event
    if (typeof type !== 'string' || ['error','turn.failed'].includes(type) ||
      event.is_error || event.success === false || event.aborted) throw cliError()
    switch (engine) {
      case 'claude':
        if (type === 'assistant') {
          if (event.error) throw cliError()
          for (const block of msg.content) if (block.type === 'text') message(block.text)
        }
        if (type === 'result') {
          if (event.subtype && event.subtype !== 'success') throw cliError()
          if (event.result && event.result !== output) message(event.result, event.total_cost_usd)
          else charge(event.total_cost_usd)
          completed = true
        }
        break
      case 'codex':
        if (type === 'item.completed' && item.type === 'agent_message') message(item.text)
        if (type === 'turn.completed') completed = true
        break
      case 'pi':
        if (type === 'message_end' && msg.role === 'assistant') {
          if (['error','aborted'].includes(msg.stopReason)) throw cliError()
          message(msg.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join(''),
            msg.usage?.cost?.total)
        }
        // Older versions emit only agent_end. Modern Pi may retry before agent_settled.
        if (type === 'agent_settled' || (type === 'agent_end' && event.willRetry === undefined)) completed = true
        break
      case 'opencode':
        if (type === 'text') {
          message(part.text)
          completed = false
        }
        if (type === 'step_finish') {
          charge(part.cost)
          completed = part.reason === 'stop' || part.reason === undefined
        }
        break
    }
    return completed
  }
  return { onLine, result() {
    if (!completed || !output.trim()) throw cliError('助手没有交出完整结果，请查看工作记录。')
    return output
  } }
}

abstract class CliAdapter implements HarnessAdapter {
  abstract readonly id: Engine
  readonly capabilities = ['execute', 'tool']
  readonly requiredPermissions = ['tool']
  private options: CliOptions

  constructor(options: CliOptions = {}) {
    this.options = options
  }

  async execute(context: Context, emit: (step: Step) => void) {
    const engine = this.id
    const { executable = engine, args = [], ...limits } = this.options
    const { onLine, result } = stream(engine, emit)
    const rpc = engine === 'pi'
    const input = rpc ? JSON.stringify({ type: 'prompt', id: context.runId, message: context.title }) : context.title
    try {
      return await withMcpConfig(engine, context, async config => {
        await runProcess(context, { executable, ...limits, env: config.env, cwd: config.cwd,
          args: [...args, ...flags[engine], ...config.flags], input: input + '\n', rpc, onLine })
        return result()
      })
    } catch (error) {
      if (error instanceof HostError || (error instanceof Error && error.name === 'AbortError')) throw error
      throw cliError()
    }
  }
}

export class ClaudeCliAdapter extends CliAdapter { readonly id = 'claude' }
export class CodexCliAdapter extends CliAdapter { readonly id = 'codex' }
export class PiRpcAdapter extends CliAdapter { readonly id = 'pi' }
export class OpenCodeCliAdapter extends CliAdapter { readonly id = 'opencode' }
