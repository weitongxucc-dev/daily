import {resolve,check,roles,billing,snapshot,scopes,health,privacy,familyRisk,ModelSelectionContract} from './contract.js'
export const slots=Object.keys(roles)
export const members=['明远','知微','行之','紫烟']
export const groups={
  cli_engine:{codex:'Codex',claudecode:'Claude Code',opencode:'OpenCode',pi:'Pi'},
  provider_api:{deepseek:'DeepSeek',qwen:'通义千问 · 百炼',kimi:'Kimi',openai:'OpenAI',anthropic:'Anthropic',gemini:'Google Gemini',openrouter:'OpenRouter'},
  custom_gateway:{gateway:'客户私域网关',custom:'自定义服务'},
  local_runtime:{ollama:'Ollama',lmstudio:'LM Studio',vllm:'vLLM'}
}
export const names=Object.assign({},...Object.values(groups))
export const presets={codex:'GPT-5 Codex',claudecode:'Claude Sonnet',opencode:'DeepSeek V3',pi:'Qwen3 Plus',
  deepseek:'DeepSeek R1',qwen:'Qwen3 Plus',kimi:'Kimi K2',openai:'GPT-5',anthropic:'Claude Sonnet',gemini:'Gemini Pro',
  openrouter:'动态部署',gateway:'通义专线',custom:'自定义部署',ollama:'Qwen3 8B',lmstudio:'Gemma 3',vllm:'指定部署'}
