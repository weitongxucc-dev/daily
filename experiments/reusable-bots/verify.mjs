import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const root = dirname(fileURLToPath(import.meta.url))
process.chdir(root)
const main = dirname(
  resolve(execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim()),
)
const { chromium } = createRequire(import.meta.url)(main + '/apps/desktop/node_modules/playwright-core')
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage({ viewport: { width: 1280, height: 850 } })
p.setDefaultTimeout(3000)
const errors = [],
  outside = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text())
})
p.on('request', (r) => {
  if (!['file:', 'data:'].includes(new URL(r.url()).protocol)) outside.push(r.url())
})
await p.context().setOffline(true)
// Cover transient menus and confirmations in addition to the settled layout samples.
await p.addInitScript(() => {
  new MutationObserver(() => {
    const root = document.body
    if (!root) return
    if (
      root.querySelector('select') &&
      [...root.querySelectorAll('select')].some((el) => el.checkVisibility())
    )
      throw Error('visible native select')
    if ([...root.querySelectorAll('textarea')].some((el) => getComputedStyle(el).resize !== 'none'))
      throw Error('resizable textarea')
    if (
      !root.querySelector('.demo .pop') &&
      /演练|模拟断连|接入演示服务|返回空白项目|澄川制造 · 示例|单个账户断连/.test(root.innerText)
    )
      throw Error('debug controls outside demo')
  }).observe(document, { subtree: true, childList: true, characterData: true })
})
const home = new URL('index.html', import.meta.url).href
const t = (text, where = p) => where.getByText(text, { exact: true })
const btn = (name, where = p) => where.getByRole('button', { name, exact: true })
const click = async (str, where = p) => t(str, where).first().click()
const press = async (str, where = p) => btn(str, where).first().click()
p.on('dialog', async (d) => {
  errors.push('native dialog ' + d.type())
  await d.dismiss()
})
const dialog = p.locator('dialog[open]').last()
const fill = (name, value) => p.getByLabel(name, { exact: true }).fill(value)
const text = () => p.locator('body').innerText()
const close = () => press('关闭', dialog)
const has = async (s) => assert.ok((await text()).includes(s), 'Missing ' + s)
const lacks = async (s) => assert.ok(!(await text()).includes(s), 'Unexpected ' + s)
const tab = async (name) => press(name, p.locator('.tabs'))
const member = (name) => click(name, p.locator('.member').filter({ hasText: name }))
const grant = async () => {
  await click('加入项目')
  await click('授予访问')
  await click('确认授权')
}
const open = async () => {
  await p.goto(home)
  await t('1 位在岗').waitFor()
}
const send = async (v) => {
  await fill('消息', v)
  await press('发出')
  await t('本轮记录').last().waitFor()
}
const model = async (s, apply = true) => {
  await fill('搜索模型', s)
  const option = p.locator('#choices .option').first()
  await option.waitFor()
  if (!apply) {
    assert(await option.isDisabled())
    return
  }
  await option.click()
  await press('应用选择')
}

const dock = p.locator('.dock'),
  mainPane = p.locator('main')
const demo = async (name) => {
  await click('演示 ▾')
  if (name) await click(name, p.locator('.demo'))
  if (await p.locator('.demo .pop').count()) await p.keyboard.press('Escape')
}
const save = async () => {
  await click('演示 ▾')
  const trigger = await p.locator('.demo>button').boundingBox(),
    menu = await p.locator('.demo .pop').boundingBox()
  assert(Math.abs(trigger.x + trigger.width - (menu.x + menu.width)) < 2)
  await click('手动保存演练')
  await has('已存档')
  await p.keyboard.press('Escape')
}
const restore = async () => {
  await open()
  await click('演示 ▾')
  await click('恢复存档')
  await has('已恢复')
  await p.keyboard.press('Escape')
}
const config = () => press('档案与配置', mainPane)
const row = (name) => p.locator('.member').filter({ hasText: name })
const quick = async (name, action) => {
  await row(name).hover()
  await press(action, row(name))
}
const step = (name) => press(name, dock)
const menu = async (action) => {
  await dock.locator('.menu summary').click()
  await step(action)
}
const input = (name) => p.getByLabel(name, { exact: true }).inputValue()
const add = '建立档案（未入项目）'
const esc = () => p.keyboard.press('Escape')
const settle = () =>
  p.evaluate(async () => {
    await Promise.allSettled(document.getAnimations().map((a) => a.finished))
  })
