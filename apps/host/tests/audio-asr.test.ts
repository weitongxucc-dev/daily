import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { get } from 'node:http'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { audioFixture, chunk, until } from './audio-fixture.ts'
import { addUtterance, openMeeting, saveSegment } from '../src/service/meeting.ts'
import { openDatabase } from '../src/db/index.ts'

test('probe only accepts read-only track fields, including denied and disconnected devices', async t => {
  const { call, binary, base } = await audioFixture(t)
  const probe = () => call('/audio/preflight')
  const fallback = await probe()
  assert.equal(fallback.mic.permission, 'unknown')
  assert.equal(fallback.system.recording, false)
  assert.match(fallback.userMessage, /无法检查/)
  binary('probe', 'console.error("/private/secret"); process.exitCode = 1')
  assert.deepEqual(await probe(), fallback)
  const mic = { permission: 'denied', deviceAvailable: true, configured: true, recording: false }
  const system = { ...mic, permission: 'authorized', deviceAvailable: false }
  binary('probe', `if (process.argv[2] === '--probe')
    console.log(JSON.stringify(${JSON.stringify({ mic: { ...mic, path: '/private/secret' }, system })}))`)
  assert.deepEqual(await probe(), { mic, system })
  binary('probe', `console.log(JSON.stringify(${JSON.stringify({ mic: { ...mic, recording: true }, system })}))`)
  assert.deepEqual(await probe(), fallback)
  assert.equal((await fetch(base + '/audio/policy', { headers: { Origin: 'https://example.invalid' } })).status, 403)
})

test('policy only tightens, survives settings restore, and blocks recording before launch', async t => {
  const { call, put, service, projectId, other, recorder, path } = await audioFixture(t)
  const target = { projectId }
  const original = service.snapshot(projectId)
  const global = { captureEnabled: false, liveAsrEnabled: false, offlineOnly: true, asrEngine: 'whisper' }
  assert.deepEqual(await put({ scope: 'global', ...global }), global)
  assert.deepEqual(await put({ scope: 'project', projectId, captureEnabled: true, liveAsrEnabled: true,
    offlineOnly: false, asrEngine: 'qwen3_asr' }), { ...global, asrEngine: 'qwen3_asr' })
  assert.deepEqual(await call('/audio/policy?projectId=' + other), global)
  assert.deepEqual(service.snapshot(projectId), original)
  service.configure(target, 'set', { budget: 22 })
  await put({ scope: 'project', projectId, asrEngine: 'sensevoice' })
  assert.equal(service.settings(target).budget, 22)
  service.restore(projectId, original)
  assert.deepEqual(await call('/audio/policy?projectId=' + projectId), { ...global, asrEngine: 'sensevoice' })
  service.configure({}, 'default')
  assert.deepEqual(await call('/audio/policy'), global)
  await put({ scope: 'global', asrEngine: 'cloud' }, 400)
  await put({ scope: 'project', projectId: other, offlineOnly: 0 }, 400)
  await put({ scope: 'global', projectId, captureEnabled: true }, 400)
  recorder()
  const input = { projectId, status: 'recording' }
  assert.equal((await call('/meetings', input, 403)).code, 'CAPTURE_DISABLED')
  const { meetingId } = await call('/meetings', { projectId, note: '手记' })
  await call('/meetings/' + meetingId, input, 403, 'PATCH')
  assert.equal(existsSync(path('pid')), false)
  await put({ scope: 'global', captureEnabled: true, offlineOnly: false })
  await put({ scope: 'project', projectId, captureEnabled: false, offlineOnly: true })
  assert.equal((await call('/audio/policy?projectId=' + projectId)).offlineOnly, true)
  await call('/meetings', input, 403)
})

test('no false starts and no storage for rejected device', async t => {
  const { call, projectId, db } = await audioFixture(t)
  const result = await call('/meetings', { projectId, status: 'recording', capture: true }, 503)
  assert.equal(result.code, 'CAPTURE_FAILED')
  assert.equal(db.prepare('SELECT * FROM meetings').get(), undefined)
})

test('dual-track chunks stay pending without live ASR, broken pipe pauses and fences interim lines', async t => {
  const { db, put, projectId, start, recorder, path, read, call } = await audioFixture(t)
  await put({ scope: 'global', liveAsrEnabled: false })
  recorder("process.on('SIGUSR2', () => process.stdout.end())")
  const { meetingId } = await start()
  addUtterance(db, meetingId, { projectId, text: '未完成', status: 'interim' })
  const pid = Number(read('pid'))
  process.kill(pid, 'SIGUSR2')
  await until(() => db.prepare('SELECT status FROM meetings').get()?.status === 'paused')
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
  assert.equal(db.prepare('SELECT status FROM utterances').get()!.status, 'pending_review')
  const rows = db.prepare('SELECT * FROM audio_segments ORDER BY track').all()
  assert.equal(rows.length, 2)
  for (const [i, track] of (['mic','system'] as const).entries()) {
    assert.equal(rows[i].track, track)
    assert.equal(rows[i].sha256, chunk(track).sha256)
    assert.equal(rows[i].transcription_state, 'pending')
    const response = await call('/meetings/' + meetingId + '/transcribe', { projectId, segmentId: rows[i].segmentId })
    assert.equal(response.transcriptionState, 'pending')
  }
  assert.equal(existsSync(path('seen')), false)
})

