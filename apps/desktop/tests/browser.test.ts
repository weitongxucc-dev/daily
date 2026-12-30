import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { HostSupervisor } from '../electron/host-supervisor.ts'
import { requestHost } from '../electron/transport.ts'
import { serve } from './loopback.ts'

test('built renderer, real loopback, persistent projects and live updates', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-smoke-'))
  const host = new HostSupervisor(join(dir, 'host'))
  t.after(async () => { await host.stop(); rmSync(dir, { recursive: true, force: true }) })
  const url = await host.start()
  const server = await serve(host)
  const errors: string[] = []
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    channel: 'chrome', headless: true, colorScheme: 'light', viewport: { width: 1280, height: 800 },
    args: ['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
  })
  try {
    const page = context.pages()[0]
    page.setDefaultTimeout(5000)
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === server.url) return route.continue()
      errors.push('unexpected external request')
      return route.abort()
    })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const input = (name: string) => page.getByPlaceholder(name, { exact: true })
    const submit = async (name: string, value: string) => {
      await input(name).fill(value)
      await input(name).press('Enter')
    }
    async function inspect(name: string) {
      assert.doesNotMatch(await page.locator('body').innerText(),
        /stderr|stdout|exit code|worktree|traceback|API \d|HTTP \d|unknown|pending_review|scripted|[a-f\d]{8}-[a-f\d]{4}-/i)
      assert.deepEqual(errors, [])
      if (process.env.DAILY_SCREENSHOTS) await page.screenshot({path: 'dist/' + name + '.png'})
    }
    await page.goto(server.url)
    await page.getByText('今天没有待你确认的事').waitFor()
    await inspect('home')
    await button('新建项目').click()
    await submit('项目名称', '联调项目')
    await input('添加项目事实').waitFor()
    await page.reload()
    await button('联调项目').click()
    await submit('添加项目事实', '确认需求')
    await page.getByText('确认需求', {exact:true}).waitFor()
    await inspect('facts')
    await button('看板').click()
    await button('新建任务').click()
    await page.getByLabel('执行者').selectOption('fdeer')
    await button('授权参与本项目').click()
    await button('授权参与本项目').waitFor({state:'hidden'})
    await submit('任务标题', '验证流程')
    await button('启动').waitFor()
    await button('新建任务').click()
    assert.equal(await input('任务标题').inputValue(), '')
    await input('任务标题').press('Escape')
    await button('启动').click()
    await page.getByText('本次为离线演练。').waitFor()
    await page.getByText('Fdeer · 等待确认').waitFor()
    await inspect('board')
    await page.getByTitle('搜索项目').click()
    await input('搜索项目').press('Escape')
    await input('搜索项目').waitFor({state:'detached'})
    await button('关闭工作区').waitFor()
    await button('新建任务').click()
    await input('任务标题').press('Escape')
    await button('关闭工作区').waitFor()
    await button('新建任务').click()
    await submit('任务标题', '尚未开工')
    await page.getByText('从看板打开已启动的任务，查看执行轨迹。').waitFor()
    assert.equal(await page.getByText('本次为离线演练。').count(), 0)
    await button('关闭工作区').click()
    await button('交付').click()
    await button('独立客户视图').click()
    assert.equal(await page.locator('nav').count(), 0)
    assert.equal(await button('右侧工作区').count(), 0)
    await button('退出客户视图').click()
    await button('助手与能力').click()
    for (const cancel of ['button', 'escape', 'dialog']) {
      await button('新建助手').click()
      const draft = input('助手名称')
      assert.equal(await draft.inputValue(), '')
      await draft.fill('取消的草稿')
      if (cancel === 'button') await button('取消').click()
      else if (cancel === 'escape') await draft.press('Escape')
      else await page.locator('dialog').evaluate(dialog => (dialog as HTMLDialogElement).requestClose())
      await page.locator('dialog').waitFor({state:'detached'})
    }
    await button('新建助手').click()
    assert.equal(await input('助手名称').inputValue(), '')
    await submit('助手名称', '测试助理')
    await page.getByText('职业人格').waitFor()
    await button('快捷会议').click()
    assert.deepEqual(await requestHost(url, '/meetings'), [])
    await input('写下手记或发言').fill('保留输入')
    await page.keyboard.press('Control+j')
    await page.locator('.stacked').waitFor()
    assert.equal(await input('写下手记或发言').inputValue(), '保留输入')
    await page.getByTitle('深色模式').click()
    await page.locator('aside').getByRole('button', {name: '设置'}).click()
    await page.getByText('语音设置').waitFor()
    await page.getByLabel('全局预算').fill('53')
    const saved = page.waitForResponse(r => r.url().endsWith('/api/settings') && r.request().method() === 'PATCH')
    await button('保存').click()
    assert.equal((await saved).status(), 200)
    assert.equal((await requestHost(url, '/settings') as {budget:number}).budget, 53)
    assert.ok(await button('开始录音').isEnabled())
    const [policy] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/audio/policy') && r.request().method() === 'PUT'),
      page.getByLabel('允许录音').click()
    ])
    assert.equal(policy.status(), 200)
    await page.getByRole('checkbox', {name:'允许录音', checked:false}).waitFor()
    assert.equal((await requestHost(url, '/audio/policy') as {captureEnabled:boolean}).captureEnabled, false)
    await page.getByText('录音已关闭', {exact:true}).waitFor()
    assert.ok(await button('开始录音').isDisabled())
    await page.getByLabel('允许录音').click()
    await page.getByRole('checkbox', {name:'允许录音', checked:true}).waitFor()
    await page.getByText('录音已关闭', {exact:true}).waitFor({state:'detached'})
    assert.ok(await button('开始录音').isEnabled())
    await inspect('meeting')
    await page.keyboard.press('Control+j')
    await page.locator('.stacked').waitFor({state:'detached'})
    await input('写下手记或发言').press('Enter')
    await page.getByText('保留输入').waitFor()
    const [row] = await requestHost(url, '/meetings') as {meetingId:string}[]
    const path = '/meetings/' + row.meetingId + '/utterances'
    await requestHost(url, path, 'POST', {projectId:null, text:'外部发言'})
    await page.getByText('外部发言').waitFor({timeout: 2500})
    await submit('写下手记或发言', '补充信息')
    await page.getByText('补充信息').waitFor()
    await requestHost(url, path, 'POST', {projectId:null, text:'长记录'.repeat(800)})
    await page.locator('.streams article').getByText(/^长记录/).waitFor()
    const scroll = page.locator('.streams .scroll').first()
    assert.equal(await page.locator('.streams .scroll').count(), 2)
    await scroll.evaluate(el => { el.scrollTop = 80 })
    assert.equal(await scroll.evaluate(el => el.scrollTop), 80)
    await page.keyboard.press('Control+j')
    await page.locator('.stacked').waitFor()
    assert.equal(await scroll.evaluate(el => el.scrollTop), 80)
    await page.keyboard.press('Control+j')
    await page.locator('.stacked').waitFor({state:'detached'})
    assert.equal(await scroll.evaluate(el => el.scrollTop), 80)
    await submit('填写纪要并归档', '会议结论')
    await page.getByText('会议结论').waitFor()
    assert.equal(await input('写下手记或发言').count(), 0)
    await inspect('archived')
  } finally {
    await context.close()
    await server.stop()
  }
})

