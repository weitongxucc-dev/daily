import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'

const dir = mkdtempSync(join(tmpdir(), 'daily-electron-'))
const server = createServer((_req, res) => res.end('local project page'))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
assert.ok(address && typeof address === 'object')
const origin = 'http://127.0.0.1:' + address.port
const app = await _electron.launch({
  args: ['.', '--user-data-dir=' + join(dir, 'profile'), '--disable-background-networking'],
  env: { ...process.env, DAILY_DATA_DIR: join(dir, 'host') }, timeout: 15000
})
let pid: number | undefined
try {
  const page = await app.firstWindow({timeout: 10000})
  page.setDefaultTimeout(6000)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.getByText('今天没有待你确认的事').waitFor()
  assert.equal(page.url(), 'daily://app/')
  pid = JSON.parse(readFileSync(join(dir, 'host/host.lock'), 'utf8')).pid
  assert.ok(pid)
  assert.deepEqual(await page.evaluate(() => [
    Object.isFrozen(window.daily), typeof window.require, typeof window.process
  ]), [true, 'undefined', 'undefined'])
  // Change policy behind the open meeting to exercise a real host rejection through IPC.
  await page.getByRole('button', {name:'快捷会议', exact:true}).click()
  const start = page.getByRole('button', {name:'开始录音'})
  await page.locator('button.primary:enabled').filter({hasText:'开始录音'}).waitFor()
  const policy = await page.evaluate(() => window.daily!.request('/audio/policy', 'PUT',
    {scope:'global', captureEnabled:false})) as {captureEnabled:boolean}
  assert.equal(policy.captureEnabled, false)
  await start.click()
  assert.equal(await page.getByRole('alert').innerText(), '录音已关闭，仍可使用手记。')
  assert.deepEqual(await page.evaluate(() => window.daily!.request('/meetings')), [])
  const open = async (name: string) => {
    await page.getByRole('button', {name: '新建项目', exact: true}).click()
    await page.getByPlaceholder('项目名称').fill(name)
    await page.getByPlaceholder('项目名称').press('Enter')
    await page.getByRole('button', {name, exact:true}).waitFor()
    await page.getByPlaceholder('输入完整网页地址').fill(origin)
    const response = once(server, 'request')
    await page.getByRole('button', {name:'打开', exact:true}).click()
    await Promise.race([response, sleep(4000, undefined, {ref:false}).then(() => { throw new Error('No navigation') })])
  }
  await page.getByRole('button', { name: '右侧工作区' }).click()
  await page.getByRole('button', { name: '浏览器' }).click()
  await open('项目甲')
  await app.evaluate(async ({BrowserWindow}, url) => {
    const view = BrowserWindow.getAllWindows()[0].contentView.children[0] as Electron.WebContentsView
    await view.webContents.session.cookies.set({ url, name: 'isolation', value: 'one' })
  }, origin)
  await open('项目乙')
  assert.equal(await app.evaluate(async ({BrowserWindow}, url) => {
    const view = BrowserWindow.getAllWindows()[0].contentView.children[0] as Electron.WebContentsView
    return (await view.webContents.session.cookies.get({ url, name: 'isolation' })).length
  }, origin), 0)
  assert.deepEqual(errors, [])
  if (process.platform === 'darwin') {
    await page.close()
    process.kill(pid, 0)
  }
} finally {
  await app.close()
  server.close()
  rmSync(dir, {recursive: true, force: true})
}
assert.throws(() => process.kill(pid!, 0), {code: 'ESRCH'})
console.log('Electron bridge, project web sessions and host lifetime passed')