test('sidecar checksum mismatch never persists invalid audio', async t => {
  const { db, binary, start } = await audioFixture(t)
  binary('capture', `console.log('{"ready":true}')
    console.log(JSON.stringify(${JSON.stringify({ ...chunk('mic'), sha256: 'bad' })}))
    setInterval(() => {}, 1000)`)
  await start()
  await until(() => db.prepare('SELECT status FROM meetings').get()?.status === 'paused')
  assert.equal(db.prepare('SELECT * FROM audio_segments').get(), undefined)
})

test('graceful stop drains final audio and resume continues after the last timestamp', async t => {
  const { call, put, binary, start, projectId, db } = await audioFixture(t)
  await put({ scope: 'global', liveAsrEnabled: false })
  binary('capture', `
    process.on('SIGTERM', () => {
      process.stdout.write(JSON.stringify(${JSON.stringify(chunk('mic', 0))}) + '\\n', () => process.exit(0))
    })
    console.log('{"ready":true}')
    setInterval(() => {}, 1000)
  `)
  const { meetingId } = await start()
  const patch = (status: string) => call('/meetings/' + meetingId, { projectId, status }, 200, 'PATCH')
  await patch('paused')
  await patch('recording')
  await patch('paused')
  const timestamps = db.prepare('SELECT startMs,endMs FROM audio_segments ORDER BY startMs').all()
  assert.deepEqual(timestamps.map(r => [r.startMs,r.endMs]), [[0,15000],[15000,30000]])
})

test('failure to persist final audio rejects pause and never claims a save', async t => {
  const { call, put, binary, start, projectId, db } = await audioFixture(t)
  await put({ scope: 'global', liveAsrEnabled: false })
  binary('capture', `
    process.on('SIGTERM', () => console.log(JSON.stringify(${JSON.stringify(chunk('mic'))})))
    console.log('{"ready":true}')
    setInterval(() => {}, 1000)
  `)
  const { meetingId } = await start()
  db.exec("CREATE TRIGGER full BEFORE INSERT ON audio_segments BEGIN SELECT RAISE(ABORT,'full'); END")
  await call('/meetings/' + meetingId, { projectId, status: 'paused' }, 503, 'PATCH')
  assert.equal(db.prepare('SELECT status FROM meetings').get()!.status, 'paused')
  assert.equal(db.prepare('SELECT * FROM audio_segments').get(), undefined)
})

for (const action of ['pause','shutdown','disable']) {
  test(action + ' terminates a real SIGTERM-resistant recorder before returning', async t => {
    const { call, put, daemon, start, recorder, read, path, projectId, other } = await audioFixture(t)
    await put({ scope: 'project', projectId, liveAsrEnabled: false })
    recorder()
    const { meetingId } = await start()
    const pid = Number(read('pid'))
    const route = '/meetings/' + meetingId
    await call(route, { projectId: other, status: 'paused' }, 403, 'PATCH')
    assert.equal(process.kill(pid, 0), true)
    if (action === 'pause') await call(route, { projectId, status: 'paused' }, 200, 'PATCH')
    if (action === 'disable') await put({ scope: 'global', captureEnabled: false })
    if (action === 'shutdown') await daemon.close()
    assert.equal(read('term'), 'yes')
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
    await daemon.close()
    const db = openDatabase(path('daily.sqlite'))
    try {
      assert.equal(db.prepare('SELECT status FROM meetings').get()!.status, 'paused')
      assert.equal(db.prepare('SELECT * FROM audio_segments').all().length, 2)
    } finally {
      db.close()
    }
  })
}

test('sidecar auto-transcribes both tracks and publishes scoped, committed SSE identifiers', { timeout: 5000 }, async t => {
  const { db, projectId, base, recorder, start } = await audioFixture(t)
  recorder('setTimeout(() => process.exit(1), 80)')
  const request = get(base + '/events?projectId=' + projectId, { agent: false })
  const [response] = await once(request, 'response')
  const lines = createInterface({ input: response })
  try {
    const { meetingId } = await start()
    let count = 0
    for await (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const event = JSON.parse(line.slice(6))
      assert.equal(event.type, 'meeting.utterance')
      assert.equal(event.meetingId, meetingId)
      assert.equal(event.projectId, projectId)
      assert.equal(event.text, undefined)
      const row = db.prepare('SELECT * FROM utterances JOIN audio_segments USING(segmentId) WHERE utteranceId=?')
        .get(event.utteranceId)!
      assert.equal(row.transcription_state, 'done')
      assert.equal(row.text, '我的声音')
      if (++count === 2) break
    }
    assert.equal(count, 2)
    await until(() => db.prepare('SELECT status FROM meetings').get()?.status === 'paused')
  } finally {
    lines.close()
    request.destroy()
    await once(request, 'close')
  }
})