test('failed project reads are explicit and retry against the real host', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-retry-'))
  const host = new HostSupervisor(join(dir, 'host'))
  t.after(async () => { await host.stop(); rmSync(dir, {recursive:true, force:true}) })
  const url = await host.start()
  const {projectId} = await requestHost(url, '/projects', 'POST', {name:'华东/华南项目'}) as {projectId:string}
  await requestHost(url, '/bots', 'PATCH', {projectId, botId:'fdeer', member:true})
  await requestHost(url, '/work-items', 'POST', {projectId, title:'A/B 测试方案', executorMode:'single_bot', botId:'fdeer'})
  const server = await serve(host)
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    channel:'chrome', headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
  })
  try {
    const page = context.pages()[0]
    page.setDefaultTimeout(5000)
    const failed = new Set(['/api/bots', '/api/settings'])
    await context.route('**/*', route => {
      const target = new URL(route.request().url())
      if (target.origin !== server.url) return route.abort()
      if (target.searchParams.has('projectId') && failed.delete(target.pathname)) {
        return route.fulfill({status:503, json:{userMessage:'错误 stderr /tmp/internal'}})
      }
      return route.continue()
    })
    await page.goto(server.url)
    const button = (name:string) => page.getByRole('button', {name, exact:true})
    await button('华东/华南项目').click()
    await button('看板').click()
    await page.getByText('暂时无法读取项目助手。').waitFor()
    await button('重新加载').click()
    await page.getByText('暂时无法读取项目助手。').waitFor({state:'detached'})
    await button('A/B 测试方案').click()
    await page.getByText('暂时无法读取任务的执行设置。').waitFor()
    assert.ok(await button('启动').isDisabled())
    assert.doesNotMatch(await page.locator('body').innerText(), /stderr|internal/)
    await button('重新加载').click()
    await page.getByText('执行方式 · 离线演练').waitFor()
    assert.ok(await button('启动').isEnabled())
  } finally {
    await context.close()
    await server.stop()
  }
})
