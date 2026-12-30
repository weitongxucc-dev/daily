import assert from 'node:assert/strict'
import { channel } from './reminder.mjs'
import { test } from 'node:test'

const send = () => true
test('AC1 normal channel', () => {
  assert.equal(channel().notify('order', 'RET-01', send).sent, true)
})
test('AC2 replay', () => {
  const app = channel()
  const first = app.notify('order', 'RET-01', send)
  assert.equal(app.notify('order', 'RET-01', () => assert.fail('duplicate')), first)
})
test('AC3 recovery', () => {
  let calls = 0
  const entry = channel().notify('order', 'RET-01', () => ++calls === 3)
  assert.equal(entry.sent, true)
  assert.equal(entry.failures, 2)
})
test('AC3 exhausted', () => {
  const entry = channel().notify('order', 'RET-01', () => false)
  assert.equal(entry.sent, false)
  assert.equal(entry.failures, 3)
})
test('AC4 unauthorized', () => {
  const app = channel()
  const entry = app.notify('order', 'RET-01', () => false)
  assert.equal(app.resend(entry, false, send), false)
  assert.equal(entry.sent, false)
})
test('AC4 single resend', () => {
  const app = channel()
  const entry = app.notify('order', 'RET-01', () => false)
  assert.equal(app.resend(entry, true, send), true)
  assert.equal(entry.failures, 3)
  assert.equal(app.resend(entry, true, send), false)
})
if (process.env.RECHECK === '1') {
  test('AC2 RET-02', () => {
    const app = channel()
    const receipts = []
    for (const id of ['RET-01', 'RET-01', 'RET-02']) {
      app.notify('order', id, () => { receipts.push(id); return true })
    }
    assert.deepEqual(receipts, ['RET-01', 'RET-02'])
  })
}
