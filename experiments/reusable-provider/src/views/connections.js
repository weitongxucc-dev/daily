import {S,project,visible,groups,names,presets,byId,deployment,capabilities,clock,invalidate,choice,selected,context,slots,members,variants} from '../state.js'
import {check,health,billing,roles,scopes} from '../contract.js'
import {icon,brand,btn,ib,esc,segments,sub,line,tick,tip,primary,title,foot,toggle} from '../ui.js'
const cli=m=>m.sourceKind==='cli_engine'
const local=m=>m.sourceKind==='local_runtime'
const gateway=m=>m.sourceKind==='custom_gateway'
const manual=k=>['vllm','gateway','custom'].includes(k)
const value=id=>document.getElementById(id)?.value
const checked=id=>!!document.getElementById(id)?.checked
const kinds={cli_engine:'本机引擎',provider_api:'云端服务',custom_gateway:'私域网关',local_runtime:'本机模型'}
const endpoints={deepseek:'https://api.deepseek.com',ollama:'http://localhost:11434',lmstudio:'http://localhost:1234',
  openai:'https://api.openai.com',anthropic:'https://api.anthropic.com',openrouter:'https://openrouter.ai',
  kimi:'https://api.moonshot.cn',gemini:'https://generativelanguage.googleapis.com'}
