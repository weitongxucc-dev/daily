import {S,project,reset,restoreSession} from './state.js'
import {privacy,roles,scopes} from './contract.js'
import {btn,ib,icon,brand,esc,sub,line,tip,title,foot,primary,face} from './ui.js'
import {connections,list,welcome,connectionEvent} from './views/connections.js'
import {projectView,projectEvent,pages,charge} from './views/project.js'
import {work,workEvent,defaultsView} from './views/work.js'
const root=document.querySelector('#app'),modal=document.querySelector('#modal')
const compact=matchMedia('(max-width:820px)')
let nav=!compact.matches

const settings={services:'模型与引擎',defaults:'默认分配',...pages}
const labels={home:'首页',chat:'全部会话',bots:'助手与能力',...settings}
const key='daily.025.demo'
const menuEl=document.createElement('dialog')
menuEl.className='menu'
document.body.append(menuEl)
function menu(anchor,html){
  menuEl.innerHTML=html
  const rect=anchor.getBoundingClientRect()
  menuEl.showModal()
  const top=rect.bottom+5+menuEl.offsetHeight<innerHeight?rect.bottom+5:rect.top-5-menuEl.offsetHeight
  menuEl.style.top=Math.max(6,top)+'px'
  menuEl.style.left=Math.max(6,Math.min(innerWidth-menuEl.offsetWidth-6,rect.right-menuEl.offsetWidth))+'px'
}
menuEl.onpointerdown=e=>{
  const r=menuEl.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)menuEl.close()
}
menuEl.onclose=()=>{if(!menuEl.open)menuEl.innerHTML=''}
function show(t,content,cl=''){
  modal.className=cl
  modal.innerHTML=`<div class="row"><h2 class="grow">${t}</h2>${ib('close','关闭','X')}</div>${content}`
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
  modal.querySelector('[autofocus]')?.focus()
}
const close=()=>modal.close()
function go(page){
  close()
  if(page==='settings')page='services'
  if(compact.matches)nav=false
  if(page!=='defaults')S.proposed=null
  if(page==='review'){project().room='review';page='chat'}
  S.page=page;S.notice='';S.panel=false
  paint(true)
}
function side(){
  const p=project()
  const link=(a,t,k,active)=>btn(a,t,k,'navlink',{ariaCurrent:active?'page':null})
  if(settings[S.page])return `<nav aria-label="设置导航">
    <div class="row navhead">${btn('go:home','返回 Daily','ArrowLeft')}<span class="end"></span>${ib('nav','收起侧栏','PanelLeft')}</div>
    <h2>设置</h2>
    ${Object.entries(settings).map(([k,t],i)=>(i===2?'<div class="navlabel">'+p.name+'</div>':'')+link('go:'+k,t,['Boxes','SlidersHorizontal','ChartNoAxesColumn','Scale','Shield'][i],S.page===k)).join('')}
    <div class="navbottom row">${btn('go:chat','前往对话','MessagesSquare')}<span class="end"></span>${ib('theme','切换主题',document.body.classList.contains('dark')?'Sun':'Moon')}</div></nav>`
  return `<nav>
    <div class="row navhead">${btn('go:home','<b>Daily</b>','CheckCircle2','wordmark')}<span class="end"></span>
    ${ib('search','搜索','Search') }${ib('nav','收起侧栏','PanelLeft')}</div>
    ${link('room:meeting','快捷会议','AudioLines',S.page==='chat'&&p.room==='meeting')}
    ${link('library','资料库','BookOpenText')}
    ${link('go:bots','助手与能力','Users',S.page==='bots')}
    <div class="navlabel">企业项目</div>
    ${S.demo?S.projects.map((v,i)=>link('project:'+i,v.name,'FolderClosed',i===S.index&&!!pages[S.page])).join(''):''}
    <div class="row navlabel">全部会话<span class="end"></span>${ib('rooms','筛选会话','ListFilter')}${ib('room:single','新建对话','MessageSquarePlus')}</div>
    ${S.demo||p.records.length?link('room:single',p.id==='a'&&S.demo?'退单时限核对':'模型试用','MessagesSquare',S.page==='chat'&&p.room==='single'):''}
    ${S.demo?link('room:group','项目群聊','Users',S.page==='chat'&&p.room==='group'):''}
    <div class="navbottom"><div class="row">${btn('account','本机','CircleUserRound')}
    <span class="end"></span>${ib('alerts','提醒','CircleAlert')}${ib('theme','切换主题',document.body.classList.contains('dark')?'Sun':'Moon')}
    ${ib('go:settings','设置','Settings','',{ariaCurrent:S.page==='start'?'page':null})}</div></div></nav>`
}
function panel(){
  const r=project().records[S.trace-1],s=r?.snap
  return `<aside><header><b class="grow">工作区</b>${ib('panel','收起工作区','X')}</header>
    ${s?`<h2>本次记录</h2><div class="row">${brand(s.providerBrand)}${sub(esc(s.modelId),esc(s.accountLabel))}</div>
    ${[['时间',r.time],...(r.room==='eval'?[]:[['发出',r.time],['接收',r.receivedAt||'待接收'],['作答',r.answeredAt||'未作答'],['引用',r.citation||'无引用']]),['工作',r.text],['状态',r.status],['助手',(r.memberLabel||'评测')+' · 岗位第 '+s.roleRev+' 版'],['用途',roles[s.roleSlot]],['家族',s.familySource?s.familyKey+' · '+s.familySource:'未知'],['家族风险',s.acknowledgedRisk?'已知悉':'—'],['人工核对',r.reconciledAt?r.reconciledAt+' · '+r.conclusion:'—'],
      ['思考',s.effort],['来源',scopes[s.overrideScope]],['范围',privacy[s.privacyTier]],['授权','第 '+s.grantVersion+' 版'],['费用依据',s.costSource],
      ['金额',charge(s.billingBucket,r.amount)],['材料',r.excluded?'已排除制度及衍生内容':'仅本轮获准内容']].map(([k,v])=>`<div class="stat"><b>${k}</b><span>${esc(v)}</span></div>`).join('')}`:
    `<h2>核对本次工作</h2>${line('go:ledger','History','使用记录','按发出时的选择倒查') }${line('go:policy','Shield','项目范围','查看六类工作的去向')}`}</aside>`
}
function action(hit){
  const [a,k,r,scope]=hit.dataset.a.split(':'),p=project()
  if(menuEl.open)menuEl.close()
  switch(a){
    case 'close':case 'cancel':if(document.getElementById('alias'))S.draft=null;return close()
    case 'go':return go(k)
    case 'skip':return go('home')
    case 'nav':nav=!nav;return paint()
    case 'theme':document.body.classList.toggle('dark');return paint()
    case 'demo':reset(true);return go('services')
    case 'demoMenu':return demoMenu(hit)
    case 'outcome':S.outcome=k;return
    case 'projects':return menu(hit,S.projects.map((v,j)=>btn('project:'+j,v.name,'FolderClosed','',{ariaCurrent:j===S.index?'page':null})).join(''))
    case 'save':case 'reset':case 'resume':return session(a)
    case 'project':p.connectionDraft=S.draft;S.index=+k;S.expanded=null;S.query='';S.drill=false;S.draft=project().connectionDraft||null;return go('policy')
    case 'account':return show('本机空间',line('go:services','Settings','模型与引擎'))
    case 'library':return show('资料库',tip('个人资料默认不外发。项目材料的限制在引用时逐份核对。')+line('go:policy','Shield','检查项目去向',p.name))
    case 'alerts':return show('提醒',p.unknown?line('go:chat','ShieldAlert','结果待核对','请核对外部写入'):tip('暂无待处理的外部回执。'))
    case 'search':case 'rooms':return show(a==='rooms'?'选择会话':'搜索',`<input type="search" autofocus id="jump" placeholder="查找入口">`+
      (a==='rooms'?line('room:single','MessagesSquare','单聊',p.name)+line('room:group','Users','群聊',p.name):
      Object.keys(labels).filter(t=>t!=='start').map(t=>line('go:'+t,'ArrowRight',labels[t],'')).join('')))
    case 'trace':S.trace=+k;S.panel=true;return paint()
    case 'panel':S.trace=null;S.panel=!S.panel;return paint()
    default:
      if(projectEvent(a,k,hit)===false&&workEvent(a,k,r,scope,hit)===false)connectionEvent(a,k,hit)
  }
}
document.addEventListener('click',e=>{
  if(e.target.closest('.picker'))return
  const hit=e.target.closest('[data-a]')
  if(hit)action(hit)
})

