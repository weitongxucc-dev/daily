import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from '../errors.ts'
import type { Context } from './index.ts'

export type Engine = 'claude' | 'codex' | 'pi' | 'opencode'
type Config = { cwd: string, env: NodeJS.ProcessEnv, flags: string[] }

export async function withMcpConfig<T>(engine: Engine, context: Context, execute: (config: Config) => Promise<T>) {
  const { dbPath, projectId, botId } = context
  const write = context.workMode === 'workspace_write'
  check(!write || (!context.structured && context.workspaceDir && isAbsolute(context.workspaceDir)))
  check(context.structured || (dbPath && isAbsolute(dbPath) && projectId && botId), '请先打开本机项目。')
  const cwd = mkdtempSync(join(tmpdir(), 'daily-cli-'))
  try {
    const servers = (context.structured ? [] : ['daily-graph', 'agent-mail']).map(name => {
      const entry = fileURLToPath(new URL('../mcp/' + name + '.ts', import.meta.url))
      const args = ['--experimental-strip-types', entry, dbPath!, projectId, botId]
      return { name, command: process.execPath, args }
    })
    const env: NodeJS.ProcessEnv = {}
    for (const key of ['PATH','HOME','LANG','LC_ALL','TMPDIR','SystemRoot']) {
      if (process.env[key]) env[key] = process.env[key]
    }
    const flags: string[] = []
    const mcpServers = Object.fromEntries(servers.map(({ name, ...spec }) =>
      [name, engine === 'pi' ? { ...spec, exposure: 'direct' } : spec]))
    const mcp = Object.fromEntries(servers.map(({ name, command, args }) =>
      [name, { type: 'local', command: [command, ...args], enabled: true }]))
    const workspace = write ? context.workspaceDir! : cwd
    const directory = engine === 'pi' ? join(workspace, '.pi') : cwd
    if (engine === 'pi') mkdirSync(directory, { mode: 0o700 })
    const path = join(directory, engine === 'opencode' ? 'opencode.json' : 'mcp.json')
    const contents = engine === 'opencode' ? { mcp, permission: {
      '*': 'deny', ...(context.structured ? {} : { 'daily-graph_*': 'allow', 'agent-mail_*': 'allow' }),
      ...(write ? { read: 'allow', edit: 'allow', external_directory: 'deny', bash: 'deny' } : {})
    } } : { mcpServers }
    writeFileSync(path, JSON.stringify(contents), { flag: 'wx', mode: 0o600 })
    env.DAILY_MCP_CONFIG = path
    if (engine === 'claude') flags.push('--strict-mcp-config', '--mcp-config', path)
    if (engine === 'opencode') {
      env.OPENCODE_CONFIG = path
      env.OPENCODE_DISABLE_PROJECT_CONFIG = '1'
    }
    if (engine === 'pi') {
      if (context.structured) flags.push('--no-approve','--no-mcp','--no-tools')
      else flags.push('--approve', '--tools', (write ? 'read,edit,write,' : '') + 'mcp__daily_graph__*,mcp__agent_mail__*')
    }
    // Codex takes TOML overrides, not a JSON file argument. Use the same host-owned values.
    if (engine === 'codex') {
      for (const { name, command, args } of servers) {
        for (const [key, value] of Object.entries({ command, args, required: true })) {
          flags.push('-c', 'mcp_servers.' + name + '.' + key + '=' + JSON.stringify(value))
        }
      }
    }
    try {
      return await execute({ cwd: workspace, env, flags })
    } finally {
      if (write && engine === 'pi') rmSync(directory, { recursive: true, force: true })
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}
