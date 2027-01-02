import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { HostSupervisor } from '../electron/host-supervisor.ts'
import { projectResponse } from '../electron/transport.ts'
import { serve } from './loopback.ts'

test('business prose, ratios and web routes survive projection', () => {
  const plain = ['cookie: 需要用户同意', '比例 a:/b 待定', '建议/dev/ops 分组',
    'https://example.com/docs/Users/guide', 'GET /api/orders', 'token: 尚未设置']
  assert.deepEqual(projectResponse(plain), plain)
})

test('encoded paths, sessions and credential formats never reach the renderer', () => {
  const cases = ['session_id=abc123', '/Users%2Falice%2Fkey', '/Users%2falice%2fkey', '/etc/passwd',
    'C:\\Users\\a', 'C:/Users/me/a', 'd:/dept/files', '\\\\server\\share\\a', 'token=abc123def',
    'token=abc123', 'cookie=sid_123456', 'passwd=xyz123', 'api_key=sk_test_123', 'authorization: Bearer xyz12345',
    'ghp_example', 'sk-example', 'AKIAEXAMPLE', 'xoxb-example', 'eyJheader.eyJpayload.signature',
    '-----BEGIN PRIVATE KEY-----\nexample\n-----END PRIVATE KEY-----']
  assert.deepEqual(projectResponse(cases), cases.map(() => '已隐藏敏感内容'))
})

test('built chat renderer against a temporary host', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-chat-fix1-'))
  const host = new HostSupervisor(join(dir, 'host'))
  const errors: string[] = []
  const clean: (() => Promise<unknown>)[] = [() => host.stop()]
  t.after(async () => {
    try { for (const close of clean) await close() }
    finally { rmSync(dir, {recursive:true, force:true}) }
    assert.deepEqual(errors, [])
  })
  const url = await host.start()
  const server = await serve(host)
  clean.unshift(() => server.stop())
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    channel:'chrome', headless:true, viewport:{width:1280,height:800},
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
  })
  clean.unshift(() => context.close())
  const page = context.pages()[0]
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/*', route => new URL(route.request().url()).origin === server.url
    ? route.continue() : route.abort())
  async function write(path: string, body: object, method = 'POST') {
    const response = await fetch(url + path, {method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)})
    assert.equal(response.status, 200, path)
    return response.json()
  }
  const button = (name: string) => page.getByRole('button',{name,exact:true})
  const input = page.locator('.composer textarea')
  const scroll = page.locator('.chat-scroll')
  const latest = button('回到最新')
  const free = await write('/conversations', {scope:'free',message:'回读测试'})
  const path = '/conversations/' + free.conversationId + '/messages'
  await write(path, {projectId:null, botId:'fdeer', content:'逐条核对记录。\n'.repeat(80)})
  await page.goto(server.url)
  await button('回读测试').click()
  await page.locator('.chat-body').nth(1).waitFor()
  async function readTop() {
    await scroll.evaluate(el => { el.scrollTop = 0 })
    await latest.waitFor()
    assert.equal(await scroll.evaluate(el => el.scrollTop),0)
  }

  await t.test('return control stays outside all message rectangles at wide and narrow widths', async () => {
    await readTop()
    for (const width of [1280, 900, 660]) {
      await page.setViewportSize({width,height:800})
      const overlaps = await latest.evaluate(button => {
        const a = button.getBoundingClientRect()
        return Array.from(document.querySelectorAll('.chat-body')).some(el => {
          const b = el.getBoundingClientRect()
          return b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top
        })
      })
      assert.equal(overlaps, false, 'viewport width ' + width)
    }
  })

  await t.test('failed sends stay put, acknowledged own sends return to the latest message', async () => {
    await page.setViewportSize({width:1280,height:800})
    await readTop()
    await input.fill('位置 /tmp/测试')
    await input.press('Enter')
    await page.locator('.composer-wrap [role=alert]').waitFor()
    assert.equal(await scroll.evaluate(el => el.scrollTop),0)
    await input.fill('我刚发送的消息')
    await input.press('Enter')
    const newest = page.locator('.chat-body', {hasText:'我刚发送的消息'})
    await newest.waitFor()
    const newestVisible = await newest.evaluate(el => {
      const a = el.getBoundingClientRect()
      const b = el.closest('.chat-scroll')!.getBoundingClientRect()
      return a.top >= b.top && a.bottom <= b.bottom && a.bottom <= innerHeight
    })
    assert.equal(newestVisible,true)
    assert.equal(await latest.count(),0)
  })

  await t.test('literal email and URL never open candidates, Chinese-adjacent triggers do', async () => {
    const menu = page.getByRole('listbox')
    for (const literal of ['user@example.com','https://example.com/a']) {
      await input.fill('')
      for (const char of literal) {
        await input.pressSequentially(char)
        assert.equal(await menu.count(),0)
      }
    }
    for (const trigger of ['请@','试试/']) {
      await input.fill(trigger.slice(0,-1))
      await input.pressSequentially(trigger.at(-1)!)
      assert.equal(await menu.count(),1)
      await input.press('Escape')
      assert.equal(await input.inputValue(),trigger)
    }
    await input.fill('')
  })

  await t.test('hover titles show the original time down to seconds', async () => {
    const message = page.locator('.chat-msg').first()
    await message.hover()
    const time = message.locator('time')
    assert.match(await time.getAttribute('title') ?? '', /\d{2}:\d{2}:\d{2}/)
    assert.equal(await time.getAttribute('datetime'),new Date(free.messages[0].createdAt).toISOString())
  })

  await t.test('a failed poll leaves the same mounted stream, selection and offset', async () => {
    await readTop()
    const old = await scroll.elementHandle()
    await page.locator('.chat-body').first().evaluate(el => window.getSelection()!.selectAllChildren(el))
    const endpoint = server.url + '/api/conversations'
    const failed = page.waitForResponse(r => r.url() === endpoint && r.status() === 503)
    await page.route(endpoint, route => route.fulfill({status:503,json:{userMessage:'暂时无法读取。'}}), {times:1})
    await (await failed).finished()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.equal(await old.evaluate(el => el.isConnected),true)
    assert.equal(await page.evaluate(() => window.getSelection()?.toString()),'回读测试')
    assert.equal(await scroll.evaluate(el => el.scrollTop),0)
  })

  await t.test('a resolved review without a rationale has no empty separator', async () => {
    const {projectId} = await write('/projects',{name:'分歧核对'})
    await write('/bots',{botId:'zhiwei',active:true},'PATCH')
    for (const botId of ['zhiwei','fdeer']) await write('/bots',{projectId,botId,member:true},'PATCH')
    const chat = await write('/conversations',{scope:'project',projectId,message:'核对原稿'})
    const discussion = '/conversations/' + chat.conversationId
    const review = await write(discussion + '/blind-review',{projectId,reviewerBotId:'zhiwei',
      version:chat.version,factRev:chat.factRev,verdict:'counter_evidence'})
    const dissent = review.dissents[0]
    assert.equal(dissent.rationale,null)
    await write(discussion + '/dissents/' + dissent.dissentId + '/resolve',
      {projectId,actor:'human',resolution:'adopt_dissent',note:'重新核验'})
    await page.reload()
    await button('分歧核对').click()
    await button('讨论').click()
    await page.locator('.review summary').click()
    const text = await page.locator('.review p',{hasText:'重新核验'}).innerText()
    assert.doesNotMatch(text,/·\s*·/)
    assert.ok(text.includes('存在反证 · 采纳异议 · 重新核验'))
  })
})
