import { runChild } from '../harness/process.ts'
import { check } from '../errors.ts'

export const localEnv = {
  HOME: process.env.HOME, PATH: '/usr/bin:/bin:/opt/homebrew/bin', LC_ALL: 'C',
  HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1'
}

export async function output(executable: string, args: string[], timeoutMs: number, signal: AbortSignal) {
  let result = ''
  await runChild(signal, {
    executable, args, timeoutMs, cwd: '/', env: localEnv, rpc: false, input: '',
    onLine(line) {
      check(result.length + line.length < 65536)
      result += line + '\n'
      return false
    }
  })
  return result.trim()
}

function track(value: any) {
  const { permission, deviceAvailable, configured, recording } = value
  check(['authorized','notDetermined','restricted','denied','unknown','notGranted'].includes(permission))
  check(typeof deviceAvailable === 'boolean' && typeof configured === 'boolean' && recording === false)
  return { permission, deviceAvailable, configured, recording }
}

export async function probeAudio(binary = process.env.DAILY_AUDIO_PROBE, signal = new AbortController().signal) {
  try {
    check(binary)
    const data = JSON.parse(await output(binary, ['--probe'], 5000, signal))
    return { mic: track(data.mic), system: track(data.system) }
  } catch {
    const unknown = { permission: 'unknown', deviceAvailable: false, configured: false, recording: false }
    return { mic: unknown, system: unknown, userMessage: '暂时无法检查录音设备，请检查本机录音设置。' }
  }
}
