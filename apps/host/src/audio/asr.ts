import { accessSync, constants, readdirSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { check, HostError } from '../errors.ts'
import { engines, type Engine } from './policy.ts'
import { output } from './probe.ts'

export type AsrOptions = {
  whisper?: string, python?: string, models?: Partial<Record<Engine,string>>, sandbox?: boolean, timeoutMs?: number
}

function localFile(path: string, executable = false) {
  check(isAbsolute(path))
  const stat = statSync(path)
  check(stat.isFile())
  accessSync(path, executable ? constants.X_OK : constants.R_OK)
  return stat.size
}

function config(engine: Engine, options: AsrOptions) {
  check(engines.includes(engine))
  const model = options.models?.[engine] ?? {
    whisper: process.env.DAILY_WHISPER_MODEL, qwen3_asr: process.env.DAILY_QWEN_ASR_MODEL,
    sensevoice: process.env.DAILY_SENSEVOICE_MODEL
  }[engine]
  check(model && isAbsolute(model))
  const executable = engine === 'whisper' ? options.whisper ?? process.env.DAILY_WHISPER_CLI ??
    '/opt/homebrew/bin/whisper-cli' : options.python ?? process.env.DAILY_MLX_PYTHON
  check(executable)
  localFile(executable, true)
  const sizeBytes = engine === 'whisper' ? localFile(model) :
    readdirSync(model).filter(f => f.endsWith('.safetensors')).reduce((n, f) => n + localFile(join(model, f)), 0)
  check(sizeBytes > 0)
  return { model, executable, sizeBytes }
}

export function audioModels(options: AsrOptions = {}) {
  return engines.map(engine => {
    try {
      return { engine, status: 'ready', sizeBytes: config(engine, options).sizeBytes }
    } catch {
      return { engine, status: 'missing', sizeBytes: 0 }
    }
  })
}

export async function recognize(wav: string, engine: Engine, options: AsrOptions = {},
  signal = new AbortController().signal) {
  try {
    localFile(wav)
    const { model, executable } = config(engine, options)
    const args = engine === 'whisper' ? ['-m', model, '-l', 'zh', '-np', '-nt', '-f', wav] :
      ['-B', join(import.meta.dirname, 'mlx_asr.py'), engine, model, wav]
    const sandbox = options.sandbox ?? process.platform === 'darwin'
    const result = await output(sandbox ? '/usr/bin/sandbox-exec' : executable,
      sandbox ? ['-p', '(version 1)(allow default)(deny network*)', executable, ...args] : args,
      options.timeoutMs ?? 120000, signal)
    const text = engine === 'whisper' ? result : JSON.parse(result).text
    check(typeof text === 'string' && text.trim() && !text.includes('\0'))
    check(![wav, model, executable, import.meta.dirname].some(path => text.includes(path)))
    check(!text.split('\n').some((line: string) => isAbsolute(line.trim()) || line.startsWith('Traceback (')))
    return text.trim()
  } catch {
    throw new HostError('ASR_FAILED', '这段录音未能转成文字，请检查本机语音设置后重试。', 503)
  }
}
