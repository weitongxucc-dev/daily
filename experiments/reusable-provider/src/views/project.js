import {S,project,visible,selected,context,find,byId,slots,members,spent,reserved,excess,changePolicy,clock,clearTrial,capabilities,variants,choice} from '../state.js'
import {privacy,roles,check,failures,billing,snapshot,familyRisk} from '../contract.js'
import {btn,brand,esc,segments,sub,line,tick,tip,primary,title,foot,icon} from '../ui.js'
import {ModelPicker} from '../picker.js'
export const pages={ledger:'用量与预算',compare:'对比评测',policy:'项目策略'}
const surfaces=[['对话',0,'single'],['群聊',0,'group'],['快捷会议',1,'meeting'],['资料检索',null],['工程工具',2,'single'],['独立复核',3,'review']]
const dollars=n=>'$'+(n/1000).toFixed(n%10?3:2)
const author=p=>p.records[p.reviewTarget-1]?.snap||p.records.findLast(r=>r.status==='已回复'&&r.snap.botId==='planner')?.snap||find(selected(p,0,'single'))
function matrix(p){
  const tiers=Object.keys(privacy)
  const cell=(t,i,room)=>{
    if(i===null)return '<span class="good">本机检索</span>'
    const m=find(selected(p,i,room)),why=check(m,context(p,i,{room,privacyTier:t,author:i===3?author(p):null}))
    if(why)return btn('why:'+why,'暂停','CircleAlert','reason',{ariaLabel:'暂停 · '+failures[why]})
    return `<span class="good" title="${esc(m.accountLabel)}">${m.sourceKind==='local_runtime'&&!m.cloud?(m.routeVerified?'本机':'去向待核验'):m.sourceKind==='custom_gateway'?'网关':'外部'}</span>`
  }
  return `<div class="matrix"><b>工作面</b>${tiers.map(t=>`<b class="${t===p.tier?'current':''}">${privacy[t]}${t===p.tier?'<small>生效中</small>':''}</b>`).join('')}
  ${surfaces.map(([s,i,r])=>`<div>${i===null?s:btn('surface:'+i+':'+r,s,'','link')}${i===null?'':`<small>${esc(find(selected(p,i,r))?.modelId||'未分配')}</small>`}</div>${tiers.map(t=>`<div class="${p.tier===t?'current':''}">${cell(t,i,r)}</div>`).join('')}`).join('')}</div>`
}
export function warning(p){
  const m=find(selected(p,1,'meeting'))
  if(check(m,context(p,1,{room:'meeting'})))return tip('会议研判已暂停。可保留本机笔记，不会补发此前的原话。',true)
  if(!p.voice&&p.tier==='local_offline_only')return tip('项目只允许本机离线。请先开启语音离线，当前不可外发音频。',true)
  if(p.voice&&m.sourceKind==='local_runtime'&&!m.routeVerified&&!m.cloud)return tip('当前仅语音转写离线，研判去向仍需核验。',true)
  if(p.voice&&(!m.routeVerified||m.cloud||m.sourceKind!=='local_runtime'))
    return tip('当前仅语音转写离线，会议研判仍会离开本机',true)
  return p.voice?tip('转写与本轮研判使用本机'):''
}
export function projectView(){
  const p=project()
  return title(pages[S.page],p.name)+(S.page==='ledger'?ledger(p):S.page==='compare'?compare(p):policy(p))
}
function policy(p){
  return `${segments('tier',privacy,p.tier,'项目去向')}
  ${p.tier==='approved_gateway_only'?`<p>${esc(byId(p.gateway)?.accountLabel||'无可用网关')}</p>`:''}
  ${tick('voice','语音离线',p.voice)}${warning(p)}
  ${matrix(p)}
  ${tick('strict','独立复核必须使用不同家族',p.strict)}
  ${foot(btn('go:review','独立复核','ClipboardCheck','outline'))}`
}
function change(t){
  const p=project(),gws=visible(p).filter(m=>m.owner===p.id&&m.sourceKind==='custom_gateway'&&m.routeVerified&&p.allowed.includes(m.connectionId))
  const gw=t==='approved_gateway_only'
  if(gw&&!gws.length)return S.show('尚无核准网关',foot(btn('close','取消'),primary('setup:gateway','添加客户网关')))
  S.gateway=gw?(gws.find(m=>m.connectionId===p.gateway)||gws[0]).connectionId:p.gateway
  S.show('切换为「'+privacy[t]+'」？',`<p>${p.name} · ${p.pending?'进行中的工作将暂停':'无进行中任务'}</p>
  ${gw?segments('gateway',Object.fromEntries(gws.map(m=>[m.connectionId,m.accountLabel+' · '+m.modelId])),S.gateway,'指定网关'):''}
  <div id="affected"></div>${foot(btn('close','取消'),primary('applyTier:'+t,'确认范围'))}`)
  S.preview=()=>{
    const blocked=surfaces.filter(([,i,room])=>i!==null&&check(find(selected(p,i,room)),context(p,i,{room,privacyTier:t,gateway:S.gateway,author:i===3?author(p):null})))
    document.getElementById('affected').innerHTML=tip(blocked.length?'将暂停 · '+blocked.map(([s,i])=>s+'（'+members[i]+'）').join('、'):'已分配工作均在范围内',!!blocked.length)
  }
  S.preview()
}
const metered=r=>!['subscription','local_compute'].includes(r.snap.billingBucket)
export function charge(bucket,amount){
  if(bucket==='subscription')return '原工具额度 · 不新增支出'
  if(bucket==='local_compute')return '设备耗用 · 不折算美元'
  if(amount==null)return bucket==='client_billed'?'客户结算金额待确认':'待确认'
  return dollars(amount)
}
export function totals(rows){
  const known=rows.reduce((a,r)=>a+(metered(r)?r.amount??0:0),0)
  const missing=rows.filter(r=>metered(r)&&r.amount==null).length
  const count=new Set(rows.filter(r=>r.accepted&&!r.review&&r.room!=='eval').map(r=>r.version)).size
  const buckets=new Set(rows.map(r=>r.snap.billingBucket))
  const reason=missing?'费用待确认':buckets.size>1?'口径不可比':buckets.has('subscription')?'按订阅额度记录，不折算美元':
    buckets.has('local_compute')?'设备耗用，不折算美元':!count?'尚无验收成果':''
  return {known,missing,count,avg:reason?null:known/count,reason}
}
const stat=(k,v)=>`<div class="stat"><span>${k}</span><b>${v}</b></div>`
function ledger(p){
  const sum=totals(p.records), used=spent(p)+reserved(p)
  return `<div class="row">${sub('已知费用 '+dollars(spent(p))+' / '+dollars(p.budget),'并发预留 '+dollars(reserved(p)))}
  ${btn('budget','调整预算','Wallet','outline')}</div><progress max="${p.budget}" value="${used}"></progress>
  <h2>费用来源</h2>
  ${Object.entries(billing).map(([key,t])=>{
    const rows=p.records.filter(r=>r.snap.billingBucket===key),summary=totals(rows)
    return stat(t+' · '+rows.length+' 次',!rows.length?'—':charge(key,summary.missing?null:summary.known))
  }).join('')}
  ${stat('每份合格成果平均成本',sum.reason||dollars(sum.avg))}
  <p>验收 ${sum.count} 份 · 费用待确认 ${sum.missing} 笔</p>
  <h2>调用记录</h2>${p.records.slice().reverse().map(r=>line('trace:'+r.version,brand(r.snap.providerBrand),esc(r.snap.modelId),esc(r.time+' · '+r.status),charge(r.snap.billingBucket,r.amount))).join('')||'<p>暂无调用</p>'}`
}
const gold=[1,1,0,1,0,0,1,0]
const candidates=p=>visible(p).flatMap(variants).filter(m=>m.healthState==='capability_verified'&&!check(m,context(p,0,{overrideScope:'turn_once'})))
function pair(p){
  const list=candidates(p)
  return p.pair?p.pair.map(sel=>sel&&list.find(m=>m.connectionId===sel.connectionId&&m.modelId===sel.modelId)):[list[0],list.find(m=>m.connectionId!==list[0]?.connectionId)||list[1]]
}
function compare(p){
  const items=pair(p),trial=p.trial
  return `<div class="row wrap">${sub('退单核对 · 第二版','脱敏样本 8 条 · 异常 4 条 · 正常 4 条')}
    ${primary('evaluate','开始评测',!items[0]||!items[1])}</div>
    ${S.demo&&p.id==='a'?tick('restricted','加入《现行制度》· 仅本机检索',p.restricted):''}
    <div class="comparison" id="results">${['模型 A','模型 B'].map((t,i)=>{
      const m=items[i],result=trial?.[i]
      return `<section><h3>${t}</h3>
      ${btn('comparePick:'+i,(m?brand(m.providerBrand):icon('Plus'))+sub(esc(m?.modelId||'选择模型'),esc(m?.accountLabel))+icon('ChevronDown'),'','model')}
      <small>${m?billing[m.billingBucket]:'未选择'}</small>
      ${stat('漏检',result?result.fn+' / 4':'—') }${stat('误报',result?result.fp+' / 4':'—')}
      ${stat('总耗时',result?result.seconds+' 秒':'—') }${stat('单样本',result?esc(result.cost):'—')}</section>`
    }).join('')}</div>
    <div id="evalError" role="alert"></div>
    ${candidates(p).length<2?tip('可选部署不足两个',true)+btn('go:services','管理连接','Settings'):''}
    ${trial&&items[1]?foot(btn('candidatePick','在对话中使用模型 B','ArrowRight','outline')):''}`
}
function comparePick(p,i,anchor){
  const items=pair(p)
  ModelPicker({anchor,models:candidates(p).map(m=>({...m,capabilities:capabilities(m),efforts:[]})),
    context:context(p,0),current:items[i],label:'模型 '+(i?'B':'A'),scopeKeys:['turn_once'],
    onApply:sel=>{
      if(!items[i]||items[i].modelId!==sel.modelId||items[i].connectionId!==sel.connectionId)clearTrial(p)
      const next=[0,1].map(j=>items[j]?choice(items[j]):null)
      next[i]=sel;p.pair=next;S.paint()
    }})
}
function evaluate(p){
  const items=pair(p)
  const block=items[0]===items[1]?'请选择两个不同部署':p.restricted?'原文仅限本机检索，请排除后继续':
    p.pending?'in_progress':items.map(m=>check(m,context(p,0,{overrideScope:'turn_once',pendingWrite:p.unknown,overBudget:excess(p,64)}))).find(Boolean)
  if(block){document.getElementById('evalError').innerHTML=tip(failures[block]||block,true);return}
  p.pair=items.map(choice)
  p.trial=items.map(m=>{
    const id=m.connectionId,variant=m.modelId==='DeepSeek V3.1'?2:({ds:0,team:1,ali:2,review:1,engine:0,local:1})[id]??2
    const answers=[[1,0,0,1,0,0,1,0],[1,1,1,1,0,0,1,0],[1,1,0,0,0,0,1,1]][variant]
    const snap=snapshot(m,context(p,0,{overrideScope:'turn_once'}),{effort:'标准',overrideScope:'turn_once'})
    const amount=['estimated','api_actual'].includes(m.billingBucket)?[32,16,24][variant]:null
    p.records.push({snap,version:p.records.length+1,room:'eval',text:'退单核对 · 第二版 × 8',time:clock(),status:'评测完成',amount})
    return {id,name:m.modelId,label:m.accountLabel,seconds:[12,9,15][variant],cost:charge(m.billingBucket,amount==null?null:amount/8),
      fn:gold.filter((v,i)=>v&&!answers[i]).length,fp:gold.filter((v,i)=>!v&&answers[i]).length}
  })
  S.paint()
}
export function projectEvent(a,k,hit){
  const p=project()
  switch(a){
    case 'tier':return change(k)
    case 'gateway':
      for(const b of hit.parentElement.children)b.setAttribute('aria-pressed',String(hit===b))
      S.gateway=k;return S.preview()
    case 'why':return S.show('暂停原因',tip(failures[k],true))
    case 'applyTier':p.tier=k;p.gateway=S.gateway;S.close();changePolicy(p,'项目范围已调整')
      if(p.pair&&pair(p).some(m=>!m)){clearTrial(p);p.pair=null}break
    case 'voice':case 'strict':p[a]=hit.checked;changePolicy(p,'项目规则已调整');break
    case 'budget':return S.show('调整项目预算',`<label>上限（美元）<input type="number" id="limit" min="0.01" max="100000" step="0.01" value="${p.budget/1000}" required autofocus></label>${foot(btn('close','取消'),primary('setLimit','确认调整'))}`)
    case 'setLimit':{
      const el=document.getElementById('limit')
      if(!el.reportValidity())return
      p.budget=Math.round(+el.value*1000);changePolicy(p,'预算已调整');S.close();break
    }
    case 'hold':if(excess(p,k*1000))S.notice='预留被拦截 · '+[...p.held.map(n=>n/1000),k].join(' + ')+' 加已知费用超过 '+p.budget/1000+' 美元。'
      else p.held.push(k*1000)
      break
    case 'release':p.held=[];break
    case 'math':{
      const rows=Array.from({length:100},(_,i)=>({amount:4,version:i,accepted:i>=98,review:i===97,snap:{billingBucket:'api_actual'}}))
      const sum=totals(rows)
      return S.show('精度演算',stat('0.004 × 100',dollars(sum.known))+stat('失败与返工 97 次 · 复核 1 次 · 验收 2 份',dollars(sum.avg)))
    }
    case 'restricted':p.restricted=hit.checked;clearTrial(p);break
    case 'comparePick':return comparePick(p,+k,hit)
    case 'evaluate':return evaluate(p)
    default:return false
  }
  S.paint()
}