export function welcome(){
  return `<section class="welcome">${title('连接第一个模型')}
    ${line('add:cli_engine',brand('codex',25),'沿用本机执行引擎','Codex、Claude Code、OpenCode、Pi')}
    ${line('add:provider_api',brand('deepseek',25),'连接模型服务或客户网关','个人账户、团队账户、客户专属')}
    ${line('add:local_runtime',brand('ollama',25),'使用本机模型','Ollama、LM Studio、vLLM')}
    ${foot(btn('skip','稍后设置','','link'))}</section>`
}
const dot=m=>`<i class="dot ${['text_verified','capability_verified'].includes(m.healthState)?'ready':['disabled','not_found','configured_untested'].includes(m.healthState)?'idle':'attention'}" aria-label="${health[m.healthState]}"></i>`
export function list(){
  const q=S.query.toLowerCase().trim()
  const all=visible(project()).filter(m=>[m.brandLabel,m.accountLabel,...variants(m).map(v=>v.modelId)].join(' ').toLowerCase().includes(q))
  return [['本机引擎',cli],['云端服务',m=>m.sourceKind==='provider_api'],['私域与本机',m=>gateway(m)||local(m)]].map(([label,fn])=>{
    const rows=all.filter(fn)
    if(!rows.length)return ''
    return `<section><h3>${label}</h3>${[...new Set(rows.map(m=>m.providerBrand))].map(k=>{
      const accounts=rows.filter(m=>m.providerBrand===k)
      const multi=accounts.length>1
      return (multi?`<div class="row parent">${brand(k,18)}${esc(names[k])}</div>`:'')+accounts.map(m=>
        btn('expand:'+m.connectionId,`${brand(k,multi?14:18)}<span class="grow ell">${esc(multi?m.accountLabel:m.brandLabel)}</span>${dot(m)}`,'','account'+(multi?' child':''),{ariaCurrent:S.expanded===m.connectionId?'page':null,ariaLabel:m.brandLabel+' '+m.accountLabel+' · '+health[m.healthState]})).join('')
    }).join('')}</section>`
  }).join('')||'<p>无匹配服务</p>'
}
export function connections(){
  const all=visible(project())
  if(!all.length)return welcome()
  const m=all.find(v=>v.connectionId===S.expanded)||all[0]
  S.expanded=m.connectionId
  return `<div class="split ${S.drill?'drill':''}"><section class="master">
    <label class="row find">${icon('Search')}<input id="search" type="search" placeholder="搜索服务或模型" aria-label="搜索连接" value="${esc(S.query)}"></label>
    <div id="connections">${list()}</div>
    ${btn('add:provider_api','添加服务','Plus','add')}</section>
    <section class="detail">${btn('backList','所有服务','ChevronLeft','backList')}${details(m)}</section></div>`
}
const kv=(k,v)=>`<div class="stat"><span>${k}</span><div>${v}</div></div>`
function details(m){
  const id=m.connectionId,h=m.healthState,p=project(),k=m.providerBrand
  const ready=h==='capability_verified',off=h==='disabled',loading=k==='lmstudio'&&!m.loaded
  const next={not_found:'重新检测',detected:'核对登录',unauthenticated:'检查登录',auth_expired:cli(m)?'检查登录':'更新凭据',text_verified:'核验能力'}
  const address=m.address||(k==='qwen'?(m.area==='北京'?'https://dashscope.aliyuncs.com':'https://dashscope-intl.aliyuncs.com'):endpoints[k])
  return `<div class="row wrap serviceTitle">${brand(k,30)}<div class="grow"><h1>${esc(m.accountLabel)}</h1><small>${esc(m.brandLabel)}</small></div>
    <div class="row wrap health"><span class="badge">${dot(m)}${health[h]}</span>
    <small id="checking" role="status">${m.tested&&ready||h==='text_verified'?esc(m.tested)+' · '+esc(m.latency)+' ms':''}</small>
    <span class="end"></span>${off?'':btn('test:'+id,loading?'载入模型':next[h]||'测试连接','Activity','outline')}</div>
    ${toggle('power:'+id,'启用连接',!off)}${ib('more:'+id,'更多操作','Ellipsis')}</div>
    ${h==='unauthenticated'||h==='auth_expired'?tip(cli(m)?'请先在原工具登录':'请更新凭据引用',true):''}
    <h2>连接信息</h2>
    ${kv(cli(m)?'执行方式':'接口地址',address?`<code>${esc(address)}</code>`:cli(m)?'原工具管理':esc(m.area))}
    ${kv('凭据',esc(m.auth))}${kv('区域',esc(m.area))}${kv('计费',billing[m.billingBucket])}
    ${kv('项目授权',m.owner&&!p.allowed.includes(id)&&!off?btn('allow:'+id,'授权 '+p.name,'','link'):p.allowed.includes(id)?p.name:off?'已停用':btn('allow:'+id,'允许本项目使用','','link'))}
    ${k==='ollama'?kv('云路由',toggle('cloud','允许云路由',m.cloud,off)):''}
    ${k==='lmstudio'?kv('模型状态','已下载 · '+(loading?'未载入':'已载入')+' · '+(ready?'适配当前用途':'用途待验证')):''}
    ${gateway(m)||local(m)&&k!=='vllm'?kv(gateway(m)?'上游范围':'离线核验',m.routeVerified?'已核验':ready&&!m.cloud?btn('route:'+id,'核验范围','','link'):'未核验'):''}
    <div class="row sectionHead"><h2 class="grow">模型</h2>${ready?btn('assign:'+id,'分配用途','ArrowUpRight','link'):''}</div>
    ${variants(m).map((v,j)=>`<div class="row modelLine"><span class="grow">${esc(v.modelId)}</span><code>${esc(v.window||'—')}</code>
      <span class="features">${capabilities(v).map(t=>`<span title="${t}" aria-label="${t}">${icon(({文本:'FileText',结构化研判:'ListChecks',工程工具:'SquareTerminal',可调思考:'Brain'})[t])}</span>`).join('')}</span>
      ${toggle('enableModel:'+j,'启用 '+v.modelId,v.enabled&&!off,off)}</div>`).join('')}
    <details><summary>模型家族与凭据</summary>${variants(m).map(v=>kv(esc(v.modelId),v.familySource?esc(v.familyKey+' · 已确认 · '+v.familySource):'家族未知')).join('')}
    <small>网页界面不回显、不存明文密钥。</small></details>`
}
function add(kind){
  S.show('添加服务',`<div class="presets">${Object.entries(kinds).sort(([a],[b])=>Number(b===kind)-Number(a===kind)).map(([key,label])=>
    `<h3>${label}</h3><div class="grid">${Object.entries(groups[key]).map(([k,t],j)=>btn('setup:'+k,brand(k,22)+esc(t),'','preset',key===kind&&j===0?'autofocus':'')).join('')}</div>`).join('')}</div>`,'wide')
}
function setup(k){
  const d=S.draft?.k===k?S.draft:{k}
  S.draft=d
  const model=deployment('',k,''), tool=cli(model),localModel=local(model)&&k!=='vllm'
  S.show(names[k],`<div class="form">
    <label>账户别名<input maxlength="24" id="alias" value="${esc(d.alias)}" placeholder="账户名称" autofocus></label>
    ${k==='qwen'?kv('区域',segments('area',{北京:'北京',新加坡:'新加坡'},d.area,'地区')):''}
    ${manual(k)?`<label>获准的服务地址<input type="url" id="address" value="${esc(d.address)}"></label>
    <label>部署名称<input id="model" maxlength="36" value="${esc(d.model)}"></label>`:kv('模型',esc(presets[k]))}
    ${kv('凭据',tool?'原工具持有':localModel?'无需凭据':segments('auth',{system:'系统安全存储',env:'环境变量凭据'},d.auth||'system','凭据来源'))}
    ${manual(k)?kv('专属项目',project().name):tick('only','仅限当前项目',d.only)}
    ${tick('allow','允许「'+project().name+'」使用',d.allow)}
    <div id="error" role="alert" class="bad"></div></div>
    ${foot(btn('cancel','取消'),btn('later','保留草稿'),primary('create',tool?'检测工具':'添加服务'))}`)
}