test('missing local weights fail without launching the recognizer', async t => {
  const { db, put, projectId, path, call } = await audioFixture(t)
  await put({ scope: 'global', asrEngine: 'sensevoice' })
  const id = openMeeting(db, { projectId, status: 'recording' }).meetingId!
  const { segmentId } = saveSegment(db, id, { projectId, ...chunk('mic') })
  await call('/meetings/' + id + '/transcribe', { projectId, segmentId }, 503)
  assert.equal(existsSync(path('seen')), false)
  assert.equal(db.prepare('SELECT transcription_state FROM audio_segments').get()!.transcription_state, 'failed')
})

for (const engine of ['whisper','qwen3_asr','sensevoice']) {
  test(engine + ' verifies WAV, offline flags, isolated scope, timings, cleanup and idempotence', async t => {
    const { db, projectId, other, read, call, put, service, path } = await audioFixture(t)
    const models = await call('/audio/models')
    assert.deepEqual(models, [{ engine: 'whisper', status: 'ready', sizeBytes: 5 },
      { engine: 'qwen3_asr', status: 'ready', sizeBytes: 7 }, { engine: 'sensevoice', status: 'missing', sizeBytes: 0 }])
    await put({ scope: 'project', projectId, asrEngine: engine })
    const track = engine === 'whisper' ? 'mic' : 'system'
    const id = openMeeting(db, { projectId, status: 'recording' }).meetingId!
    const { segmentId } = saveSegment(db, id, { projectId, ...chunk(track) })
    const route = '/meetings/' + id + '/transcribe'
    await call(route, { projectId: other, segmentId }, 403)
    await call(route, { projectId, segmentId, engine: 'remote' }, 400)
    if (engine === 'sensevoice') service.audio.options.models!.sensevoice = path('mlx')
    const result = await call(route, { projectId, segmentId })
    assert.equal(result.transcriptionState, 'done')
    assert.equal(result.utterance.speakerLabel, track === 'mic' ? '我' : '对方')
    assert.equal(result.utterance.text, track === 'mic' ? '我的声音' : '对方说话')
    assert.equal(result.utterance.startMs, 1200)
    assert.equal(result.utterance.endMs, 16200)
    assert.equal(result.utterance.segmentId, segmentId)
    await call(route, { projectId, segmentId })
    assert.equal(db.prepare('SELECT * FROM utterances').all().length, 1)
    const seen = JSON.parse(read('seen'))
    assert.deepEqual(seen.flags, ['1','1','1'])
    assert.equal(seen.mode, 0o600)
    assert.ok(seen.wav.startsWith(tmpdir()) && seen.wav.endsWith('.wav'))
    assert.equal(existsSync(seen.wav), false)
    assert.equal(seen.data, 'sample-' + track)
    assert.equal(seen.args.includes(engine === 'whisper' ? '-m' : engine), true)
  })
}

for (const mode of ['fail','hang','abort','corrupt','rollback']) {
  test(mode + ' preserves stored audio and removes temporary files', async t => {
    const { db, service, call, path, write, read, projectId, daemon } = await audioFixture(t, { timeoutMs: 500 })
    if (mode === 'fail' || mode === 'abort') {
      await call('/audio/policy', { scope: 'global', asrEngine: 'qwen3_asr' }, 200, 'PUT')
    }
    write('mode', mode === 'abort' ? 'hang' : mode)
    const id = openMeeting(db, { projectId, status: 'recording' }).meetingId!
    const segmentId = String(saveSegment(db, id, { projectId, ...chunk('mic') }).segmentId)
    if (mode === 'corrupt') db.prepare('UPDATE audio_segments SET sha256=?').run('0'.repeat(64))
    if (mode === 'rollback') db.exec("CREATE TRIGGER full BEFORE INSERT ON utterances BEGIN SELECT RAISE(ABORT,'full'); END")
    if (mode === 'abort') {
      const job = assert.rejects(service.audio.transcribe(id, { projectId, segmentId }), { code: 'ASR_FAILED' })
      await until(() => existsSync(path('seen')))
      await daemon.close()
      await job
    } else {
      const response = await call('/meetings/' + id + '/transcribe', { projectId, segmentId }, 503)
      assert.equal(response.code, 'ASR_FAILED')
    }
    const saved = openDatabase(path('daily.sqlite'))
    try {
      const row = saved.prepare('SELECT * FROM audio_segments').get()!
      assert.equal(row.transcription_state, 'failed')
      assert.equal(Buffer.from(row.audio as Uint8Array).toString(), 'sample-mic')
      assert.equal(saved.prepare('SELECT * FROM utterances').get(), undefined)
    } finally {
      saved.close()
    }
    if (mode === 'corrupt') assert.equal(existsSync(path('seen')), false)
    else {
      const { wav, pid, mode } = JSON.parse(read('seen'))
      assert.equal(mode, 0o600)
      assert.equal(existsSync(wav), false)
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
    }
  })
}