const split = async () => {
  await settle()
  assert.equal(await p.locator('dialog[open]').count(), 0)
  const left = await mainPane.boundingBox(),
    right = await dock.boundingBox()
  assert(left && right && left.width > 200 && right.width > 200)
  if (p.viewportSize().width > 575) {
    assert(Math.abs(left.x + left.width - right.x) < 2)
    const ratio = right.width / (left.width + right.width)
    assert(ratio >= 0.449 && ratio <= 0.501)
  } else assert(Math.abs(left.y + left.height - right.y) < 2)
  assert(await mainPane.evaluate((el) => getComputedStyle(el).transitionDuration !== '0s'))
}
const checkProduct = async () => {
  assert.equal(await p.locator('select:visible').count(), 0)
  assert(
    await p
      .locator('textarea')
      .evaluateAll((els) => els.every((el) => getComputedStyle(el).resize === 'none')),
  )
  if (!(await p.locator('.demo .pop').count()))
    assert.doesNotMatch(
      await text(),
      /演练|模拟断连|接入演示服务|返回空白项目|澄川制造 · 示例|单个账户断连|离线演练/,
    )
}
const back = () => press('Bot', p.locator('main>header'))
let indicator = Infinity,
  min = Infinity,
  checks = 0
async function layout(label) {
  await settle()
  await checkProduct()
  if (await p.locator('.daily-picker[open]').count()) {
    const focus = await p.locator('.daily-picker input').evaluate((el) => {
      const css = getComputedStyle(el)
      return [
        document.activeElement === el,
        css.boxShadow,
        css.outlineStyle,
        css.borderTopWidth,
        getComputedStyle(el.closest('.find')).boxShadow !== 'none',
      ]
    })
    assert.deepEqual(focus, [true, 'none', 'none', '0px', true], label + ' single outer focus ring')
  }
  const result = await p.evaluate(() => {
    const problems = []
    let min = Infinity,
      marker = Infinity
    function rgb(s) {
      return s.match(/[\d.]+/g)?.map(Number) || []
    }
    function l(c) {
      return c
        .slice(0, 3)
        .reduce(
          (n, x, i) =>
            n +
            [0.2126, 0.7152, 0.0722][i] *
              (x <= 10.31475 ? x / 3294.6 : ((x / 255 + 0.055) / 1.055) ** 2.4),
          0,
        )
    }
    for (const el of document.querySelectorAll('body *')) {
      if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue
      if (
        el.matches(
          'main,dialog,.paper,.sidebar,.dock,.dockbody,.seg,.chips,article,header,footer,.pair,.member,.item,.line,.bar,.preview,.composer,.tabs,.chat,.flow,#choices,.option',
        ) &&
        el.scrollWidth > el.clientWidth + 1
      )
        problems.push(
          'overflow ' + el.tagName + '.' + el.className + ' ' + el.clientWidth + '/' + el.scrollWidth,
        )
      if (el.matches('.selected,.daily-picker :is(#brands,#choices) [aria-pressed=true]')) {
        const target = el.matches('.member') ? el.querySelector('button') : el
        if (!target.matches('[aria-pressed=true],[aria-current]'))
          problems.push('missing selection semantics')
        const pseudo = getComputedStyle(el, '::before')
        const line = rgb(pseudo.backgroundColor),
          bg = rgb(getComputedStyle(el).backgroundColor)
        const score = (Math.max(l(line), l(bg)) + 0.05) / (Math.min(l(line), l(bg)) + 0.05)
        if (!(score >= 3) || pseudo.width !== '3px')
          problems.push('indicator ' + el.className + ' ' + score)
        marker = Math.min(marker, score)
      }
      if (
        !Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim()) &&
        !el.matches('input,textarea,select')
      )
        continue
      if (el.closest('svg,option')) continue
      const fg = rgb(getComputedStyle(el).color)
      let a = el,
        bg
      while (a) {
        bg = rgb(getComputedStyle(a).backgroundColor)
        if (bg.length === 3 || bg[3] === 1) break
        a = a.parentElement
      }
      if (!a) throw Error('No background')
      const ratio = (Math.max(l(fg), l(bg)) + 0.05) / (Math.min(l(fg), l(bg)) + 0.05)
      min = Math.min(min, ratio)
      if (ratio < 4.5) problems.push('contrast ' + el.textContent.slice(0, 18) + ' ' + ratio.toFixed(2))
    }
    if (
      [
        'stderr',
        'API 500',
        'worktree',
        'requiredMcp',
        'family_unknown',
        'scope_blocked',
        'turn_once',
        '/Users/',
      ].some((term) => document.body.innerText.includes(term))
    )
      problems.push('internal terms')
    if (document.documentElement.scrollWidth > innerWidth) problems.push('page overflow')
    return { problems, min, marker }
  })
  assert.deepEqual(result.problems, [], label + ' ' + JSON.stringify(result.problems))
  min = Math.min(min, result.min)
  indicator = Math.min(indicator, result.marker)
  checks++
}

