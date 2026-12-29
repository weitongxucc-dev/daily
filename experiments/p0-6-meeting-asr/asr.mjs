import { spawnSync } from 'node:child_process'
import { isAbsolute, join } from 'node:path'
import { statSync, readdirSync } from 'node:fs'

export const sandbox = ['-p', '(version 1)(allow default)(deny network*)']

function local(path, directory = false) {
  if (!path || !isAbsolute(path) || !(directory ? statSync(path).isDirectory() : statSync(path).isFile()))
    throw new Error('请先指定本机已有的文件或模型目录')
  return path
}

export function recognize(wav, engine = 'whisper', env = process.env) {
  if ((env.DAILY_OFFLINE_ONLY ?? '1') !== '1') throw new Error('本实验仅允许离线识别')
  local(wav)
  let command, modelBytes
  if (engine === 'whisper') {
    const model = local(env.DAILY_WHISPER_MODEL)
    modelBytes = statSync(model).size
    command = ['/opt/homebrew/bin/whisper-cli', '-m', model, '-l', 'zh', '-np', '-nt', '-f', wav]
  } else if (engine === 'qwen3_asr' || engine === 'sensevoice') {
    const model = local(engine === 'qwen3_asr' ? env.DAILY_QWEN_ASR_MODEL : env.DAILY_SENSEVOICE_MODEL, true)
    modelBytes = readdirSync(model).filter(f => f.endsWith('.safetensors'))
      .reduce((sum, f) => sum + statSync(join(model, f)).size, 0)
    if (!modelBytes) throw new Error('请先准备本机语音识别模型')
    command = [local(env.DAILY_MLX_PYTHON), '-B', join(import.meta.dirname, 'mlx_asr.py'), engine, model, wav]
  } else {
    throw new Error('仅支持指定的本机识别器')
  }
  const start = performance.now()
  const child = spawnSync('/usr/bin/time', ['-l', '/usr/bin/sandbox-exec', ...sandbox, ...command], {
    encoding: 'utf8',
    env: {
      HOME: process.env.HOME, PATH: '/usr/bin:/bin:/opt/homebrew/bin', LC_ALL: 'C',
      HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1'
    }
  })
  const elapsedMs = performance.now() - start
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error(engine + ' failed: ' + child.stderr)
  const peak = child.stderr.split('\n').find(line => line.includes('maximum resident set size'))
  const peakRSSBytes = Number.parseInt(peak, 10)
  if (!(peakRSSBytes > 0)) throw new Error('无法取得内存峰值')
  const text = engine === 'whisper' ? child.stdout.trim() : JSON.parse(child.stdout).text.trim()
  if (!text) throw new Error('未识别到语音')
  return { engine, offlineOnly: true, elapsedMs, peakRSSBytes, modelBytes, text }
}
