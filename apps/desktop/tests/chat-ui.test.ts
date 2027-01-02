import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { HostSupervisor } from '../electron/host-supervisor.ts'
import { requestHost } from '../electron/transport.ts'
import type { Conversation, Project } from '../src/lib/bridge.ts'
import { serve } from './loopback.ts'

async function workspace(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'daily-chat-'))
  const host = new HostSupervisor(join(dir,'host'))
  const cleanup: (() => Promise<unknown>)[] = [() => host.stop()]
  const errors: string[] = []
  t.after(async () => {
    try { for (const stop of cleanup) await stop() }
    finally { rmSync(dir,{recursive:true, force:true}) }
    assert.deepEqual(errors, [])
  })
  const url = await host.start()
  const server = await serve(host)
  cleanup.unshift(() => server.stop())
  const context = await chromium.launchPersistentContext(join(dir,'profile'), {
    channel:'chrome', headless:true, viewport:{width:1280,height:800}, colorScheme:'light',
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
  })
  cleanup.unshift(() => context.close())
  const page = context.pages()[0]
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => errors.push(e.message))
  await context.route('**/*', route => new URL(route.request().url()).origin === server.url
    ? route.continue() : route.abort())
  const button = (name: string) => page.getByRole('button', {name, exact:true})
  const input = page.locator('.composer textarea')
  const bodies = page.locator('.chat-body')
  const visit = () => page.goto(server.url)
  const shot = async (name: string) => {
    if (process.env.DAILY_SCREENSHOTS) await page.screenshot({path:'dist/chat-' + name + '.png'})
  }
  // Seed actual host records outside the deliberately read-only renderer routes.
  async function seed(path: string, body: object, method = 'POST') {
    const res = await fetch(url + path, { method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) })
    assert.equal(res.status, 200, path)
    return res.json()
  }
  return {url, page, context, button, input, bodies, visit, seed, shot}
}

test('new chat has zero writes, input is IME safe, failed drafts recover, persistent W13 actions', async t => {
  const {url, page, context, button, input, bodies, visit, shot} = await workspace(t)
  const writes: string[] = []
  page.on('request', r => { if (r.method() !== 'GET') writes.push(r.url()) })
  await visit()
  await button('新建会话').click()
  await input.waitFor()
  assert.equal(await button('发送').isDisabled(), true)
  const height = () => input.evaluate(e => e.clientHeight)
  const one = await height()
  await input.fill('内容\n'.repeat(29) + '末尾')
  assert.ok(await height() > one)
  assert.ok(await input.evaluate(e => e.scrollHeight > e.clientHeight))
  await input.fill('草稿')
  assert.equal(await height(), one)
  await input.dispatchEvent('keydown', {key:'Enter', isComposing:true, bubbles:true})
  await input.press('Shift+Enter')
  assert.equal(await input.inputValue(), '草稿\n')
  await button('点名或引用资料').click()
  await input.press('Enter')
  await button('移除Fdeer').click()
  await button('选择技能').click()
  await input.press('Enter')
  await input.press('Escape')
  const message = '保留 @foo user@example.org https://example.org/@foo /技能'
  await input.fill(message)
  assert.equal(await page.locator('.citation, [role=listbox]').count(), 0)
  assert.deepEqual(writes, [])
  assert.deepEqual(await requestHost(url,'/conversations'), [])
  await input.press('Enter')
  await bodies.first().waitFor()
  assert.equal(await bodies.first().innerText(), message)
  const [chat] = await requestHost(url, '/conversations') as Conversation[]
  assert.deepEqual(chat.participantBotIds, ['fdeer'])
  assert.equal(chat.messages[0].botId, null)
  await page.reload()
  await bodies.first().waitFor()
  assert.equal(await bodies.first().innerText(), message)
  await input.fill('路径 /tmp/不应保存')
  await input.press('Enter')
  await page.getByText('内容含有本机信息或敏感字段，请移除后再试。').waitFor()
  assert.equal(await input.inputValue(), '路径 /tmp/不应保存')
  await input.fill('再次提问')
  await input.press('Enter')
  await bodies.nth(1).waitFor()
  await page.mouse.move(1,1)
  const footer = page.locator('.msg-actions').first()
  const opacity = async (value:string) => page.waitForFunction(v =>
    getComputedStyle(document.querySelector('.msg-actions')!).opacity === v, value)
  await opacity('0')
  const top = () => bodies.nth(1).evaluate(e => e.getBoundingClientRect().top)
  const initial = await top()
  await bodies.first().hover()
  await opacity('1')
  assert.equal(await top(), initial)
  const copy = footer.getByRole('button', {name:'复制我的消息'})
  await context.grantPermissions(['clipboard-read','clipboard-write'])
  await copy.click()
  await footer.getByText('已复制').waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), message)
  await page.mouse.move(1,1)
  await input.focus()
  await opacity('0')
  await copy.focus()
  await opacity('1')
  assert.equal(await top(), initial)
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard,'writeText',{value:() => Promise.reject(new Error('denied'))})
  })
  await copy.click()
  await footer.getByText('请选中文字手动复制').waitFor()
  await footer.getByRole('button',{name:'引用这条消息'}).click()
  await page.locator('.composer .citation').waitFor()
  await shot('light')
  await button('新建会话').click()
  assert.equal(await bodies.count(), 0)
  assert.equal(await page.locator('.citation').count(), 0)
  await button('筛选会话').click()
  await page.getByPlaceholder('查找会话').fill('保留')
  await page.locator('.free-list .wide').first().click()
  await bodies.nth(1).waitFor()
  await page.locator('.composer .citation').waitFor()
})

