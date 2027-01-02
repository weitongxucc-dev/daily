import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { Evaluator } from '../src/service/evals.ts'
import { listen } from '../src/server.ts'
import { fixture } from './fixture.ts'

export async function workspace(t: TestContext, evaluate?: Evaluator) {
  const context = fixture(t)
  const server = await listen(context.host, 0, undefined, undefined, evaluate)
  t.after(() => new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  async function call(path: string, data?: unknown, status = 200, method = data ? 'POST' : 'GET') {
    const response = await fetch(origin + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    })
    const text = await response.text()
    assert.equal(response.status, status, path + ' ' + text)
    assert.ok(!text.includes(context.dir))
    assert.doesNotMatch(text, /stderr|API_KEY=|\/Users\/|\/Volumes\/|PRIVATE KEY|\bstack\b/)
    return JSON.parse(text)
  }
  return { ...context, call }
}