async function checkSoulHistory() {
  await open()
  await member('明远')
  const base = await input('工作规程')
  let rev = 1
  for (const key of ['Escape', 'Control+Backslash', 'Meta+Backslash', '收起右栏', '切换成员']) {
    const next = '优先查证依据，第' + rev + '次'
    await fill('工作规程', next)
    assert(
      await p.getByLabel('工作规程', { exact: true }).evaluate((el) => el === document.activeElement),
    )
    if (key === '收起右栏') await step(key)
    else if (key === '切换成员') {
      await member('知微')
      await lacks(next)
    } else await p.keyboard.press(key)
    if (key !== '切换成员') {
      await settle()
      assert(!(await dock.isVisible()))
    }
    await member('明远')
    assert.equal(await input('工作规程'), next)
    await click('工作规程 · 第 ' + ++rev + ' 版')
    await click('恢复第 ' + (rev - 1) + ' 版')
    assert.equal(await input('工作规程'), base)
    rev++
    await esc()
    await settle()
    await member('明远')
  }
  for (const v of ['   ', base + ' ']) {
    await fill('工作规程', v)
    await esc()
    await settle()
    await member('明远')
    assert.equal(await input('工作规程'), base)
    await has('工作规程 · 第 ' + rev + ' 版')
  }
  await save()
  await restore()
  await member('明远')
  await has('工作规程 · 第 ' + rev + ' 版')
  console.log('PASS P1 规程失焦、Esc、Ctrl/Meta 反斜线、关闭按钮与换人均可回滚，空白不增版，重开保留')
}
async function checkDiscussion() {
  await open()
  await member('Fdeer')
  await lacks('加入项目')
  await lacks('授予访问')
  await press('新话题')
  await fill('消息', '今天先做什么')
  assert(await btn('发出').isDisabled())
  await demo('接入演示服务')
  await press('发出')
  await click('本轮记录')
  await has('只读访问')
  await has('获准工具 无')
  await close()
  await p.locator('.title').click()
  await back()
  await quick('明远', '启用')
  await quick('知微', '启用')
  await member('明远')
  await press('新建群聊')
  await fill('议题', '哪些结论有证据？')
  await click('知微', dialog)
  assert.equal(await t('确认后授只读', dialog).count(), 2)
  await press('确认授权并开始讨论')
  assert.equal(await input('消息'), '哪些结论有证据？')
  assert(await btn('发出').isEnabled())
  await layout('零工具权讨论')
  await config()
  await step('记忆与权限')
  await press('新增项目事实')
  await fill('记忆内容', '已收到原件')
  await press('保存记忆')
  await esc()
  await press('本轮记忆')
  await click('已收到原件', dialog)
  await press('完成')
  await press('发出')
  await click('本轮记录')
  await has('只读访问')
  await has('获准工具 无')
  await has('已收到原件')
  await close()
  await click('明远 答复')
  await click('知微', dialog)
  await send('请核实')
  assert.equal(await t('本轮记录').count(), 2)
  await p.locator('.title').click()
  await press('新话题')
  await send('仅私下讨论')
  await config()
  await step('模型与能力')
  await press('审核并安装', dock.locator('.item').filter({ hasText: '图谱核对' }))
  await press('确认安装')
  await press('图谱核对第 1 版')
  await esc()
  await send('安装技能不等于调用')
  await press('本轮技能')
  await click('图谱核对 · 第 1 版', dialog)
  await press('完成')
  await fill('消息', '需要调用工具')
  assert(await btn('发出').isDisabled())
  await has('企业图谱 待连接')
  await p.locator('.title').click()
  await back()
  await tab('连接器')
  const link = p.locator('.item').filter({ hasText: '企业图谱' })
  await press('审核并安装', link)
  await press('确认安装')
  await press('连接', link)
  await press('授权本项目', link)
  await tab('Bot')
  await member('知微')
  await click('仅私下讨论', mainPane)
  await has('企业图谱 待授权')
  assert(await btn('发出').isDisabled())
  await press('授权企业图谱')
  await press('允许读取企业图谱')
  assert.equal(await input('消息'), '需要调用工具')
  await press('发出')
  await t('本轮记录').last().click()
  await has('获准工具 企业图谱')
  await has('只读访问')
  await close()
  await save()
  const data = await p.evaluate(() => {
    const t = JSON.parse(localStorage.getItem('Daily.Bots.026.v2')).home,
      p = t.projects[0]
    return [
      p.threads.find((q) => q.group).messages.map((x) => [x.snap.needs, x.snap.access]),
      p.seats[t.bots[2].id].access,
      p.seats[t.bots[1].id].access,
    ]
  })
  assert.deepEqual(data, [
    [
      [[], []],
      [[], []],
    ],
    [],
    ['企业图谱'],
  ])
  console.log('PASS P1/P2 首席默认只读，空白项目明远与知微零工具权讨论，工具技能单独校验连接与授权')
}
async function checkTerm() {
  await open()
  await demo('接入演示服务')
  await press('新建 Bot')
  await step('从零自定义')
  await fill('姓名', '纸鸢')
  await fill('岗位', '交付核对')
  await step('临时任务')
  await has('仅本项目')
  await layout('临时成员档案')
  await step('记忆与权限')
  await lacks('个人通用规则')
  await press('新增待审阅提案')
  await fill('记忆内容', '本次核对项目原件')
  await press('保存记忆')
  await step('建立并加入当前项目')
  await step('授予访问')
  await press('确认授权')
  await click('本次核对项目原件', dock)
  await lacks('批准为通用规则')
  await close()
  await esc()
  await click('华沣物流', p.locator('.sidebar'))
  await lacks('纸鸢')
  await press('搜索')
  await fill('查找姓名或岗位', '纸鸢')
  assert.equal(await dialog.locator('.line').count(), 0)
  await close()
  await click('空白项目', p.locator('.sidebar'))
  await member('纸鸢')
  await press('新话题')
  await send('保留本次核查')
  await p.locator('.title').click()
  await press('新任务')
  await fill('目标', '核对原件')
  await fill('依据', '核查表')
  await fill('完成条件', '逐项标记')
  await press('建立任务')
  await config()
  await menu('结束任期')
  await has('1 项未结')
  await layout('结束任期')
  assert(await btn('确认结束任期').isDisabled())
  await press('取消')
  await esc()
  await press('开始任务')
  await press('提交工作稿')
  await fill('工作稿内容', '逐项核对完成')
  await press('确认提交工作稿')
  await press('确认归档')
  await press('结束任期')
  await press('确认结束任期')
  assert.equal(await row('纸鸢').count(), 0)
  await has('1 位在岗')
  await save()
  const term = await p.evaluate(() => {
    const team = JSON.parse(localStorage.getItem('Daily.Bots.026.v2')).home
    const b = team.bots.find((x) => x.name === '纸鸢')
    const seat = team.projects[0].seats[b.id]
    return [
      !!b.ended,
      b.active,
      seat.joined,
      seat.grant,
      seat.running,
      seat.access,
      b.rules,
      Object.entries(team.projects[0].seats).some(
        ([id, s]) => id !== b.id && s.mem.some((m) => m.text === '本次核对项目原件'),
      ),
    ]
  })
  assert.deepEqual(term, [true, false, false, false, false, [], [], false])
  await restore()
  assert.equal(await row('纸鸢').count(), 0)
  await click('保留本次核查', p.locator('.sidebar'))
  await has('任期已结束')
  assert.equal(await btn('发出').count(), 0)
  assert.equal(await btn('启用').count(), 0)
  await click('本轮记录')
  await has('纸鸢')
  await close()
  console.log('PASS P2 临时任期隔离、禁通用沉淀、未结交接拦截、归档撤权、历史只读')
}
async function checkLocal() {
  await open()
  await demo('接入演示服务')
  await click('华沣物流', p.locator('.sidebar'))
  await quick('行之', '启用')
  await member('行之')
  await grant()
  await press('新话题')
  await fill('消息', '保持在本机')
  await layout('受限工程角色')
  await has('本项目仅允许已验证的本机模型')
  await has('工程执行暂无合规本机模型')
  assert(await btn('发出').isDisabled())
  await press('配置本机模型')
  await has('Qwen3 8B')
  assert.equal(await dialog.locator('.option:enabled').count(), 0)
  assert(!(await dialog.innerText()).includes('DeepSeek'))
  await close()
  await config()
  await step('模型与能力')
  await step('配置本机模型')
  assert.equal(await dialog.locator('.option:enabled').count(), 0)
  await close()
  await esc()
  await press('全局设置')
  await press('配置本机模型', dialog)
  assert.equal(await dialog.locator('.option:enabled').count(), 0)
  await close()
  await close()
  console.log('PASS P2 受限工程槽明确说明本机合规限制，聊天、档案和设置直达共享选模器')
}