test('scoped multi-assistant discussion, citations, blind review and human freeze', async t => {
  const {page, url, seed, visit, button, input, bodies, shot} = await workspace(t)
  const {projectId} = await seed('/projects',{name:'验收项目'}) as Project
  const scope = {scope:'project', projectId}
  await seed('/bots',{botId:'zhiwei',active:true},'PATCH')
  for (const botId of ['fdeer','zhiwei']) await seed('/bots',{projectId,botId,member:true},'PATCH')
  const skill = await seed('/skills',{...scope,content:'---\nname: 核验\ndescription: 检查依据\n---\n复核样本'})
  await seed('/skills/' + skill.skillId + '/review',{projectId, actor:'human',decision:'approve'})
  for (let i = 1; i <= 6; i++) await seed('/documents',{...scope,title:'样本' + i,content:'内部原件'})
  const chat = await seed('/conversations',{...scope, message:'需要哪些证据？',participantBotIds:['zhiwei']})
  const path = '/conversations/' + chat.conversationId
  await seed(path + '/messages',{projectId, botId:'fdeer',content:'需要原始记录。'})
  await seed(path + '/messages',{projectId, botId:'zhiwei',content:'请补充样本。'})
  const draft = await seed(path + '/draft',{projectId,actor:'human',section:'problem',content:'样本不足'},'PATCH')
  await seed(path + '/blind-review',{projectId,version:draft.version,factRev:draft.factRev,
    reviewerBotId:'zhiwei',verdict:'insufficient_evidence',summary:'缺少对照组'})
  await visit()
  await button('验收项目').click()
  await button('讨论').click()
  await page.getByText('缺少对照组',{exact:true}).waitFor()
  assert.deepEqual(await bodies.allInnerTexts(), ['需要哪些证据？','需要原始记录。','请补充样本。'])
  assert.deepEqual(await page.locator('.author strong').allInnerTexts(), ['我','Fdeer','知微'])
  const assistant = page.locator('.chat-msg:not(.mine)')
  const before = (await assistant.nth(1).boundingBox())!.y
  await assistant.first().hover()
  await page.waitForFunction(() => {
    const footers = document.querySelectorAll('.chat-msg:not(.mine) footer')
    return getComputedStyle(footers[0]).opacity === '1' && getComputedStyle(footers[1]).opacity === '0'
  })
  assert.equal((await assistant.nth(1).boundingBox())!.y, before)
  const times = await page.locator('.msg-actions time').evaluateAll(nodes => nodes.map(n => n.textContent))
  assert.ok(times.every(time => /^\d{2}:\d{2}$/.test(time!)))
  await button('冻结立项稿').click()
  await page.getByText('请先逐条处理本版工作稿的审查分歧。').waitFor()
  await shot('review')
  await page.getByLabel('处理方式').selectOption('keep_with_rationale')
  await page.getByLabel('处理理由').fill('样本已经独立核验')
  await button('确认处理').click()
  await page.locator('.dissent').waitFor({state:'detached'})
  await button('冻结立项稿').click()
  await page.getByText('立项稿已冻结').waitFor()
  const result = await requestHost(url, path + '?projectId=' + projectId) as Conversation
  assert.ok(result.frozenAt)
  assert.equal(result.dissents?.[0].resolution,'keep_with_rationale')
  await input.pressSequentially('@')
  await page.getByRole('option',{name:/知微/}).waitFor()
  await input.press('ArrowDown')
  await input.press('Enter')
  await page.getByText('群内可见 · 请知微回答').waitFor()
  await input.pressSequentially('/')
  await page.getByRole('option',{name:/核验/}).waitFor()
  await input.press('Enter')
  await button('移除核验').click()
  await button('添加').click()
  await page.getByRole('option',{name:/选择技能/}).click()
  await input.press('Enter')
  assert.equal(await bodies.count(), 3)
  assert.equal(await input.inputValue(),'')
  for (let i = 1; i <= 6; i++) {
    await button('点名或引用资料').click()
    await page.getByRole('option',{name:new RegExp('样本' + i)}).click()
  }
  const strip = page.locator('.composer .citations')
  const chips = strip.locator('.citation')
  const wide = await chips.count()
  assert.ok(wide > 1)
  assert.equal(await strip.locator('.cite-more:not(.measure)').innerText(), '+' + (8 - wide))
  await page.setViewportSize({width:660,height:720})
  await page.waitForFunction(n => document.querySelectorAll('.composer .citation').length < n, wide)
  assert.equal(await strip.evaluate(el => el.clientHeight === 24 && el.scrollWidth <= el.clientWidth), true)
  await strip.locator('.cite-more:not(.measure)').click()
  await page.getByRole('dialog').getByText('样本6').waitFor()
  await button('关闭引用').click()
  await page.setViewportSize({width:1280,height:800})
  await input.fill('结合以上各份材料复核并分别说明还需要哪些补充证据。')
  await input.press('Enter')
  await bodies.nth(3).waitFor()
  assert.equal(await strip.count(), 0)
  const sent = page.locator('.mine').last()
  const a = await sent.locator('.citations').boundingBox()
  const b = await sent.locator('.chat-body').boundingBox()
  assert.ok(a && b && a.x - b.x === 6 && a.y + a.height < b.y)
  for (const theme of ['light','dark']) {
    if (theme === 'dark') await page.getByTitle('深色模式').click()
    const contrasts = await page.locator('.mine .chat-body, .mine .citation, .mine .cite-more:not(.measure)').evaluateAll(nodes => {
      function luminance(rgb: string) {
        const [r,g,b] = rgb.match(/\d+/g)!.map(n => Number(n) / 255)
          .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
        return .2126*r + .7152*g + .0722*b
      }
      return nodes.map(el => {
        const {color, backgroundColor} = getComputedStyle(el)
        const fg = luminance(color), bg = luminance(backgroundColor)
        return (Math.max(fg,bg) + .05) / (Math.min(fg,bg) + .05)
      })
    })
    assert.ok(contrasts.length >= 4 && Math.min(...contrasts) >= 4.5, theme + ' ' + contrasts)
  }
  await shot('dark')
  await page.reload()
  await page.locator('.mine .citation').first().waitFor()
  const updated = await requestHost(url, path + '?projectId=' + projectId) as Conversation
  assert.equal(updated.messages.length, 4)
  assert.equal(updated.messages.at(-1)?.botId, null)
  assert.doesNotMatch(await page.locator('body').innerText(), /内部原件|keep_with|insufficient_evidence|[a-f\d]{8}-[a-f\d]{4}-/)
})

