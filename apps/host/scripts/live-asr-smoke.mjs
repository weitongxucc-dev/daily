// node --experimental-strip-types scripts/live-asr-smoke.mjs --probe | --benchmark <engine> <wav>
import { resolve } from 'node:path'

if (process.env.DAILY_LIVE_ASR_SMOKE !== '1') {
  console.log('已跳过本机语音识别检查。')
} else {
  try {
    const args = process.argv.slice(2)
    if (args[0] === '--probe' && args.length === 1) {
      const { probeAudio } = await import('../src/audio/probe.ts')
      const result = await probeAudio(process.env.DAILY_AUDIO_PROBE ?? resolve(import.meta.dirname, '../.build/probe'))
      console.log(JSON.stringify(result))
      if (result.userMessage) process.exitCode = 1
    } else {
      const { recognize } = await import('../src/audio/asr.ts')
      const [engine, wav] = args[0] === '--benchmark' ? args.slice(1) : args
      if (args.length !== (args[0] === '--benchmark' ? 3 : 2)) throw new Error('参数不完整')
      const start = performance.now()
      const text = await recognize(resolve(wav), engine, { sandbox: true })
      const durationMs = Math.round(performance.now() - start)
      console.log(JSON.stringify({ engine, characters: [...text].length, durationMs }))
    }
  } catch {
    console.error('本机语音识别检查未通过。')
    process.exitCode = 1
  }
}