try {
  await checkSoulHistory()
  await checkDiscussion()
  await checkTerm()
  await checkLocal()
  await open()
  for (const s of [
    '昨天',
    '昨日',
    '退单',
    '我的助手',
    '澄川制造',
    '未启用 · 点击启用与配置',
    '添加自己的助手',
  ])
    await lacks(s)
  assert.equal(await p.locator('.sidebar').getByText('助手与能力').count(), 1)
  assert.equal(await btn('新建 Bot').count(), 1)
  assert.equal(await p.locator('.member.rest').count(), 4)
  assert.equal(await btn('对话', p.locator('.member.rest')).count(), 0)
  await checkProduct()
  await p.locator('.sidebar [aria-current]').hover()
  await layout('侧栏悬停')
  await press('全局设置')
  await checkProduct()
  await close()
  await quick('Fdeer', '配置')
  await split()
  await layout('配置时名册选中')
  await p.locator('.divider').press('ArrowLeft')
  await split()
  await p.locator('.divider').press('ArrowRight')
  await split()
  assert.equal(await dock.getByRole('switch').count(), 0)
  await esc()
  await press('新建 Bot')
  await split()
  assert.equal(
    await p.evaluate(() => document.activeElement.getAttribute('aria-label')),
    '一句话描述工作',
  )
  await fill('一句话描述工作', '比较两种验收方式')
  await p.keyboard.press('Enter')
  assert.equal(await dock.locator('.candidate').count(), 3)
  await click('精配', dock.locator('.candidate').nth(1))
  await fill('姓名', '候选甲')
  await step(add)
  await has('未启用')
  await esc()
  await press('新建 Bot')
  await demo('接入演示服务')
  await step('岗位模板')
  await click('变更评审员')
  await has('GitHub 待连接')
  await step('使用模板')
  await step('建立并加入当前项目')
  await has('已加入 · 未授权')
  await step('授予访问')
  assert.equal(await dialog.locator('input:checked').count(), 0)
  await click('确认授权')
  await has('GitHub 待授权')
  await esc()
  await member('一禾')
  await press('新话题')
  await send('仅讨论变更范围')
  await config()
  await step('模型与能力')
  await press('审核并安装', dock.locator('.item').filter({ hasText: '变更审查' }))
  await press('确认安装')
  await esc()
  await press('本轮技能')
  await click('变更审查 · 第 1 版', dialog)
  await press('完成')
  await has('GitHub 待连接')
  await fill('消息', '不能发')
  assert(await btn('发出').isDisabled())
  await open()
  await press('新建 Bot')
  await step('从零自定义')
  await fill('姓名', '离线成员')
  await fill('岗位', '对照记录')
  await step('模型与能力')
  await has('尚未配置或测试')
  await step(add)
  await step('启用')
  await grant()
  await esc()
  await member('离线成员')
  await press('新话题')
  await fill('消息', '保留待发')
  assert(await btn('发出').isDisabled())
  await config()
  await split()
  await esc()
  assert.equal(await input('消息'), '保留待发')
  console.log('PASS 空白名册、首席常驻、三入口、并排伸缩、无模型和依赖缺失阻断')
  await open()
  await demo('接入演示服务')
  await press('全局设置')
  await checkProduct()
  await close()
  await press('新建 Bot')
  await step('从零自定义')
  await press('更换肖像')
  await press('肖像 9')
  await fill('姓名', '书宁')
  await fill('岗位', '方案研判')
  await fill('一句话职责', '比较备选方案')
  await fill('工作规程', '先找例外，再给建议。')
  await fill('试一句', '要改吗')
  await has('关于「要改吗」')
  await step('模型与能力')
  await press('助手默认')
  await model('DeepSeek R1')
  await press('同范围备选')
  await model('Qwen3 Plus')
  await press('流程诊断第 2 版')
  await fill('项目工作目录', '专用资料夹')
  await step('记忆与权限')
  await press('新增仅私聊')
  await fill('记忆内容', '私密短语青瓷')
  await click('保存记忆')
  await press('新增项目事实')
  await fill('记忆内容', '已批准提案')
  await click('保存记忆')
  await fill('项目知识摘录', '项目摘录甲')
  await fill('检查内容', '检查变更')
  await step(add)
  await has('未启用')
  await save()
  await restore()
  await member('书宁')
  assert.equal(await input('一句话职责'), '比较备选方案')
  assert.equal(await input('工作规程'), '先找例外，再给建议。')
  await step('模型与能力')
  await has('DeepSeek R1')
  await has('Qwen3 Plus')
  assert.equal(await btn('流程诊断第 2 版').getAttribute('aria-pressed'), 'true')
  assert.equal(await input('项目工作目录'), '专用资料夹')
  await step('记忆与权限')
  await has('私密短语青瓷')
  assert.equal(await input('项目知识摘录'), '项目摘录甲')
  assert.equal(await input('检查内容'), '检查变更')
  await step('启用')
  await has('未入项目')
  await grant()
  await esc()
  await member('书宁')
  await press('新话题')
  assert.equal(await p.locator('main .tabs, main header .face').count(), 0)
  await click('本轮记忆')
  await click('私密短语青瓷', dialog)
  await click('完成')
  await click('本轮技能')
  await dialog.locator('.tick').first().click()
  await click('完成')
  await press('切换模型')
  await model('DeepSeek V3.1')
  await send('复核原始流程')
  await click('本轮记录')
  await has('私密短语青瓷')
  await has('流程诊断 · 第 2 版')
  await has('DeepSeek V3.1')
  const initial = await dialog.innerText()
  await close()
  console.log('PASS 三组配置、手动保存重开、独立启用入项授权、私聊临时选模与快照')
  await fill('消息', '改配置时保留')
  await config()
  await split()
  await fill('工作规程', '请优先核算样本。')
  await step('模型与能力')
  await press('流程诊断第 1 版')
  await step('全宽展开')
  assert(!(await mainPane.isVisible()))
  await step('恢复并排')
  await split()
  for (const key of ['Meta+Backslash', 'Control+Backslash']) {
    await p.keyboard.press(key)
    await settle()
    assert(!(await dock.isVisible()))
    assert.equal(await input('消息'), '改配置时保留')
    await p.keyboard.press(key)
    await split()
  }
  await esc()
  assert.equal(await input('消息'), '改配置时保留')
  await click('本轮记录')
  assert.equal(await dialog.innerText(), initial)
  await close()
  await send('验证新规程')
  await has('请优先核算样本。')
  await config()
  await click('工作规程 · 第 2 版')
  await click('恢复第 1 版')
  assert.equal(await input('工作规程'), '先找例外，再给建议。')
  await menu('复制岗位')
  await step('记忆与权限')
  assert(!(await dock.innerText()).includes('私密短语青瓷'))
  assert.equal(await input('项目知识摘录'), '')
  await step('人格与身份')
  await fill('姓名', '小岚')
  await step(add)
  await save()
  const clone = await p.evaluate(() => {
    const t = JSON.parse(localStorage.getItem('Daily.Bots.026.v2')).home,
      b = t.bots.find((b) => b.name === '小岚'),
      s = t.projects[0].seats[b.id]
    return [
      s.grant,
      s.joined,
      s.access.length,
      b.rules.length,
      s.mem.length,
      t.projects[0].threads.filter((q) => q.bot === b.id).length,
    ]
  })
  assert.deepEqual(clone, [false, false, 0, 0, 0, 0])
  await step('启用')
  await esc()
  await press('新建群聊')
  assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), '议题')
  await fill('议题', '群内核查')
  await click('小岚', dialog)
  assert.equal(await dialog.locator('input:checked').count(), 2)
  assert.equal(await input('议题'), '群内核查')
  await click('确认授权并开始讨论')
  assert.equal(await input('消息'), '群内核查')
  await click('本轮记忆')
  await lacks('私密短语青瓷')
  await has('已批准提案')
  await click('完成')
  await config()
  await step('记忆与权限')
  await lacks('私密短语青瓷')
  assert.equal(await btn('新增仅私聊').count(), 0)
  await esc()
  await press('切换模型')
  await model('Qwen3 Plus')
  await press('发出')
  await click('本轮记录')
  await has('仅本轮')
  await lacks('私密短语青瓷')
  await close()
  assert((await btn('切换模型').innerText()).includes('DeepSeek R1'))
  await click('独立复核')
  await click('小岚', dialog)
  await press('复核模型')
  await model('Qwen3 Plus', false)
  await has('与作者属于同一家族')
  await model('动态部署', false)
  await has('无法确认模型家族')
  await model('Claude Sonnet')
  await click('发起复核')
  await has('复核要点')
  await click('书宁 答复')
  await click('小岚', dialog)
  await config()
  await step('记忆与权限')
  await has('只读访问')
  await fill('检查内容', '试建计划')
  assert(await dock.getByRole('switch', { name: '例行计划' }).isDisabled())
  await esc()
  await press('切换模型')
  await p.locator('#scope [data-a="scope:thread"]').click()
  await model('Claude Sonnet')
  await send('请再核实一遍')
  assert((await btn('切换模型').innerText()).includes('Claude Sonnet'))
  await click('小岚 答复')
  await click('书宁', dialog)
  assert((await btn('切换模型').innerText()).includes('DeepSeek R1'))
  console.log(
    'PASS 双快捷键、草稿、规程回滚、历史不变、复制零带入、多人只读授权、群聊私密过滤与逐人覆盖、跨家族复核',
  )

  await click('华沣物流', p.locator('.sidebar'))
  await member('书宁')
  await grant()
  await config()
  await step('记忆与权限')
  await lacks('私密短语青瓷')
  assert.equal(await input('项目知识摘录'), '')
  await esc()
  await press('新话题')
  await press('切换模型')
  await has('Qwen3 8B')
  assert(!(await dialog.innerText()).includes('DeepSeek'))
  await close()
  await click('空白项目', p.locator('.sidebar'))
  await member('书宁')
  await click('复核原始流程', mainPane)
  await config()
  await step('记忆与权限')
  await step('撤销访问')
  await close()
  await has('已授权')
  await step('撤销访问')
  await press('确认撤销访问')
  await esc()
  await fill('消息', '保留')
  assert(await btn('发出').isDisabled())
  await click('授予访问')
  await click('确认授权')
  await demo('模拟断连')
  assert(await btn('发出').isDisabled())
  await demo('恢复连接')
  assert.equal(await input('消息'), '保留')
  await click('本轮记录')
  assert.equal(await dialog.innerText(), initial)
  await close()
  async function disconnect() {
    await click('演示 ▾')
    await click('单个账户断连演练')
    await p.locator('.demo button.line').filter({ hasText: 'DeepSeek R1' }).first().click()
    await esc()
  }
  await disconnect()
  assert(await btn('发出').isDisabled())
  await click('仅本轮改用 Qwen3 Plus')
  assert.equal(await input('消息'), '保留')
  assert(await btn('发出').isEnabled())
  await disconnect()
  console.log('PASS 受限项目、撤权、全量与账户断连、手动备选、恢复不重发、历史未改写')
  await demo('加载示例项目')
  await quick('明远', '配置')
  await step('模型与能力')
  await press('流程诊断第 2 版')
  await layout('个人版本锁定')
  await quick('知微', '配置')
  await step('模型与能力')
  await has('锁定第 1 版')
  await esc()
  await member('明远')
  await press('新建群聊')
  await fill('议题', '三人讨论')
  await click('知微', dialog)
  await click('紫烟', dialog)
  assert.equal(await dialog.locator('input:checked').count(), 3)
  await click('开始讨论')
  assert.equal(await input('消息'), '三人讨论')
  await p.locator('.title').click()
  await config()
  await step('记忆与权限')
  await click('现行退单时限为 48 小时。')
  await click('编辑并锁定')
  assert(await dock.locator('.zone .lucide-lock').count())
  await click('现行退单时限为 48 小时。')
  await click('立即到期')
  await has('已过期')
  await click('现行退单时限为 48 小时。')
  await click('7 天')
  await lacks('已过期')
  await click('分别核对办理、入库和送达时间。')
  await click('批准为通用规则')
  await click('先私下提醒我核对批准人。')
  await click('撤销并拉黑')
  await has('已拉黑')
  await esc()
  await demo('演练一次检查 · 明远')
  await click('演示 ▾')
  assert(await btn('演练一次检查 · 明远').isDisabled())
  await esc()
  await click('退回')
  await fill('需要补充什么', '补签批原件')
  await click('确认退回补充')
  await click('核对退单处理时限', mainPane)
  await click('继续任务')
  await click('另开话题继续')
  await send('补充审批依据')
  await p.locator('.title').click()
  await click('核对退单处理时限', mainPane)
  await has('补签批原件')
  await has('补充审批依据')
  await click('提交工作稿')
  await fill('工作稿内容', '第二稿保留现行办法')
  await click('确认提交工作稿')
  await click('任务列表')
  await click('批准')
  await click('核对退单处理时限', mainPane.locator('.pair>section').last())
  await click('第 1 版')
  await has('保留现行 48 小时标准')
  await close()
  await click('比较两种通知方案')
  await click('开始任务')
  const connector = async (action) => {
    await back()
    await tab('连接器')
    await click(action, p.locator('.item').filter({ hasText: '腾讯会议' }))
    if (action === '撤销项目授权') await press('确认撤销项目授权')
    await tab('Bot')
    await member('明远')
    await click('比较两种通知方案', mainPane)
  }
  await connector('撤销项目授权')
  assert(await btn('继续任务').isDisabled())
  await connector('授权本项目')
  await click('继续任务')
  await config()
  await step('记忆与权限')
  await dock.getByRole('switch', { name: '例行计划' }).click()
  await menu('停用')
  await has('运行中的计划 · 检查退单制度是否有新批复')
  assert(await btn('确认停用').isDisabled())
  await click('知微', dialog)
  await click('确认停用')
  await click('比较两种通知方案', mainPane)
  await has('明远 交给 知微')
  await click('任务列表')
  await has('检查退单制度是否有新批复')
  await save()
  await restore()
  await member('知微')
  await has('比较两种通知方案')
  await click('演示 ▾')
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw Error('simulated failure')
    }
  })
  await click('手动保存演练')
  await has('未完成')
  await lacks('已存档')
  await esc()
  await config()
  for (const action of ['移出项目', '离岗交接']) {
    await menu(action)
    await has('项未结')
    assert(await btn('确认' + action).isDisabled())
    await click('取消')
  }
  await has('比较两种通知方案')
  console.log(
    'PASS 独立锁版、记忆四区与期限、例行去重、跨话题退回与归档、撤权暂停、交接重开、存档失败提示',
  )

  for (const width of [1280, 616, 375]) {
    await p.setViewportSize({ width, height: 810 })
    for (const dark of [false, true]) {
      await open()
      if (width < 850) await press('展开侧栏')
      if (dark) await press('切换主题')
      assert.equal(await p.locator('html.dark').count(), Number(dark))
      await layout('侧栏 ' + width)
      await press('全局设置')
      await layout('设置')
      await close()
      if (width < 850) await press('收起侧栏')
      await layout('名册 ' + width)
      await demo('接入演示服务')
      await press('新建 Bot')
      await split()
      await layout('新建 ' + width)
      await step('岗位模板')
      await layout('模板')
      await step('从零自定义')
      await layout('人格 ' + width)
      await step('模型与能力')
      await layout('能力 ' + width)
      await press('助手默认')
      await layout('选模 ' + width)
      await close()
      await step('记忆与权限')
      await layout('权限 ' + width)
      await step('收起右栏')
      await settle()
      await tab('技能')
      await layout('技能库')
      await tab('连接器')
      await layout('连接器')
      await demo('加载示例项目')
      await member('明远')
      await layout('工作 ' + width)
      await press('新建群聊')
      await layout('组队')
      await close()
      await click('核对退单处理时限', mainPane)
      await layout('任务')
      await config()
      await split()
      await layout('任务并排')
      await esc()
      await settle()
      await press('另开话题继续')
      await send('继续核对')
      await layout('对话 ' + width)
      await click('本轮记录')
      await layout('记录')
      await close()
      await config()
      await split()
      await layout('对话并排 ' + width)
      await step('记忆与权限')
      await layout('记忆 ' + width)
      await step('模型与能力')
      await layout('技能锁版')
      await esc()
      await settle()
      await press('切换模型')
      await layout('临时选模')
      await close()
    }
  }
  await p.goto(new URL('create.html', import.meta.url).href)
  await p.getByLabel('一句话描述工作', { exact: true }).waitFor()
  await split()
  assert.equal(await dock.getByRole('group', { name: '创建方式' }).getByRole('button').count(), 3)
  assert(Number.isFinite(indicator) && indicator >= 3)
  console.log(
    'PASS 创建直达、1280/616/375 浅深色 ' +
      checks +
      ' 个视图无横向溢出，文字最低 ' +
      min.toFixed(2) +
      ':1，选中指示最低 ' +
      indicator.toFixed(2) +
      ':1，语义、禁词、零原生下拉与文本框禁缩放',
  )
  assert.deepEqual(errors, [])
  assert.deepEqual(outside, [])
  console.log('PASS 0 外网请求，0 console/page error · Chrome ' + browser.version())
} catch (error) {
  console.error('Page:', (await text()).slice(-650), 'Errors:', errors)
  throw error
} finally {
  await browser.close()
}
