import {S,project,visible,selected,context,find,byId,slots,members,layers,capabilities,changePolicy,start,stop,choice,invalidate,clock,variants} from '../state.js'
import {privacy,roles,check,failures,billing,scopes,familyRisk,resolve} from '../contract.js'
import {btn,ib,brand,esc,sub,line,tick,tip,primary,segments,title,foot,icon,face} from '../ui.js'
import {ModelPicker} from '../picker.js'
import {warning} from './project.js'
const roomNames={single:'单聊',group:'群聊',meeting:'快捷会议',review:'独立复核'}
const avatars=[1,2,6,5]
const defaultScopes=['global_role_default','project_role_default']
const lastDraft=p=>p.records[p.reviewTarget-1]||p.records.findLast(r=>r.status==='已回复'&&r.snap.botId==='planner')
function limitedSelection(p,i,room,scope){
  const map=layers(p,i,room), keys=Object.keys(scopes)
  return resolve(Object.fromEntries(keys.slice(keys.indexOf(scope)).map(k=>[k,map[k].target[map[k].key]])))
}
function modelButton(p,i,room,scope){
  const sel=scope?limitedSelection(p,i,room,scope):selected(p,i,room),m=find(sel)
  return btn(`pick:${i}:${room}:${scope||''}`,`${m?brand(m.providerBrand,17):icon('Plus')}${sub(esc(m?.modelId||(sel?'原连接已停用或删除':'选择模型')),esc([m?.accountLabel,scopes[sel?.overrideScope],scope&&m?billing[m.billingBucket]:null].filter(Boolean).join(' · ')))}${icon('ChevronDown')}`,'','model')
}
function pick(anchor,i,room,scope,proposed,backup=false){
  const p=project(),author=room==='review'?lastDraft(p)?.snap:null
  const models=visible(p).flatMap(variants).filter(m=>!backup||m.connectionId!==selected(p,i,room)?.connectionId).map(m=>({...m,capabilities:capabilities(m)}))
  const c=context(p,i,{author,room})
  const onApply=sel=>{
    if(sel&&check(find(sel),{...c,overrideScope:sel.overrideScope}))return
    const {target,key}=layers(p,i,room)[sel.overrideScope]
    target[key]=sel
    S.proposed=null
    S.notice=backup?'备选已就绪，请手动发送':''
    p.rate=false
    S.paint()
    if(S.page==='compare'){p.room='single';S.go('chat')}
  }
  ModelPicker({anchor,models,context:c,label:scope&&defaultScopes.includes(scope)?roles[slots[i]]:members[i]+' · '+roomNames[room],
    current:proposed||limitedSelection(p,i,room,scope||'turn_once'),initialScope:scope||'turn_once',
    scopeKeys:scope?[scope]:['turn_once','thread','bot_project_default'],confirmLabel:backup?'确认备选':'应用选择',
    onApply,onFollow:backup?null:k=>{
      const {target,key}=layers(p,i,room)[k]
      delete target[key];S.paint()
    },onManage:()=>S.go('services')})
}

