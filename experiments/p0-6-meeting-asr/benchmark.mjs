import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { resolve } from 'node:path'
import { openMeeting } from './meeting.mjs'
import { recognize } from './asr.mjs'

const reference = '陈浩和李敏复核报销单，编号 BX-0681。跨部门报销需要加签，今天再拿三笔退单跑一遍，明早反馈结果。'
const terms = ['BX-0681', '陈浩', '李敏', '加签', '退单']
const engines = process.argv.slice(2)
if (!engines.length) engines.push('whisper')

mkdirSync('.build', { recursive: true })
const root = mkdtempSync(resolve('.build', 'bench-'))
const sample = resolve(root, 'speech.aiff')
execFileSync('/usr/bin/say', ['-v', 'Tingting', '-r', '185', '-o', sample, reference])
const pcm = execFileSync('/opt/homebrew/bin/ffmpeg', [
  '-v', 'error', '-i', sample, '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'
])
const meeting = openMeeting(root, 'synthetic')
try {
  const ids = [...meeting.persist('mic', pcm)]
  const segments = meeting.segments()
  console.log({ reference, seconds: pcm.length / 32000, sha256: segments.map(s => s.sha256) })
  for (const engine of engines) {
    const results = segments.map(s => recognize(s.path, engine))
    const text = results.map(r => r.text).join('')
    const elapsedMs = results.reduce((sum, r) => sum + r.elapsedMs, 0)
    console.log(JSON.stringify({
      engine, offlineOnly: results.every(r => r.offlineOnly), segments: ids.length,
      elapsedMs, rtf: elapsedMs / (pcm.length / 32),
      peakRSSBytes: Math.max(...results.map(r => r.peakRSSBytes)),
      modelBytes: results[0].modelBytes, text, hits: terms.filter(term => text.includes(term))
    }))
  }
} finally {
  meeting.close()
}