document.addEventListener('change',e=>{
  const hit=e.target
  if(['voice','strict','restricted'].includes(hit.id))projectEvent(hit.id,'',hit)
  if(hit.id==='material')workEvent('material',null,null,null,hit)
})
document.addEventListener('input',e=>{
  const {id,value}=e.target,p=project()
  if(id==='draft')p.draft[p.room]=value
  if(id==='search'){S.query=value;document.querySelector('#connections').innerHTML=list()}
  if(id==='jump')for(const item of modal.querySelectorAll('.line'))item.hidden=!item.textContent.includes(value.trim())
})
modal.oncancel=()=>{if(document.getElementById('alias'))S.draft=null}
modal.onclose=()=>{if(!modal.open)modal.innerHTML=''}
document.addEventListener('keydown',e=>{
  if(menuEl.open||e.isComposing||e.keyCode===229||e.target.closest('.picker'))return
  if(modal.open){
    if(e.key==='Enter'&&e.target.matches('input:not([type=checkbox])')){
      e.preventDefault();modal.querySelector('.primary,.line:not([hidden])')?.click()
    }
    return
  }
  if(e.key==='Escape'&&(S.panel||compact.matches&&nav)){S.panel=false;if(compact.matches)nav=false;paint()}
  if(e.key==='Enter'&&e.target.id==='draft'&&!e.shiftKey){e.preventDefault();root.querySelector('[data-a=send]')?.click()}
  const key={KeyK:'search',KeyB:'nav',Backslash:'panel'}[e.code]
  if(key&&(key!=='panel'||S.page!=='start')&&(e.metaKey||e.ctrlKey)){e.preventDefault();action({dataset:{a:key}})}
})
compact.onchange=()=>{nav=!compact.matches;paint()}
Object.assign(S,{menu,go,show,close,paint,defaultsView})
reset();paint()
function view(){
  switch(S.page){
    case 'start':return welcome()
    case 'home':return title('Daily')+line('room:single','MessagesSquare','新建对话')+line('go:services','Settings','模型与引擎')
    case 'chat':return work()
    case 'bots':return defaultsView(true)
    case 'defaults':return defaultsView()
    default:return pages[S.page]?projectView():connections()
  }
}
function paint(top=false){
  const y=root.querySelector('.scroll')?.scrollTop||0
  const listY=root.querySelector('#connections')?.scrollTop||0
  const detailY=root.querySelector('.detail')?.scrollTop||0
  const start=S.page==='start',service=S.page==='services',body=view()
  root.innerHTML=`${nav?side():''}<main>
    <header>${nav?'':ib('nav','展开侧栏','PanelLeft')}
    <b class="ell">${start?'模型与引擎':labels[S.page]}</b>
    ${S.demo?btn('projects',project().name+icon('ChevronDown'),'','crumb'):''}
    <span class="end"></span>
    ${settings[S.page]?ib('go:chat','对话','MessagesSquare'):''}
    ${btn('demoMenu','演示'+icon('ChevronDown'),'','demo')}
    ${!nav?ib('theme','切换主题','Sun'):''}
    ${start?'':ib('panel','工作区','PanelRight')}</header>
    ${S.notice?`<div class="notice" role="status">${esc(S.notice)}</div>`:''}
    <div class="scroll ${service?'services':''}">${service&&visibleList()?body:`<div class="content ${start||service?'intro':''}">${body}</div>`}</div>
    </main>${S.panel&&!start?panel():''}`
  root.querySelector('.scroll').scrollTop=top?0:y
  if(!top&&root.querySelector('#connections')){
    root.querySelector('#connections').scrollTop=listY
    root.querySelector('.detail').scrollTop=detailY
  }
  S.notice=''
}
function visibleList(){return S.models.some(m=>!m.owner||m.owner===project().id)}
function demoMenu(hit){
  let saved=false
  try{saved=!!sessionStorage.getItem(key)}catch(err){S.notice='本页无法读取暂存进度'}
  menu(hit,`<small>离线演示 · 仅使用虚构信息</small>
    ${btn('demo','加载示例项目','Play')}
    ${btn('reset','重置为空白','RotateCcw')}
    ${S.demo?btn('save','暂存示例进度','Archive'):''}
    ${saved?btn('resume','重开暂存示例','History'):''}
    <hr>
    ${btn('ack','模拟已接收','Check','',{disabled:!project().pending||!!project().records[project().pending-1]?.receivedAt})}
    ${btn('receive','模拟收到回复','CheckCheck','',{disabled:!project().pending})}
    ${btn('disconnect','模拟外部写入断连','Unplug','',{disabled:!project().pending})}
    ${btn('rate',project().rate?'取消限流':'下次发送限流','Gauge')}
    <hr><small>下次连接测试</small>
    ${Object.entries({ok:'正常响应',auth_expired:'凭据失效',rate_limited_or_quota:'限流或额度不足'}).map(([k,t])=>btn('outcome:'+k,t,S.outcome===k?'Check':'CircleDashed','',{ariaPressed:S.outcome===k})).join('')}
    <hr><small>并发预算</small>
    ${btn('hold:25','预留 25','Plus') }${btn('hold:15','预留 15','Plus')}${btn('release','释放预留','RotateCcw')}
    ${btn('math','精度演算','Scale')}`)
}
function session(a){
  try{
    if(a==='save'){
      const {models,seq,projects,index,defaults}=S
      sessionStorage.setItem(key,JSON.stringify({models,seq,projects,index,defaults},(k,v)=>k==='connectionDraft'?undefined:v))
      S.notice='进度已暂存'
    }
    if(a==='resume'){
      restoreSession(sessionStorage.getItem(key))
      S.notice='已恢复暂存进度'
    }
    if(a==='reset'){sessionStorage.removeItem(key);reset(false)}
    close();paint(true)
  }catch(err){show('未完成',tip(a==='resume'?'暂存进度损坏或不可读取，请重新加载示例。':'无法写入，请检查浏览器存储权限。',true))}
}