test('promotion preserves the source thread, task conversion opens the real card, and new discussions start clean', async t => {
  const {url,page,button,input,bodies,visit,seed} = await workspace(t)
  const {projectId} = await seed('/projects',{name:'项目甲'})
  await seed('/conversations',{scope:'free',message:'排查问题'})
  const source = await seed('/conversations',{scope:'free',message:'立项原话'})
  await visit()
  await button('立项原话').click()
  await button('转入项目').click()
  await page.getByLabel('目标项目').selectOption(projectId)
  await button('确认授权').click()
  await button('升格为项目讨论').click()
  await page.getByLabel('切换讨论').waitFor()
  assert.equal(await bodies.first().innerText(),'立项原话')
  assert.equal(await page.getByLabel('切换讨论').inputValue(),source.conversationId)
  await button('新建讨论').click()
  await input.fill('新的议题')
  assert.equal((await requestHost(url,'/conversations?projectId=' + projectId) as Conversation[]).length,1)
  await input.press('Enter')
  await page.locator('.chat-body',{hasText:'新的议题'}).waitFor()
  await page.getByLabel('切换讨论').selectOption(source.conversationId)
  assert.deepEqual(await bodies.allInnerTexts(),['立项原话'])
  await button('排查问题').click()
  await button('转入项目').click()
  await page.getByLabel('目标项目').selectOption(projectId)
  await button('转为任务卡').click()
  await page.locator('.card.selected .title',{hasText:'排查问题'}).waitFor()
  assert.equal((await requestHost(url,'/conversations') as Conversation[]).length,1)
})

test('turn rail jumps to original question and incoming messages preserve selection and scroll', async t => {
  const {page,button,visit,seed,bodies} = await workspace(t)
  const {conversationId} = await seed('/conversations',{scope:'free', message:'首轮'})
  const path = '/conversations/' + conversationId + '/messages'
  for (let i = 1; i <= 12; i++) await seed(path,{projectId:null,content:'第' + i + '次追问'})
  await page.emulateMedia({reducedMotion:'reduce'})
  await visit()
  await button('首轮').click()
  await bodies.nth(12).waitFor()
  await button('第 3 轮 · 第2次追问').click()
  const scroll = page.locator('.chat-scroll')
  await button('回到最新').waitFor()
  const offset = await scroll.evaluate(el => el.scrollTop)
  assert.ok(offset > 0)
  const delta = (await bodies.nth(2).boundingBox())!.y - (await scroll.boundingBox())!.y
  assert.ok(delta > 0 && delta < 60)
  await bodies.nth(2).evaluate(el => window.getSelection()!.selectAllChildren(el))
  await seed(path,{projectId:null,botId:'fdeer',content:'新消息'})
  await page.getByText('新消息',{exact:true}).waitFor()
  assert.equal(await scroll.evaluate(el => el.scrollTop),offset)
  assert.equal(await page.evaluate(() => window.getSelection()?.toString()),'第2次追问')
  await button('回到最新').click()
  assert.ok(await scroll.evaluate(el => Math.abs(el.scrollTop + el.clientHeight - el.scrollHeight) < 2))
})
