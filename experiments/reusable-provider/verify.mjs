import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {resolve as path,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {check,resolve,ModelSelectionContract as contract,snapshot,scopes,roles,health} from './src/contract.js'
import {reset,S,project,byId,context,choice,start,stop,restoreSession,deployment} from './src/state.js'
import {totals,charge} from './src/views/project.js'

process.chdir(dirname(fileURLToPath(import.meta.url)))
const common=execFileSync('git',['rev-parse','--git-common-dir'],{encoding:'utf8'}).trim()
const {chromium}=createRequire(path(common,'../apps/desktop/package.json'))('playwright-core')
const url=new URL('index.html',import.meta.url).href
reset(true)
const ctx=context(project(),0),m=byId('ds')
const frozen=snapshot(m,ctx,{...choice(m),overrideScope:'turn_once'})
assert(Object.isFrozen(frozen))
for(const key of contract.executionSnapshot)assert(Object.hasOwn(frozen,key))
assert.equal(Object.keys(health).length,9)
for(const [i,scope] of Object.keys(scopes).entries()){
  const layers=Object.fromEntries(Object.keys(scopes).slice(i).map(k=>[k,choice(m)]))
  assert.equal(resolve(layers).overrideScope,scope)
}
assert.equal(check(m,{...ctx,roleSlot:'engineering_exec'}),'missing_capability')
assert.equal(check(m,{...ctx,roleSlot:'independent_review',author:frozen}),'self_review')
assert.equal(check(byId('gw'),{...ctx,privacyTier:'approved_gateway_only',gateway:'other'}),'scope_blocked')
assert.equal(check(byId('local'),{...ctx,localSearchOnly:true}),'material_blocked')
assert.equal(check({...byId('local'),cloud:true},{...ctx,privacyTier:'local_offline_only'}),'scope_blocked')
const rows=Array.from({length:100},(_,i)=>({amount:4,version:i,snap:m,accepted:i>96,review:i===97}))
assert.deepEqual(totals(rows),{known:400,missing:0,count:2,avg:200,reason:''})
assert.equal(totals([...rows,{snap:m,amount:null}]).avg,null)
assert.equal(totals([]).avg,null)
console.log('PASS contract · 9 health states, 5 layers, immutable snapshot, independent author, scope, cost')
assert.equal(ctx.overrideScope,'bot_project_default')
assert.equal(deployment('x','deepseek','新账户').modelFamily,'unknown')
assert(frozen.familySource)
assert.equal(check(m,{...ctx,overrideScope:'corrupt'}),'invalid_selection')
const saved=JSON.stringify(S)
for(const corrupt of [
  v=>v.projects[0].overrides['bot_project_default:0'].overrideScope='global_role_default',
  v=>v.projects[0].draft.single={},
  v=>v.models[0].alternates[0].efforts={}
]){
  const copy=JSON.parse(saved)
  corrupt(copy)
  assert.throws(()=>restoreSession(JSON.stringify(copy)))
  assert.equal(JSON.stringify(S),saved)
}
assert.equal(start(project(),0,'single','x'),null)
assert.equal(start(project(),0,'single','x'),'in_progress')
project().trial=[{id:'ali'}];stop(project(),'停止');assert.equal(project().trial[0].id,'ali')
for(const [bucket,message,reason] of [
 ['subscription','原工具额度 · 不新增支出','按订阅额度记录，不折算美元'],
 ['local_compute','设备耗用 · 不折算美元','设备耗用，不折算美元'],
 ['client_billed','客户结算金额待确认','费用待确认'],['unknown','待确认','费用待确认']]){
  assert.equal(charge(bucket,null),message)
  const result=totals([{snap:{billingBucket:bucket},amount:null,accepted:true,version:1}])
  assert.equal(result.missing,Number(reason==='费用待确认'));assert.equal(result.reason,reason);assert.equal(result.avg,null)
}
assert.equal(totals([...rows,{amount:1,snap:{billingBucket:'estimated'}}]).reason,'口径不可比')
console.log('PASS billing buckets, family evidence, self_review, in_progress, retained comparison')
const browser=await chromium.launch({channel:'chrome',headless:true})
const p=await browser.newPage({viewport:{width:1280,height:900}})
p.setDefaultTimeout(4000)
const errors=[],external=[]
p.on('pageerror',e=>errors.push(e.message))
p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
p.on('request',r=>{if(r.url()!==url&&!r.url().startsWith('data:'))external.push(r.url())})
await p.route('**/*',r=>r.request().url()===url?r.continue():r.abort())
const el=s=>p.locator(s)
const act=a=>el(`[data-a="${a}"]:visible`).first()
const hit=async(...actions)=>{
  for(const a of actions){
    const menu=el(`dialog.menu[open] [data-a="${a}"]`)
    await (await menu.count()?menu:act(a)).click()
  }
}
const has=async text=>assert((await el('body').innerText()).includes(text),`missing ${text}`)
const absent=async text=>assert(!(await el('body').innerText()).includes(text),`unexpected ${text}`)
const demo=async()=>{await p.reload();await hit('demoMenu','demo')}
const test=async(id,t)=>{
  await hit('test:'+id)
  await has('检测中')
  await p.waitForFunction(()=>document.querySelector('#checking')?.textContent!=='检测中…')
  assert((await el('.detail').innerText()).includes(t),t)
}
async function choose(q,scope,effort){
  if(scope)await hit('scope:'+scope)
  await el('#find').fill(q)
  await el('.option:enabled').first().click()
  if(effort)await hit('effort:'+effort)
  await hit('apply')
}
const openChat='pick:0:single:'
const setTier=async t=>hit('tier:'+t,'applyTier:'+t)
let min=Infinity,samples=0,indicator=Infinity,groups=0
let rowInk=Infinity,rowBar=Infinity,hovers=0
async function layout(name){
  const report=await p.evaluate(()=>{
    const issues=[]
    const rgb=c=>c.match(/[0-9.]+/g).map(Number)
    const lum=rgb=>rgb.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
      .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)
    let min=Infinity,count=0
    for(const node of document.querySelectorAll('body,body *')){
      if(!(node instanceof HTMLElement)||!node.getClientRects().length)continue
      const bounds=node.getBoundingClientRect()
      if(bounds.left< -1||bounds.right>innerWidth+1||node.scrollWidth>node.clientWidth+1&&node.clientWidth&&!node.matches('textarea,input,select,.ell'))
        issues.push(['overflow',node.tagName,node.className,node.scrollWidth,node.clientWidth,bounds.left,bounds.right])
      if(![...node.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&!node.matches('input,select,textarea'))continue
      if(node.matches('option,script,style'))continue
      let ancestor=node,bg
      while(ancestor){
        bg=rgb(getComputedStyle(ancestor).backgroundColor)
        if(bg.length===3||bg[3]===1)break
        ancestor=ancestor.parentElement
      }
      const fg=lum(rgb(getComputedStyle(node).color)),back=lum(bg)
      const ratio=(Math.max(fg,back)+.05)/(Math.min(fg,back)+.05)
      count++;min=Math.min(ratio,min)
      if(ratio<4.5)issues.push(['contrast',node.tagName,node.className,node.textContent.slice(0,20),ratio])
    }
    const live=s=>[...document.querySelectorAll(s)].filter(n=>n.getClientRects().length)
    const background=n=>{
      for(let v=n;v;v=v.parentElement){
        const c=rgb(getComputedStyle(v).backgroundColor)
        if(c.length===3||c[3]===1)return lum(c)
      }
    }
    let contrast=Infinity,groups=0,ink=Infinity,bar=Infinity
    const contrastOf=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05)
    if(live('select').length||live('textarea').some(n=>getComputedStyle(n).resize!=='none'))issues.push('native controls')
    if(/模拟|演练|预留 25|释放预留|env:|样板|虚构/.test(document.body.innerText))issues.push('demo leakage')
    for(const group of live('.segments,#brands')){
      const buttons=[...group.querySelectorAll('button')]
      if(group.getAttribute('role')!=='group'||!group.getAttribute('aria-label')||buttons.some(n=>!['true','false'].includes(n.getAttribute('aria-pressed'))))issues.push('aria group')
      if(buttons.filter(n=>n.ariaPressed==='true').length!==1)issues.push('missing active choice')
    }
    for(const nav of live('nav[aria-label="设置导航"],#connections,.segments[aria-label="默认范围"]')){
      if(nav.querySelectorAll('[aria-current=page]').length!==1)issues.push('missing aria-current')
    }
    for(const selected of live('[aria-pressed=true],[aria-current=page]')){
      const peer=[...selected.parentElement.children].find(n=>n!==selected&&n.tagName==='BUTTON'&&n.getClientRects().length&&!n.disabled)
      const a=background(selected),b=background(peer||selected.parentElement)
      let ratio=contrastOf(a,b)
      if(selected.matches('nav button,.account,#brands button,#choices button,.menu button')){
        const mark=getComputedStyle(selected,'::before'),style=getComputedStyle(selected)
        const color=rgb(mark.backgroundColor)
        if(mark.content==='none'||mark.display==='none'||mark.visibility!=='visible'||mark.opacity!=='1'||
           parseFloat(mark.width)!==3||!(parseFloat(mark.height)>=12)||mark.left!=='0px'||color.length!==3)
          issues.push(['missing selection bar',selected.dataset.a])
        const accent=lum(color)
        ratio=Math.min(contrastOf(accent,a),contrastOf(accent,b))
        const text=contrastOf(lum(rgb(style.color)),a)
        if(text<=12||ratio<=6||style.fontWeight!=='600')issues.push(['row contrast',selected.dataset.a,text,ratio,style.fontWeight])
        ink=Math.min(ink,text);bar=Math.min(bar,ratio)
      }
      groups++;contrast=Math.min(contrast,ratio)
      if(ratio<3)issues.push(['selection contrast',selected.dataset.a,ratio])
    }
    return {issues,count,min,contrast,groups,ink,bar}
  })
  assert.deepEqual(report.issues,[],name+' '+JSON.stringify(report.issues.slice(0,4)))
  assert(report.count>0&&report.min>=4.5)
  min=Math.min(min,report.min);samples+=report.count;indicator=Math.min(indicator,report.contrast);groups+=report.groups
  rowInk=Math.min(rowInk,report.ink);rowBar=Math.min(rowBar,report.bar)
}
async function hoverSelected(selector){
  const target=el(selector)
  const colors=()=>target.evaluate(n=>{
    const style=getComputedStyle(n)
    return [style.backgroundColor,style.color,getComputedStyle(n,'::before').backgroundColor]
  })
  await p.mouse.move(1,1)
  const normal=await colors()
  await target.hover()
  assert(await target.evaluate(n=>n.matches(':hover')),selector)
  assert.deepEqual(await colors(),normal,selector+' hover changed selection colors')
  await layout(selector+' hover')
  hovers++
}
const simulate=a=>hit('demoMenu',a)
const focus=async a=>{
  await p.waitForFunction(k=>document.activeElement?.dataset.a===k,a)
  assert.equal(await p.evaluate(()=>document.activeElement.dataset.a),a)
}
async function pickerBounds(a){
  const trigger=await act(a).boundingBox(),box=await el('.picker').boundingBox()
  const gap=Math.min(Math.abs(trigger.y-box.y-box.height),Math.abs(box.y-trigger.y-trigger.height))
  assert(gap<=8&&box.x<trigger.x+trigger.width&&box.x+box.width>trigger.x,JSON.stringify({trigger,box}))
  assert(box.y>=0&&box.y+box.height<=p.viewportSize().height)
  const width=p.viewportSize().width
  const x=trigger.x+trigger.width/2<width/2?trigger.x:trigger.x+trigger.width-box.width
  assert(Math.abs(box.x-Math.max(8,Math.min(width-box.width-8,x)))<1)
  const result=await el('#brands').evaluate(n=>{
    n.scrollTop=n.scrollHeight
    const r=n.getBoundingClientRect(),last=n.lastElementChild.getBoundingClientRect()
    return [r.width,last.top>=r.top&&last.bottom<=r.bottom-4,last.left>=r.left&&last.right<=r.right]
  })
  assert.deepEqual(result,[44,true,true])
}
const settings=async a=>{
  if(!await act('go:'+a).count())await hit('nav')
  await hit('go:'+a)
}
try{
  console.log('Chrome '+browser.version()+' · file://')
  await p.goto(url);await has('连接第一个模型');await absent('澄川制造')
  assert.equal(await el('input').count(),0)
  await hit('skip','go:settings','add:provider_api')
  assert.equal(await el('#modal').evaluate(n=>n.offsetWidth),652)
  await focus('setup:deepseek')
  await hit('setup:qwen');await el('#alias').fill('测试账户')
  await hit('create');await has('请先选择地区')
  await hit('area:新加坡','auth:env');await el('#allow').check()
  await layout('setup')
  await hit('create');await has('已配置未测');await has('环境变量凭据');await has('新加坡')
  await test('new1','文本测试通过');await test('new1','能力已核验')
  await hit('assign:new1','pick:0:single:global_role_default')
  await choose('测试账户')
  await hit('go:chat')
  await el('#draft').fill('核对这条发言')
  await hit('send');await has('已发出');await simulate('ack');await has('已接收')
  await simulate('receive');await has('已回复');await hit('trace:1');await has('无引用')
  await p.reload();await hit('add:local_runtime','setup:vllm','create');await has('账户别名')
  await el('#alias').fill('受管服务');await hit('create');await has('安全地址')
  await el('#address').fill('https://inference.example.invalid')
  await el('#model').fill('审阅部署');await hit('create');await has('inference.example.invalid')
  console.log('PASS empty, direct settings, preset focus, regional credentials, 4 receipt stages, vLLM')
  await demo()
  assert.equal(await el('nav').evaluate(n=>n.offsetWidth),200)
  assert.equal(await el('.master').evaluate(n=>n.offsetWidth),252)
  assert.equal(await el('.account.child').count(),2)
  await hit('enableModel:2');assert.equal(await act('enableModel:2').getAttribute('aria-checked'),'true')
  await hit('enableModel:2','confirmImpact')
  await hit('more:ds','rename:ds');await el('#newName').fill('个人专用');await hit('saveName:ds');await has('个人专用')
  await hit('expand:lm');await has('未载入');await test('lm','已载入')
  await hit('expand:local','cloud');await has('未核验')
  await hit('expand:missing');await has('未发现')
  await hit('expand:detect');await has('已检测工具')
  await hit('expand:login');await has('待登录');await test('login','已配置未测')
  await simulate('outcome:auth_expired');await test('login','凭据失效')
  await test('login','已配置未测');await test('login','文本测试通过');await test('login','能力已核验')
  await hit('go:defaults')
  for(const [i,slot] of Object.values(roles).entries()){
    await has(slot)
    const a=`pick:${i}:${i===3?'review':'single'}:global_role_default`
    await hit(a);await pickerBounds(a)
    await choose(['DeepSeek R1','Qwen3 Plus','Codex','Claude Sonnet'][i]);await focus(a)
  }
  await hit('tab:1','pick:0:single:project_role_default');await choose('DeepSeek R1')
  console.log('PASS grouped services, 200/252px settings, rename, model switch, local engines, all roles')
  await demo();await hit('go:chat',openChat)
  await p.keyboard.press('Escape');await focus(openChat)
  for(const scope of ['bot_project_default','thread','turn_once']){
    await hit(openChat);await choose('DeepSeek R1',scope,'2');await focus(openChat)
    await has(scopes[scope])
  }
  await hit(openChat,'follow');await focus(openChat);await has('当前会话')
  await hit(openChat);await choose('Qwen3 Plus','turn_once');await focus(openChat)
  await hit('send');await simulate('receive');await hit('trace:1');await has('仅本轮');await has('当前会话');await has('会议记录 · 时限提议')
  await hit('panel','reviewVersion:1','pick:3:review:');await choose('Qwen3 Plus')
  await has('知悉并普通复核')
  await hit('go:policy');await el('#strict').check()
  await hit('go:review');await has('复核已暂停');assert(await act('send').isDisabled())
  await hit('pick:3:review:');await el('#find').fill('动态部署');await has('无法确认模型家族')
  assert(await el('.option').first().isDisabled())
  await choose('Claude Sonnet')
  await hit('send');await simulate('receive');await hit('accept:1','go:settings','go:ledger');await has('验收 1 份')
  await demo();await hit('go:chat','send');await simulate('receive')
  await hit('reviewVersion:1','pick:3:review:');await choose('DeepSeek R1')
  await hit('send');await simulate('receive');await simulate('save')
  const stored=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('daily.025.demo')))
  const review=stored.projects[0].records[1]
  assert(review.acknowledgedRisk===true&&review.snap.acknowledgedRisk===true)
  await hit('trace:2');await has('已知悉')
  console.log('PASS picker anchor, effort, 5 scopes, focus after apply/follow/Esc, review strict/unknown, persisted acknowledgement')
  await demo();await hit('go:policy')
  await el('.reason').first().focus();await p.keyboard.press('Enter');await has('暂停原因');await hit('close')
  await el('#voice').check();await has('当前仅语音转写离线，会议研判仍会离开本机')
  await setTier('approved_gateway_only')
  await hit('go:chat');await has('超出项目允许的去向')
  await hit(openChat);await choose('澄川专属')
  await el('#material').check();await has('不能交给模型');assert(await act('send').isDisabled())
  await hit('exclude','send');await simulate('receive');await has('未核对制度')
  await hit('go:policy');await setTier('local_offline_only')
  await hit('go:chat',openChat);await choose('本机模型')
  await el('#draft').fill('检查本机材料');await hit('send','grant:0');await has('迟到结果隔离')
  await hit('grant:0','projects','project:1','go:services');await absent('澄川专属')
  await hit('go:chat');await absent('检查本机材料')
  await simulate('save');await p.reload();await absent('澄川制造')
  await simulate('resume');await hit('projects','project:0','go:chat');await has('检查本机材料')
  await p.evaluate(()=>sessionStorage.setItem('daily.025.demo','{"models":false}'))
  await simulate('resume');await has('暂存进度损坏');await hit('close');await has('检查本机材料')
  console.log('PASS keyboard reasons, voice, gateway, exclusion, revoke, project isolation, reopen, corrupt data rejection')
  await demo();await hit('go:chat',openChat);await choose('DeepSeek V3.1')
  await simulate('rate');await hit('send')
  await has('限流或额度不足');await hit('fallback');await el('#find').fill('团队账户')
  await el('.option:enabled').first().click();await has('确认备选');await hit('apply')
  assert((await el('#draft').inputValue()).length>0);await absent('已发出')
  await hit('send');await simulate('disconnect');await has('结果待核对');assert(await act('send').isDisabled())
  await hit('checkReceipt','reconcile:written');await has('已人工核对');await has('外部已写入')
  await simulate('save')
  assert(await p.evaluate(()=>!!JSON.parse(sessionStorage.getItem('daily.025.demo')).projects[0].records[0].reconciledAt))
  await demo();await hit('go:chat','send','go:settings','power:ds')
  await has('进行中任务 1');await has('安全改绑');await el('#move1').check()
  await hit('confirmImpact');await has('已停用')
  await hit('go:chat');await has('已暂停');await has('DeepSeek V3')
  await hit('trace:1');await has('DeepSeek R1')
  await hit('panel','go:settings','more:ds','delete:ds','confirmImpact')
  assert.equal(await act('expand:ds').count(),0)
  await demo();await hit('more:ds','delete:ds','confirmImpact','go:chat');await has('原连接已停用或删除')
  console.log('PASS explicit fallback, no replay, timestamped reconciliation, selective rebind, unchanged snapshots, removed binding')
  await demo();await hit('go:compare')
  await el('#restricted').check();await hit('evaluate');await has('仅限本机检索，请排除')
  await el('#restricted').uncheck()
  await hit('comparePick:1');await choose('Codex');await focus('comparePick:1')
  await hit('evaluate');await has('原工具额度 · 不新增支出')
  await hit('go:chat','send','stop','go:settings','go:compare');await has('原工具额度 · 不新增支出')
  await hit('comparePick:1');await choose('本机模型');await has('请重新评测')
  await hit('evaluate');await has('设备耗用 · 不折算美元')
  for(const text of ['漏检','误报','总耗时','单样本'])await has(text)
  await hit('candidatePick','apply');await has('Qwen3 8B');await hit('go:settings','go:ledger')
  await has('口径不可比');await has('费用待确认 0 笔')
  await simulate('math');await has('$0.40');await has('$0.20');await hit('close')
  for(const hold of [25,25,15])await simulate('hold:'+hold)
  await has('预留被拦截');await has('25 + 25 + 15')
  await simulate('release');await hit('budget')
  await el('#limit').fill('0.01');await hit('setLimit','go:chat');await el('#draft').fill('额度检查');await hit('send')
  await has('超过可用预算')
  console.log('PASS comparison isolation, bucket labels, 0.004 × 100 = 0.40, 25 + 25 + 15 > 60, budget guard')
  await demo();await hit('go:policy','surface:1:meeting');await choose('本机模型','thread')
  await el('#voice').check();await has('转写与本轮研判使用本机')
  await hit('go:chat','room:meeting');await el('#draft').fill('转写测试');await hit('send','go:policy')
  await setTier('local_offline_only');await hit('go:chat');await has('迟到结果隔离')
  await demo();await hit('go:chat','send');await simulate('receive')
  await el('#draft').fill('第二版');await hit('send');await simulate('receive')
  await hit('reviewVersion:1');await has('分析稿 · 第 1 版')
  await hit('send');await simulate('receive');await hit('accept:1','go:settings','go:ledger');await has('验收 1 份')
  console.log('PASS in-flight policy tightening and explicit review version')
  for(const width of [1280,616,375]){
    await p.setViewportSize({width,height:800})
    for(const theme of ['light','dark']){
      await p.reload()
      if(theme==='dark')await hit('theme')
      assert.equal(await el('body').evaluate(b=>b.classList.contains('dark')),theme==='dark')
      await layout('start');await hit('add:provider_api');await layout('preset');await hit('close')
      await simulate('demo');await layout('connections');await hit('expand:ds');await layout('details')
      if(width===1280){
        await hoverSelected('nav [aria-current=page]')
        await hoverSelected('.account[aria-current=page]')
      }
      await hit('power:ds');await layout('impact');await hit('close')
      await settings('defaults');await layout('defaults')
      if(width===1280)await hoverSelected('[data-a="go:defaults"]')
      await hoverSelected('[data-a="tab:0"]')
      await hit('go:chat');await layout('chat')
      if(width===1280)assert.equal(await el('nav [aria-current=page]').getAttribute('data-a'),'room:single')
      await hit(openChat);await pickerBounds(openChat);await layout('picker')
      for(const parent of ['#brands','#choices','#scope','#pref'])await hoverSelected(parent+' [aria-pressed=true]')
      await p.keyboard.press('Escape')
      await hit('go:policy');await layout('policy')
      if(width===1280)await hoverSelected('[data-a="go:policy"]')
      await hoverSelected('[data-a="tier:standard"]')
      await settings('compare');await hit('evaluate');await layout('compare')
      if(width===1280)await hoverSelected('[data-a="go:compare"]')
      await settings('ledger');await layout('ledger')
      if(width===1280)await hoverSelected('[data-a="go:ledger"]')
    }
    console.log('PASS '+width+'px light / dark · no overflow')
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  assert(groups>0&&indicator>=3)
  assert(Number.isFinite(rowInk)&&Number.isFinite(rowBar)&&hovers>0)
  console.log('PASS '+hovers+' hover checks · row text min '+rowInk.toFixed(2)+':1 · 3px indicator min '+rowBar.toFixed(2)+':1')
  console.log('PASS text min '+min.toFixed(2)+':1 ('+samples+'), selected min '+indicator.toFixed(2)+':1 ('+groups+'), ARIA')
  console.log('PASS no native select, resize handles, demo leakage, clipped last brand or detached picker')
  console.log('PASS external requests 0 · console errors 0 · page errors 0')
} finally {
  await browser.close()
}