export const S={}
export const project=()=>S.projects[S.index]
export const variants=m=>[m,...(m.alternates||[]).map(v=>({...m,...v}))]
export const find=sel=>{
  const m=byId(sel?.connectionId)
  return m&&variants(m).find(v=>v.modelId===sel.modelId)
}
export const byId=id=>S.models.find(m=>m.connectionId===id)
export const visible=p=>S.models.filter(m=>!m.owner||m.owner===p.id)
export const choice=m=>({connectionId:m.connectionId,modelId:m.modelId,effort:'标准'})
export const clock=()=>new Date().toLocaleTimeString('zh-CN',{hour12:false})
export function deployment(id,k,accountLabel,overrides={}){
  const sourceKind=Object.keys(groups).find(g=>groups[g][k])
  const cli=sourceKind==='cli_engine', local=sourceKind==='local_runtime'
  const identity=overrides.familySource&&overrides.familyKey
    ?{modelFamily:'confirmed',familyKey:overrides.familyKey,familySource:overrides.familySource}
    :{modelFamily:'unknown',familyKey:null,familySource:null}
  const billingBucket=overrides.billingBucket||(cli?'subscription':k==='vllm'?'unknown':local?'local_compute':k==='gateway'?'client_billed':'estimated')
  return {connectionId:id,providerBrand:k,brandLabel:names[k],modelId:presets[k],sourceKind,accountLabel,
    enabled:true,window:null,healthState:'configured_untested',
    billingBucket,costSource:billing[billingBucket],owner:null,area:cli?'原工具':local?'本机':'服务商',
    auth:cli?'原工具持有':local?'无需凭据':'系统安全存储引用',
    slots:cli?slots:slots.filter((_,i)=>i!==2),efforts:['deepseek','codex','qwen','anthropic'].includes(k)?['快','标准','深']:[],
    routeVerified:false,cloud:false,...overrides,...identity}
}
export function capabilities(m){
  if(m.healthState==='text_verified')return ['文本']
  if(m.healthState!=='capability_verified')return []
  return ['文本','结构化研判',...(m.sourceKind==='cli_engine'?['工程工具']:[]),...(m.efforts.length?['可调思考']:[])]
}
function makeProject(id,name){
  return {id,name,tier:'standard',strict:false,voice:false,gateway:null,allowed:[],grants:[true,true,true,true],version:1,
    overrides:{},room:'single',draft:{},limited:{},excluded:{},records:[],budget:60000,held:[],unknown:false,trial:null}
}
export function reset(demo=false){
  Object.assign(S,{demo,models:[],seq:0,index:0,defaults:{},expanded:demo?'ds':null,proposed:null,outcome:'ok',query:'',drill:false,page:demo?'services':'start',
    projects:[makeProject('a',demo?'澄川制造':'个人空间')],panel:false,tab:'global',notice:'',draft:null})
  if(!demo)return
  const a=project(), b=makeProject('b','青禾零售')
  S.projects.push(b)
  function seed(id,k,name,opts={}){
    // Evidence is attached to this specific fixture deployment. New accounts start unknown.
    const receipt={
      ds:['DeepSeek','部署清单 · R1'],team:['DeepSeek','团队部署清单 · V3'],
      ali:['Qwen','北京业务空间 · Plus'],review:['Claude','服务回执 · Sonnet'],
      engine:['GPT','原工具回执 · GPT-5 Codex'],local:['Qwen','本机模型清单 · 8B'],
      gw:['Qwen','客户核准清单 · 通义专线']
    }[id]
    const m=deployment(id,k,name,{healthState:'capability_verified',tested:'09:20',latency:240,
      window:receipt?'128K':null,familyKey:receipt?.[0],familySource:receipt?.[1],...opts})
    S.models.push(m)
    for(const p of S.projects)if(!m.owner||p.id===m.owner)p.allowed.push(id)
    return choice(m)
  }
  const deep=seed('ds','deepseek','个人账户',{billingBucket:'api_actual',area:'中国内地',alternates:[
    {modelId:'DeepSeek V3.1',window:'128K',enabled:true,familyKey:'DeepSeek',familySource:'部署清单 · V3.1',modelFamily:'confirmed'},
    {modelId:'DeepSeek V3.2',window:'128K',enabled:false,familyKey:null,familySource:null,modelFamily:'unknown'}]})
  seed('team','deepseek','团队账户',{modelId:'DeepSeek V3',area:'中国内地'})
  const fast=seed('ali','qwen','项目组',{area:'北京'})
  const audit=seed('review','anthropic','团队账户',{area:'国际'})
  seed('auto','openrouter','个人账户')
  seed('expired','gemini','个人账户',{healthState:'auth_expired'})
  a.gateway='gw'
  seed('gw','gateway','澄川专属',{owner:'a',area:'客户内网',routeVerified:true})
  const local=seed('local','ollama','本机模型',{routeVerified:true,loaded:true})
  seed('lm','lmstudio','本机服务',{loaded:false,healthState:'configured_untested',tested:null})
  const engine=seed('engine','codex','个人订阅')
  seed('login','claudecode','原工具账户',{healthState:'unauthenticated',tested:null})
  seed('detect','pi','本机工具',{healthState:'detected',tested:null})
  seed('missing','opencode','本机工具',{healthState:'not_found',tested:null})
  S.defaults=[deep,fast,engine,audit]
  a.overrides['bot_project_default:0']=deep
  a.draft.single='会上提出把退单时限改为 24 小时，这周能按新时限执行吗？'
  b.tier='local_offline_only'
  b.overrides['project_role_default:0']=local
  b.overrides['project_role_default:1']=local
  b.allowed=['local','lm']
}
export function layers(p,i,room=p.room){
  const obj={}
  for(const scope of ['turn_once','thread','bot_project_default','project_role_default','global_role_default']){
    const global=scope==='global_role_default'
    const key=global?i:scope+':'+i+(['turn_once','thread'].includes(scope)?':'+room:'')
    obj[scope]={target:global?S.defaults:p.overrides,key}
  }
  return obj
}
export function selected(p,i,room=p.room){
  const map=layers(p,i,room)
  return resolve(Object.fromEntries(Object.entries(map).map(([k,{target,key}])=>[k,target[key]])))
}
export function context(p,i,extra={}){
  const binding=selected(p,i,extra.room||p.room)
  return {overrideScope:binding?.overrideScope||'turn_once',hasBinding:!!binding,projectId:p.id,authorized:p.grants[i],allowedIds:p.allowed,privacyTier:p.tier,gateway:p.gateway,
    roleSlot:slots[i],botId:['planner','research','builder','reviewer'][i],roleRev:1,grantVersion:p.version,strict:p.strict,...extra}
}
export const spent=p=>p.records.reduce((n,r)=>n+(r.amount??0),0)
export const reserved=p=>p.held.reduce((n,v)=>n+v,0)
export const excess=(p,n)=>spent(p)+reserved(p)+n>p.budget
export function start(p,i,room,text,extra={}){
  if(p.pending)return 'in_progress'
  const sel=selected(p,i,room),m=find(sel)
  const acknowledgedRisk=!!(extra.author&&familyRisk(extra.author,m)&&!p.strict&&extra.acknowledgedRisk)
  const c=context(p,i,{...extra,room,overrideScope:sel?.overrideScope||'turn_once',acknowledgedRisk,
    pendingWrite:p.unknown,localSearchOnly:p.limited[room],overBudget:excess(p,4)})
  const error=check(m,c)
  if(error)return error
  if(extra.author&&familyRisk(extra.author,m)&&!acknowledgedRisk)return familyRisk(extra.author,m)
  let snap
  try{snap=snapshot(m,c,sel)}catch(error){return 'invalid_selection'}
  const r={snap,acknowledgedRisk,memberLabel:members[i],time:clock(),room,text,status:'已发出',amount:['estimated','api_actual'].includes(m.billingBucket)?4:null,
    excluded:!!p.excluded[room],version:p.records.length+1}
  p.records.push(r)
  const once=layers(p,i,room).turn_once
  if(sel.overrideScope==='turn_once')delete once.target[once.key]
  p.pending=r.version
  return null
}
export function stop(p,reason){
  if(p.pending){
    p.records[p.pending-1].status='已暂停 · '+reason+'，迟到结果隔离'
    p.pending=null
  }
}
export function clearTrial(p){
  if(p.trial){p.trial=null;S.notice='候选或材料已变更，请重新评测'}
}
export function changePolicy(p,reason){
  stop(p,reason)
  p.version++
  S.notice=reason
}
export function invalidate(m,modelId){
  for(const p of S.projects){
    const snap=p.records[p.pending-1]?.snap
    if(snap?.connectionId===m.connectionId&&(!modelId||snap.modelId===modelId))stop(p,'连接状态已变更')
    if(p.trial?.some(t=>t.id===m.connectionId&&(!modelId||t.name===modelId)))clearTrial(p)
  }
}
// Decode into detached objects. Never merge untrusted fields into S or its callbacks.
export function restoreSession(raw){
  const data=JSON.parse(raw,(k,v)=>{
    if(['__proto__','constructor','prototype'].includes(k))throw Error('无效字段')
    return v
  })
  const {models,seq,projects,index,defaults}=data
  const valid=ok=>{if(!ok)throw Error('暂存进度损坏，请重新加载示例')}
  const text=v=>typeof v==='string'&&v.trim().length>0
  const number=v=>Number.isSafeInteger(v)&&v>=0
  const id=v=>text(v)&&/^[a-z0-9]+$/.test(v)
  valid(Array.isArray(models)&&number(seq)&&Array.isArray(projects)&&projects.length===2&&number(index)&&projects[index])
  valid(new Set(models.map(m=>m.connectionId)).size===models.length)
  for(const m of models){
    valid(id(m.connectionId)&&Object.hasOwn(names,m.providerBrand)&&text(m.accountLabel)&&text(m.modelId))
    valid(groups[m.sourceKind]?.[m.providerBrand]&&Object.hasOwn(health,m.healthState)&&Object.hasOwn(billing,m.billingBucket))
    valid([null,'a','b'].includes(m.owner)&&Array.isArray(m.slots)&&Array.isArray(m.efforts))
    valid(m.slots.every(v=>slots.includes(v))&&m.efforts.every(v=>['快','标准','深'].includes(v)))
    valid(!m.alternates||Array.isArray(m.alternates)&&m.alternates.every(v=>
      Object.keys(v).every(k=>['modelId','enabled','window','familyKey','familySource','modelFamily'].includes(k))))
    valid(new Set(variants(m).map(v=>v.modelId)).size===variants(m).length)
    for(const v of variants(m)){
      valid(v.connectionId===m.connectionId&&text(v.modelId)&&typeof v.enabled==='boolean'&&v.owner===m.owner)
      valid(v.modelFamily==='unknown'||(v.modelFamily==='confirmed'&&text(v.familySource)&&text(v.familyKey)))
    }
  }
  const binding=(sel,scope,owner)=>{
    if(sel==null)return
    const m=models.find(v=>v.connectionId===sel.connectionId)
    valid(id(sel.connectionId)&&text(sel.modelId)&&text(sel.effort)&&(!Object.hasOwn(sel,'overrideScope')||sel.overrideScope===scope))
    valid(!m||(variants(m).some(v=>v.modelId===sel.modelId)&&(!m.owner||m.owner===owner)))
  }
  valid(Array.isArray(defaults)&&defaults.length===4)
  defaults.forEach(s=>binding(s,'global_role_default',null))
  projects.forEach((p,i)=>{
    valid(p.id===['a','b'][i]&&p.name===['澄川制造','青禾零售'][i]&&Object.hasOwn(privacy,p.tier))
    valid(Number.isSafeInteger(p.version)&&number(p.budget)&&Array.isArray(p.held)&&p.held.every(number))
    valid(['single','group','meeting','review'].includes(p.room)&&Array.isArray(p.allowed)&&p.allowed.every(id))
    valid(p.grants?.length===4&&Array.isArray(p.grants)&&p.grants.every(v=>typeof v==='boolean'))
    for(const obj of [p.draft,p.limited,p.excluded,p.overrides])valid(obj&&Object.getPrototypeOf(obj)===Object.prototype)
    valid(Object.values(p.draft).every(v=>typeof v==='string'))
    valid([p.strict,p.voice,...Object.values(p.limited),...Object.values(p.excluded)].every(v=>typeof v==='boolean'))
    for(const [k,v] of Object.entries(p.overrides)){
      valid(/^(?:(?:turn_once|thread):[0-3]:(?:single|group|meeting|review)|(?:bot_project_default|project_role_default):[0-3])$/.test(k))
      binding(v,k.split(':')[0],p.id)
    }
    valid(Array.isArray(p.records)&&(!p.pending||number(p.pending)&&p.records[p.pending-1]))
    p.records.forEach((r,j)=>{
      valid(r.version===j+1&&text(r.status)&&text(r.time)&&(!r.review||number(r.review)&&r.review<=j))
      valid(r.snap.projectId===p.id&&Object.hasOwn(scopes,r.snap.overrideScope)&&Object.hasOwn(names,r.snap.providerBrand))
      valid(Object.hasOwn(billing,r.snap.billingBucket)&&ModelSelectionContract.executionSnapshot.every(k=>Object.hasOwn(r.snap,k)))
      valid(Object.hasOwn(roles,r.snap.roleSlot)&&Object.hasOwn(privacy,r.snap.privacyTier)&&typeof r.snap.acknowledgedRisk==='boolean')
      valid(['single','group','meeting','review','eval'].includes(r.room)&&text(r.text)&&text(r.snap.modelId)&&text(r.snap.accountLabel))
      valid(r.status!=='复核通过'||(r.review&&p.records[r.review-1].snap.botId==='planner'))
      valid(r.amount===null||number(r.amount))
      Object.freeze(r.snap)
    })
    valid(!p.unknown||number(p.unknown)&&p.records[p.unknown-1])
    valid(!p.reviewTarget||number(p.reviewTarget)&&p.records[p.reviewTarget-1]?.snap.botId==='planner')
    valid(!p.trial||Array.isArray(p.trial)&&p.trial.length===2&&p.trial.every(t=>id(t.id)&&[t.fn,t.fp,t.seconds].every(number)))
    valid(!p.pair||Array.isArray(p.pair)&&p.pair.length===2)
    p.pair?.forEach(sel=>binding(sel,'turn_once',p.id))
    valid(!p.trial||p.trial.every((result,j)=>result.id===p.pair?.[j]?.connectionId&&result.name===p.pair[j].modelId))
    stop(p,'重开后需手动继续')
  })
  reset(true)
  Object.assign(S,{models,seq,projects,index,defaults,expanded:null})
}
