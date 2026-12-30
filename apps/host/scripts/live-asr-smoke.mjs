// node --experimental-strip-types scripts/live-asr-smoke.mjs <engine> <absolute-local-wav>
if (process.env.DAILY_LIVE_ASR_SMOKE !== '1') {
  console.log('已跳过本机语音识别检查。')
} else {
  try {
    const { recognize } = await import('../src/audio/asr.ts')
    const [, , engine, wav] = process.argv
    const text = await recognize(wav, engine, { sandbox: true })
    console.log(JSON.stringify({ engine, characters: text.length }))
  } catch {
    console.error('本机语音识别检查未通过。')
    process.exitCode = 1
  }
}