function readDraft(){
  const d=S.draft
  if(!d||!document.getElementById('alias'))return
  for(const k of ['alias','address','model'])d[k]=value(k)?.trim()
  for(const k of ['only','allow'])d[k]=checked(k)
}
function create(){
  readDraft()
  const d=S.draft,p=project()
  let problem=''
  if(!d.alias||visible(p).some(m=>m.providerBrand===d.k&&m.accountLabel===d.alias))problem='请填写这个品牌下未使用的账户别名。'
  else if(d.k==='qwen'&&!d.area)problem='请先选择地区，测试不会跨区发送。'
  else if(manual(d.k)){
    const u=URL.canParse(d.address)?new URL(d.address):null
    if(!u||u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!d.model)problem='请填写获准的安全地址和部署名称，地址中不能包含凭据或查询内容。'
  }
  if(problem){document.getElementById('error').textContent=problem;return}
  const m=deployment('new'+(++S.seq),d.k,d.alias)
  if(cli(m))m.healthState='detected'
  if(d.area)m.area=d.area
  if(d.auth==='env')m.auth='环境变量凭据'
  if(d.only||manual(d.k))m.owner=p.id
  if(manual(d.k)){m.modelId=d.model;m.address=d.address;m.area='指定区域';m.modelFamily='unknown';m.familyKey=null}
  if(d.allow)p.allowed.push(m.connectionId)
  S.models.push(m)
  S.expanded=m.connectionId;S.draft=null
  S.drill=true;S.query='';S.go('services')
  document.querySelector('.detail')?.scrollIntoView({block:'nearest'})
}
async function test(m,hit){
  const out=S.outcome,h=m.healthState
  S.outcome='ok'
  const next={disabled:cli(m)?'detected':'configured_untested',not_found:'detected',detected:'unauthenticated',unauthenticated:'configured_untested',auth_expired:'configured_untested'}
  const loading=m.providerBrand==='lmstudio'&&!m.loaded&&h!=='disabled'
  document.getElementById('checking').textContent='检测中…'
  hit.closest('.detail').querySelectorAll('button,input').forEach(b=>b.disabled=true)
  await new Promise(resolve=>setTimeout(resolve,500))
  if(!hit.isConnected)return
  if(loading)m.loaded=true
  else {
    m.healthState=next[h]||(out&&out!=='ok'?out:['text_verified','capability_verified'].includes(h)?'capability_verified':'text_verified')
    m.tested=next[h]?null:clock()
    if(m.tested)m.latency=240
    if(!next[h]&&m.healthState!=='capability_verified')invalidate(m)
    if(m.healthState!=='capability_verified')m.routeVerified=false
  }
  S.paint()
}
function impact(m,remove,model=null){
  const rows=[], affected=[]
  const id=m.connectionId
  function ref(target,key,i,label,p){
    if(target[key]?.connectionId!==id||model&&target[key].modelId!==model.modelId)return
    const candidates=(p?visible(p):S.models.filter(v=>!v.owner)).filter(v=>v!==m&&
      !(p?check(v,context(p,i)):S.projects.some(q=>selected(q,i)?.connectionId===id&&check(v,context(q,i)))||check(v,context(project(),i))) &&
      v.sourceKind===m.sourceKind)
    rows.push({target,key,label,candidates})
  }
  slots.forEach((slot,i)=>ref(S.defaults,i,i,'全局默认 · '+roles[slot]))
  for(const p of S.projects){
    const people=members.filter((_,i)=>['single','group','meeting','review'].some(r=>selected(p,i,r)?.connectionId===id&&(!model||selected(p,i,r)?.modelId===model.modelId)))
    const active=p.records[p.pending-1]?.snap
    const running=active?.connectionId===id&&(!model||active.modelId===model.modelId)
    if(p.allowed.includes(id)||people.length||running||p.gateway===id)
      affected.push(`<p>${p.name} · ${people.join('、')||'无助手绑定'} · 进行中任务 ${running?'1（将暂停）':'0'}${!model&&p.gateway===id?' · 指定网关将失效':''}</p>`)
    for(const key of Object.keys(p.overrides)){
      const [scope,i,room]=key.split(':')
      ref(p.overrides,key,+i,p.name+' · '+members[i]+' · '+scopes[scope]+(room?' · '+({single:'单聊',group:'群聊',meeting:'会议',review:'复核'})[room]:''),p)
    }
  }
  S.show((remove?'删除':'停用')+'「'+esc(model?.modelId||m.accountLabel)+'」？',`<h3>依赖影响</h3>${affected.join('')||'<p>无项目依赖</p>'}
  <h3>安全改绑</h3><p>只改勾选的未来工作，未选项暂停。保留历史，不转移授权。</p>
  ${rows.map(({label,candidates},j)=>candidates.length?tick('move'+j,label)+segments('next'+j,Object.fromEntries(candidates.map(v=>[v.connectionId,v.modelId+' · '+v.accountLabel])),candidates[0].connectionId,'替代模型'):`<p>${label} · 无同类获准备选</p>`).join('')}
  ${remove?tip('服务商密钥仍有效'):''}
  ${foot(btn('close','取消'),primary('confirmImpact',remove?'确认删除':'确认停用'))}`)
  S.confirmImpact=()=>{
    rows.forEach(({target,key,candidates},j)=>{
      const to=candidates.find(v=>v.connectionId===document.querySelector('[data-a^="next'+j+':"][aria-pressed=true]')?.dataset.a.split(':')[1])
      if(checked('move'+j)&&to)target[key]=choice(to)
    })
    if(model){
      model.enabled=false
      invalidate(m,model.modelId)
      S.close();S.paint();return
    }
    invalidate(m)
    for(const p of S.projects){
      p.allowed=p.allowed.filter(v=>v!==id)
      if(p.gateway===id)p.gateway=null
    }
    if(remove)S.models=S.models.filter(v=>v!==m)
    else {m.healthState='disabled';m.routeVerified=false}
    S.close();S.paint()
  }
}
export function connectionEvent(a,k,hit){
  const m=byId(k)
  if(a.startsWith('next')||['auth','area','gateway'].includes(a)){
    for(const b of hit.parentElement.children)b.setAttribute('aria-pressed',String(hit===b))
    if(a==='auth'||a==='area')S.draft[a]=k
    return
  }
  switch(a){
    case 'power':return m.healthState==='disabled'?test(m,hit):impact(m,false)
    case 'more':return S.menu(hit,btn('rename:'+k,'重命名','PenLine')+btn('delete:'+k,'删除并选择改绑','Trash2','bad'))
    case 'rename':return S.show('重命名账户','<input id="newName" maxlength="24" autofocus value="'+esc(m.accountLabel)+'"><div id="renameError" class="bad"></div>'+foot(btn('close','取消'),primary('saveName:'+k,'确认')))
    case 'saveName':{
      const name=value('newName').trim()
      if(!name||visible(project()).some(v=>v!==m&&v.providerBrand===m.providerBrand&&v.accountLabel===name)){
        document.getElementById('renameError').textContent='请输入未使用的账户名称';return
      }
      m.accountLabel=name;S.close();return S.paint()
    }
    case 'enableModel':{
      const item=byId(S.expanded),model=+k?item.alternates[k-1]:item
      if(model.enabled)return impact(item,false,model)
      model.enabled=true;return S.paint()
    }
    case 'backList':S.drill=false;return S.paint()
    case 'add':return add(k)
    case 'setup':return setup(k)
    case 'later':readDraft();return S.close()
    case 'cancel':S.draft=null;return S.close()
    case 'create':return create()
    case 'expand':S.expanded=k;S.drill=true;S.paint();document.querySelector('.detail').scrollTop=0;return
    case 'test':return test(m,hit)
    case 'allow':project().allowed.push(k);return S.paint()
    case 'route':m.routeVerified=true;return S.paint()
    case 'disable':case 'delete':return impact(m,a==='delete')
    case 'confirmImpact':return S.confirmImpact()
    case 'assign':S.proposed=choice(m);S.tab=m.owner?'project':'global';return S.go('defaults')
    case 'cloud':{
      const item=byId(S.expanded)
      item.cloud=!item.cloud;item.routeVerified=false;invalidate(item)
      item.billingBucket=item.cloud?'unknown':'local_compute'
      item.costSource=billing[item.billingBucket]
      item.area=item.cloud?'允许云路由':'本机'
      item.healthState='configured_untested';item.tested=null
      return S.paint()
    }
  }
}
