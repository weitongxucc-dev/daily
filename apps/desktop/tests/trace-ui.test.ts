import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright-core'
import { HostSupervisor } from '../electron/host-supervisor.ts'
import { events, requestHost, type TraceData } from '../electron/transport.ts'
import { appendStep } from '../../host/src/service/traces.ts'
import { serve } from './loopback.ts'

test('execution trace from a real local run', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-trace-'))
  const host = new HostSupervisor(join(dir, 'host'))
  const errors: string[] = []
  const clean: (() => Promise<unknown> | void)[] = [() => host.stop()]
  t.after(async () => {
    try { for (const close of clean) await close() }
    finally { rmSync(dir, {recursive:true, force:true}) }
    assert.deepEqual(errors, [])
  })
  const url = await host.start()
  const server = await serve(host)
  clean.unshift(() => server.stop())
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    channel:'chrome', headless:true, viewport:{width:1680,height:800}, colorScheme:'light',
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
  })
  clean.unshift(() => context.close())
  const page = context.pages()[0]
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => errors.push(e.message))
  await context.route('**/*', route => new URL(route.request().url()).origin === server.url
    ? route.continue() : route.abort())
  const button = (name: string) => page.getByRole('button', {name, exact:true})
  const summary = button('切换时间轴')
  const detail = page.getByRole('region', {name:'步骤详情'})
  const list = page.locator('.trace-list')
  const steps = list.locator('.trace-event')
  const search = page.getByPlaceholder('搜索步骤…')
  const separator = page.getByRole('separator', {name:'调整步骤详情宽度'})
  const title = '核对报销进度'
  const post = <T>(path: string, body: object) => requestHost(url, path, 'POST', body) as Promise<T>
  const {projectId} = await post<{projectId:string}>('/projects', {name:'轨迹联调'})
  await requestHost(url, '/bots', 'PATCH', {botId:'fdeer', projectId, member:true})
  const {itemId} = await post<{itemId:string}>('/work-items', {projectId, title, executorMode:'single_bot', botId:'fdeer'})
  const stream = events(url, AbortSignal.timeout(10000))
  assert.equal((await stream.next()).value, 'connected')
  const {runId} = await post<{runId:string}>('/work-items/' + itemId + '/runs', {projectId})
  for await (const type of stream) if (type === 'run.completed') break
  const read = () => requestHost(url, '/traces/' + runId + '?projectId=' + projectId) as Promise<TraceData>
  const original = await read()
  const first = original.spans[0]
  assert.equal(original.run.status, 'completed')
  assert.equal(first.detail.tabs[0].content, title)
  assert.equal(first.title, '工作要求')
  const open = async (empty = false) => {
    await page.goto(server.url)
    await button('轨迹联调').click()
    await button('看板').click()
    await button(title).click()
    await page.locator('.card').getByRole('button', {name:'轨迹'}).click()
    if (empty) await page.getByText('本次任务还没有执行记录。').waitFor()
    else await summary.waitFor()
  }

  await t.test('empty guidance, actual summary, counts, filtering and no guessed link', async () => {
    await page.goto(server.url)
    await button('右侧工作区').click()
    await button('轨迹').click()
    await page.getByText('从看板打开已启动的任务，查看执行轨迹。').waitFor()
    assert.equal(await steps.count(), 0)
    await open()
    assert.equal(await steps.count(), original.spans.length)
    assert.match(await summary.innerText(), /1 轮 · 2 步 · 用时 [\d.]+ 秒/)
    await summary.click()
    assert.equal(await page.locator('.trace-track').count(), 0)
    await summary.click()
    await button('收起所有轮次').click()
    assert.equal(await steps.count(), 0)
    await button('展开所有轮次').click()
    await button('助手 1').click()
    assert.equal(await steps.count(), 1)
    assert.ok(await button('定位工作要求').isDisabled())
    await search.fill(title)
    await button('助手 0').waitFor()
    await button('清除筛选').click()
    assert.equal(await search.inputValue(), '')
    await button('全部 2').waitFor()
    await button('定位工作要求').click()
    await detail.getByText(title).waitFor()
    await button('在对话中查看').click()
    await detail.getByText(/找不到原消息/).waitFor()
    assert.ok(await page.locator('.boardPage').isVisible())
    await button('收起详情').click()
  })

  // The default adapter emits one round and one tab. Exercise other legal persisted
  // shapes in the isolated test database, without intercepting renderer responses.
  const db = new DatabaseSync(join(dir, 'host', 'daily.sqlite'))
  clean.unshift(() => db.close())
  const start = original.run.startMs
  const writeDetail = (value: object) => db.prepare('UPDATE trace_spans SET detail=? WHERE id=?')
    .run(JSON.stringify(value), first.id)
  await t.test('nested trace-only projection excludes sensitive and unexpected fields', async () => {
    writeDetail({...first.detail, env:'private', metadata:[
      {label:'凭据', value:'token=abc123', title:'private'}, {label:'/Users/demo/file', value:'核对样本'},
      {label:'提示', value:'API 500'}
    ], tabs:[...first.detail.tabs, {key:'stderr', label:'依据', content:'C:\\Users\\demo', format:'text', text:'private'}]})
    for (const adapter of ['claude','codex','pi','opencode','scripted','unknown-adapter']) {
      db.prepare('UPDATE runs SET adapter=? WHERE runId=?').run(adapter, runId)
      const result = await read()
      assert.deepEqual(result.run, {runId, status:'completed', startMs:start, endMs:original.run.endMs,
        adapter:adapter === 'unknown-adapter' ? 'other' : adapter})
      const hidden = '已隐藏敏感内容'
      assert.deepEqual(result.spans[0], {...first, detail:{id:first.id, metadata:[
        {label:'凭据', value:hidden}, {label:hidden, value:'核对样本'}, {label:'提示', value:hidden}
      ], tabs:[...first.detail.tabs, {key:hidden, label:'依据', content:hidden, format:'text'}]}})
      assert.doesNotMatch(JSON.stringify(result), /private|stderr|Users|abc123|settings|artifacts|fencing/)
    }
  })

  const tail = '最后一条核对依据'
  writeDetail({...first.detail, tabs:[...first.detail.tabs, {key:'evidence', label:'依据', format:'text',
    content:'记录'.repeat(10000) + tail}]})
  db.prepare('UPDATE runs SET endMs=startMs WHERE runId=?').run(runId)
  db.prepare('UPDATE trace_spans SET startMs=?, endMs=? WHERE runId=?').run(start, start, runId)
  await t.test('zero duration, split controls, keyboard navigation and full clipboard', async () => {
    await open()
    await page.getByText('本机执行').waitFor()
    assert.match(await summary.innerText(), /用时 0 秒/)
    const mark = button('定位工作要求')
    assert.ok((await mark.boundingBox())!.width >= 5)
    await mark.click()
    await separator.waitFor()
    const width = async () => (await list.boundingBox())!.width
    const before = await width()
    assert.ok(Math.abs(before / (before + (await detail.boundingBox())!.width) - .55) < .01)
    const rect = (await separator.boundingBox())!
    await page.mouse.move(rect.x + rect.width / 2, rect.y + 24)
    await page.mouse.down()
    await page.mouse.move(rect.x - 45, rect.y + 24, {steps:5})
    await page.mouse.up()
    assert.ok(await width() < before - 25)
    await button('下一步').click()
    await detail.getByText('第 2 步').waitFor()
    await button('上一步').click()
    await detail.getByText('第 1 步').waitFor()
    await search.press('ArrowDown')
    assert.ok(await detail.getByText('第 1 步').isVisible())
    await mark.press('ArrowDown')
    await detail.getByText('第 2 步').waitFor()
    await page.keyboard.press('ArrowUp')
    await detail.getByText('第 1 步').waitFor()
    assert.equal(await detail.getByText('+0.00 秒').count(), 2)
    await page.getByRole('tab', {name:'依据'}).click()
    await page.keyboard.press('ArrowDown')
    await button('查看完整正文').waitFor()
    assert.ok(!(await detail.innerText()).includes(tail))
    await context.grantPermissions(['clipboard-read','clipboard-write'], {origin:server.url})
    await button('复制记录').click()
    await button('已复制').waitFor()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    assert.ok(copied.includes(title) && copied.endsWith(tail))
    await button('查看完整正文').click()
    assert.ok((await detail.innerText()).includes(tail))
    // A click can authorize sanitized writes even without a permission grant.
    await page.route(server.url + '/', async route => {
      const response = await route.fetch()
      await route.fulfill({response, headers:{...response.headers(), 'permissions-policy':'clipboard-write=()'}})
    }, {times:1})
    await open()
    await mark.click()
    await page.getByRole('tab', {name:'依据'}).click()
    await button('查看完整正文').click()
    await detail.evaluate(el => { el.scrollTop = el.scrollHeight })
    await button('复制记录').click()
    const warning = detail.getByText('剪贴板不可用，请选择正文复制。')
    await warning.waitFor()
    assert.ok((await warning.boundingBox())!.y < (await detail.boundingBox())!.y + 100)
    await page.setViewportSize({width:1100,height:750})
    await separator.waitFor({state:'detached'})
    assert.ok(await detail.isVisible())
    assert.equal(await list.count(), 0)
    await page.keyboard.press('Escape')
    await list.waitFor()
    await page.setViewportSize({width:1680,height:800})
  })

  await t.test('layered Escape keeps search, folded rounds and list offset', async () => {
    for (let i = 0; i < 32; i++) {
      const {stepId} = appendStep(db, projectId, runId, 'peer', '复核第' + (i + 1) + '笔', '确认票据')
      db.prepare('UPDATE trace_spans SET roundIndex=?,startMs=?,endMs=? WHERE stepId=?')
        .run(i < 2 ? 2 : 3, start + i * 1000, start + (i + 1) * 1000, stepId)
    }
    db.prepare('UPDATE runs SET endMs=? WHERE runId=?').run(start + 32000, runId)
    await open()
    await page.getByTitle('深色模式').click()
    assert.match(await summary.innerText(), /3 轮 · 34 步 · 用时 32 秒/)
    await search.fill('确认票据')
    await button('协作 32').click()
    const round = list.getByRole('button', {name:/第 2 轮/})
    await round.click()
    assert.equal(await steps.count(), 30)
    await steps.nth(19).click()
    await separator.waitFor()
    await detail.getByText('复核第22笔', {exact:true}).first().waitFor()
    await page.keyboard.press('ArrowDown')
    await detail.getByRole('heading', {name:'复核第23笔'}).waitFor()
    const offset = await list.evaluate(el => el.scrollTop)
    assert.ok(offset > 0)
    await page.keyboard.press('Escape')
    await detail.waitFor({state:'detached'})
    assert.equal(await list.evaluate(el => el.scrollTop), offset)
    assert.equal(await search.inputValue(), '确认票据')
    assert.equal(await round.getAttribute('aria-expanded'), 'false')
    assert.equal(await button('协作 32').getAttribute('aria-pressed'), 'true')
    await page.keyboard.press('Escape')
    await page.locator('.dock').waitFor({state:'detached'})
  })

  await t.test('only a matching project message is focused, even with duplicate text', async () => {
    const chat = await post<{conversationId:string, messages:{messageId:string}[]}>('/conversations',
      {scope:'project', projectId, message:title})
    await post('/conversations/' + chat.conversationId + '/messages', {projectId, content:title})
    db.prepare('UPDATE conversation_messages SET messageId=? WHERE messageId=?')
      .run(first.messageId, chat.messages[0].messageId)
    await open()
    await button('定位工作要求').click()
    await button('在对话中查看').click()
    await page.locator('article.chat-msg:focus').waitFor()
    assert.equal(await page.locator('article.chat-msg:focus').getAttribute('id'), first.messageId)
    assert.equal(await page.locator('.chat-body').filter({hasText:title}).count(), 2)
  })

  await t.test('arrow keys stay with the focused message or sidebar and Escape stays layered', async () => {
    await open()
    await button('定位工作要求').click()
    await button('在对话中查看').click()
    await page.locator('article.chat-msg:focus').waitFor()
    await page.keyboard.press('ArrowDown')
    assert.ok(await detail.getByText('第 1 步').isVisible())
    await button('快捷会议').press('ArrowDown')
    assert.ok(await detail.getByText('第 1 步').isVisible())
    await page.locator('article.chat-msg').first().press('Escape')
    await detail.waitFor({state:'detached'})
    assert.ok(await list.isVisible())
    await page.keyboard.press('Escape')
    await page.locator('.dock').waitFor({state:'detached'})
  })

  await t.test('a second linked chat can finish loading after a transient discussion alert', async () => {
    await open()
    await button('定位工作要求').click()
    await button('在对话中查看').click()
    await page.locator('article.chat-msg:focus').waitFor()
    // The discussion still has the previous list when a second chat arrives.
    const other = await post<{conversationId:string, messages:{messageId:string}[]}>('/conversations',
      {scope:'project', projectId, message:'另一段讨论'})
    const second = original.spans[1]
    db.prepare('UPDATE conversation_messages SET messageId=? WHERE messageId=?')
      .run(second.messageId, other.messages[0].messageId)
    await button('下一步').click()
    await button('在对话中查看').click()
    await page.locator('main [role=alert]').getByText('重新加载').click()
    await page.locator('article.chat-msg:focus').waitFor()
    assert.equal(await page.getByLabel('切换讨论').inputValue(), other.conversationId)
    assert.equal(await page.locator('article.chat-msg:focus').getAttribute('id'), second.messageId)
    assert.equal(await detail.getByText(/找不到原消息/).count(), 0)
  })

  await t.test('a discussion that never mounts releases the jump button after the deadline', async () => {
    await open()
    await button('定位工作要求').click()
    await page.route(server.url + '/api/bots?projectId=' + projectId, route => route.abort(), {times:1})
    const jump = button('在对话中查看')
    await jump.click()
    await page.locator('main [role=alert]').getByText('重新加载').waitFor()
    assert.ok(await jump.isDisabled())
    await detail.getByText('找不到原消息。这个步骤没有可查看的关联对话。').waitFor()
    assert.ok(await jump.isEnabled())
    await page.locator('main [role=alert]').getByText('重新加载').click()
    await jump.click()
    await page.locator('article.chat-msg:focus').waitFor()
    assert.equal(await detail.getByText(/找不到原消息/).count(), 0)
  })

  await t.test('a selected run without records has no invented steps', async () => {
    db.prepare('DELETE FROM trace_spans WHERE runId=?').run(runId)
    await open(true)
    assert.equal(await steps.count(), 0)
    assert.equal(await summary.count(), 0)
  })
})
