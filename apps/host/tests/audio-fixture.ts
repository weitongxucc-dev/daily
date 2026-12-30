import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { TestContext } from 'node:test'
import { startHostDaemon } from '../src/daemon.ts'
import type { AudioOptions } from '../src/audio/capture.ts'

export function chunk(track: 'mic' | 'system', startMs = 1200) {
  const body = Buffer.from('sample-' + track)
  return { track, startMs, endMs: startMs + 15000, audioBase64: body.toString('base64'),
    sha256: createHash('sha256').update(body).digest('hex') }
}

export async function until(condition: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (condition()) return
    await delay(10)
  }
  assert.fail('expected state did not arrive')
}

export async function audioFixture(t: TestContext, options: AudioOptions = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'daily-audio-'))
  const path = (file: string) => join(dir, file)
  const read = (file: string) => readFileSync(path(file), 'utf8')
  const write = (file: string, data: string) => writeFileSync(path(file), data)
  const binary = (file: string, code: string) => writeFileSync(path(file),
    '#!' + process.execPath + '\nconst fs = require("node:fs"), root = __dirname + "/";\n' + code, { mode: 0o700 })
  mkdirSync(path('mlx'))
  write('mlx/local.safetensors', 'weights')
  write('model.bin', 'model')
  const asr = `
    const wav = process.argv.at(-1)
    const flags = ['HF_HUB_OFFLINE','TRANSFORMERS_OFFLINE','HF_HUB_DISABLE_TELEMETRY'].map(k => process.env[k])
    const info = { wav, mode: fs.statSync(wav).mode & 511, data: fs.readFileSync(wav).toString(),
      flags, args: process.argv.slice(2), pid: process.pid }
    fs.appendFileSync(root+'seen', JSON.stringify(info)+'\\n')
    const action = fs.readFileSync(root+'mode','utf8')
    if (action === 'hang') {
      process.on('SIGTERM', () => {})
      setInterval(() => {}, 1000)
    } else if (action === 'fail') {
      process.stderr.write('/private/secret ' + 'x'.repeat(50000))
      process.exitCode = 2
    } else if (process.argv.includes('-B')) console.log(JSON.stringify({text:'对方说话'}))
    else console.log('我的声音')
  `
  binary('whisper', asr)
  binary('python', asr)
  write('mode', 'ok')
  const daemon = await startHostDaemon({ dataDir: dir, audio: {
    sandbox: false, killGraceMs: 80, probeBinary: path('probe'), captureBinary: path('capture'),
    whisper: path('whisper'), python: path('python'),
    models: { whisper: path('model.bin'), qwen3_asr: path('mlx'), sensevoice: path('missing') }, ...options
  } })
  t.after(async () => {
    try {
      await daemon.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  const { service, server } = daemon
  const projectId = service.createProject('语音甲').projectId
  const other = service.createProject('语音乙').projectId
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port
  async function call(route: string, data?: unknown, status = 200, method = data ? 'POST' : 'GET') {
    const res = await fetch(base + route, { method, body: JSON.stringify(data),
      headers: { 'content-type': 'application/json' } })
    const value = await res.text()
    assert.ok(!value.includes(dir) && !value.includes('/private/secret') && !value.includes('Error:'))
    assert.equal(res.status, status, value)
    return JSON.parse(value)
  }
  const put = (data: object, status = 200) => call('/audio/policy', data, status, 'PUT')
  const start = () => call('/meetings', { projectId, status: 'recording' })
  function recorder(extra = '') {
    binary('capture', `
      if (process.argv[2] !== '--capture') process.exit(2)
      process.on('SIGTERM', () => fs.writeFileSync(root+'term', 'yes'))
      fs.writeFileSync(root+'pid', String(process.pid))
      console.log('{"ready":true}')
      const rows = ${JSON.stringify([chunk('mic'),chunk('system')])}
      for (const row of rows) {
        const line = JSON.stringify(row)
        process.stdout.write(line.slice(0,12))
        console.log(line.slice(12))
      }
      setInterval(() => {}, 1000)
      ${extra}
    `)
  }
  return { dir, path, read, write, binary, daemon, service, db: service.db, projectId, other,
    base, call, put, start, recorder }
}