function showLatest(){
  S.paint()
  const scroll=document.querySelector('.scroll')
  if(S.page==='chat')scroll.scrollTop=scroll.scrollHeight
}
function send(acknowledgedRisk){
  const p=project(),room=p.room,i=room==='review'?3:room==='meeting'?1:0
  const author=i===3?lastDraft(p):null
  const text=author?'复核第 '+author.version+' 版':p.draft[room]?.trim()
  if(p.pending||i===3&&!author)return
  if(!text){S.notice='请先输入本轮问题。';S.paint();document.getElementById('draft')?.focus();return}
  const m=find(selected(p,i,room))
  if(p.rate&&m&&!check(m,context(p,i,{pendingWrite:p.unknown,localSearchOnly:p.limited[room],author:author?.snap}))){
    const account=byId(m.connectionId)
    account.healthState='rate_limited_or_quota';p.rate=false;invalidate(account)
  }
  const error=start(p,i,room,text,{author:author?.snap,acknowledgedRisk})
  if(error)S.notice=failures[error]
  else {
    if(author)p.records.at(-1).review=author.version
    p.draft[room]=''
    p.excluded[room]=false
  }
  if(error)S.paint();else showLatest()
}
function receive(p){
  const r=p.records[p.pending-1]
  if(!r)return
  const m=find(r.snap),i=slots.indexOf(r.snap.roleSlot)
  if(r.snap.grantVersion!==p.version||check(m,context(p,i,{overrideScope:r.snap.overrideScope,room:r.room,author:p.records[r.review-1]?.snap})))stop(p,'权限已调整')
  else {
    r.receivedAt??=clock();r.answeredAt=clock()
    if(!r.review&&S.demo&&p.id==='a')r.citation='会议记录 · 时限提议'
    r.status=r.review?'复核通过':'已回复'
    if(r.snap.botId==='planner')p.reviewTarget=r.version
    r.answer=r.review?'已区分提议与生效决定，待验收。':S.demo&&p.id==='a'?
      '会议中的 24 小时仍是提议。未核对制度，请先确认审批人与生效日期。':'已收到本轮问题。'
    p.pending=null
  }
  showLatest()
}
export function workEvent(a,k,r,scope,hit){
  const p=project()
  switch(a){
    case 'pick':return pick(hit,+k,r,scope,S.page==='defaults'?S.proposed:null)
    case 'surface':return pick(hit,+k,r)
    case 'fallback':return pick(hit,p.room==='review'?3:p.room==='meeting'?1:0,p.room,'turn_once',null,true)
    case 'candidatePick':return pick(hit,0,'single','turn_once',p.pair[1])
    case 'tab':S.tab=k==='0'?'global':'project';break
    case 'grant':p.grants[k]=!p.grants[k];changePolicy(p,p.grants[k]?'已重新授权':'授权已撤销，相关工作暂停');break
    case 'room':p.room=k;return S.go('chat')
    case 'material':p.limited[p.room]=hit.checked;p.excluded[p.room]=!hit.checked;break
    case 'exclude':p.limited[p.room]=false;p.excluded[p.room]=true;break
    case 'rate':p.rate=!p.rate;break
    case 'send':return send(hit.dataset.ack==='yes')
    case 'stop':stop(p,'手动停止');break
    case 'disconnect':if(p.pending){p.unknown=p.pending;stop(p,'结果待核对')}break
    case 'reconcile':{
      const r=p.records[p.unknown-1]
      if(!r)return
      r.status='已人工核对';r.reconciledAt=clock();r.conclusion=k==='written'?'外部已写入':'外部未写入'
      p.unknown=false;S.close();break
    }
    case 'checkReceipt':return S.show('核对外部回执',foot(btn('close','取消'),btn('reconcile:absent','确认未写入'),primary('reconcile:written','确认已写入')))
    case 'ack':{
      const r=p.records[p.pending-1]
      if(r&&!r.receivedAt){r.receivedAt=clock();r.status='已接收'}
      break
    }
    case 'receive':return receive(p)
    case 'reviewVersion':p.reviewTarget=+k;return S.go('review')
    case 'accept':p.records[k-1].accepted=true;S.notice='本版已计入验收份数。';break
    default:return false
  }
  S.paint()
}
export function defaultsView(bots=false){
  const p=project(),scope=bots?'bot_project_default':defaultScopes[S.tab==='global'?0:1]
  return title(bots?'助手与能力':'默认分配',bots?p.name:'')+
    (bots?'':segments('tab',{'0':'全局默认','1':p.name},S.tab==='global'?'0':'1','默认范围'))+
    slots.map((slot,i)=>`<div class="row slot">${bots?face(avatars[i],36):icon(['Brain','Zap','SquareTerminal','ClipboardCheck'][i])}
      ${sub(bots?members[i]:roles[slot],bots?roles[slot]:'')}
      ${modelButton(p,i,i===3?'review':'single',scope)}
      ${bots?btn('grant:'+i,p.grants[i]?'撤销授权':'授权参与','','outline'):''}</div>`).join('')
}
export function work(){
  const p=project(),room=p.room,meeting=room==='meeting',review=room==='review',i=review?3:meeting?1:0
  const author=review?lastDraft(p):null,sel=selected(p,i,room),m=find(sel)
  const pending=p.records[p.pending-1],records=p.records.filter(r=>r.room===room)
  const block=check(m,context(p,i,{room,pendingWrite:p.unknown,localSearchOnly:p.limited[room],author:author?.snap}))
  const risk=author&&familyRisk(author.snap,m)
  return `<div class="work">
  <div class="row wrap">${face(avatars[i],36)}${sub(room==='single'?(S.demo&&p.id==='a'?'退单时限核对':'与明远对话'):roomNames[room],members[i]+' · '+p.name)}
  ${btn('grant:'+i,p.grants[i]?'撤销授权':'重新授权','','link') }${ib('go:policy','项目策略','Settings2')}</div>
  ${meeting?tick('voice','语音离线',p.voice)+warning(p):''}
  ${review?author?`<section class="source"><small>分析稿 · 第 ${author.version} 版</small>${esc(author.answer)}</section>
    ${risk?tip(failures[risk]+(p.strict?'，复核已暂停':''),true):''}`:
    line('room:single','ArrowLeft','暂无可复核的分析稿','回到单聊'):''}
  <div class="stream">
  ${records.map(r=>`<section class="message"><div class="mine">${esc(r.text)}</div>
    <div class="row wrap">${face(avatars[i],24)}<b>${esc(r.memberLabel)}</b>${brand(r.snap.providerBrand,15)}
    <small>${esc(r.snap.modelId)} · ${esc(r.time)}</small>
    ${ib('trace:'+r.version,'本次记录','History')}</div>
    ${r.answer?`<p>${esc(r.answer)}</p>`:''}
    <small>${esc(r.status)}${r.acknowledgedRisk?' · 已知悉家族风险':''}${r.reconciledAt?' · '+esc(r.reconciledAt)+' · '+esc(r.conclusion):''}</small>
    ${r.status==='已回复'&&r.snap.botId==='planner'?btn('reviewVersion:'+r.version,'独立复核','ClipboardCheck','link'):''}
    ${r.status==='复核通过'&&!p.records[r.review-1].accepted&&!(p.strict&&familyRisk(p.records[r.review-1].snap,r.snap))?btn('accept:'+r.review,'确认验收此版','Check','outline'):''}</section>`).join('')}
  </div>
  ${p.unknown?btn('checkReceipt','结果待核对 · 核对外部回执','ShieldAlert','bad'):''}
  ${pending?`<div class="row">${icon('Clock3')}等待${esc(pending.memberLabel)}回复${btn('stop','停止','Pause')}</div>`:''}
  ${block&&block!==risk&&!p.unknown?tip(failures[block],true):''}
  ${p.limited[room]?btn('exclude','排除受限材料继续','FileCheck2','link'):''}
  ${block==='rate_limited'?btn('fallback','选择备选模型','Shuffle','outline'):''}
  ${!m||['unconfigured','unauthenticated'].includes(block)?btn('go:services','管理连接','Settings','link'):''}
  ${!review&&S.demo&&p.id==='a'?tick('material','《现行制度》第 4 条 · 仅本机检索',p.limited[room]):''}
  ${p.excluded[room]?'<small>已排除制度原文与衍生内容</small>':''}
  <div class="composer">
    ${review?'':`<textarea id="draft" rows="3" maxlength="500" aria-label="对话草稿" placeholder="发送给${members[i]}…">${esc(p.draft[room])}</textarea>`}
    <div class="row wrap">${modelButton(p,i,room)}<span class="end"></span>
    ${review?btn('send',risk?'知悉并普通复核':'发起复核','','primary',`data-ack="${risk?'yes':'no'}" ${!author||block||pending?'disabled':''}`):ib('send','发送','ArrowUp','primary send',{disabled:!!block||!!pending})}</div>
  </div></div>`
}
