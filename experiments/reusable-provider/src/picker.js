import {check,scopes,health,billing,failures,privacy,familyRisk} from './contract.js'
import {esc,ib,brand,btn,primary,sub,segments,icon} from './ui.js'

const css=`
dialog.daily-picker{position:fixed;inset:auto;margin:0;padding:0;width:min(450px,100vw - 16px);border:1px solid var(--border,#e5e6ea);border-radius:14px;box-shadow:0 8px 36px #10111424;background:var(--paper,#fff);color:var(--ink,#141518);font:13px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;overflow:auto;overflow-wrap:anywhere;overscroll-behavior:contain}
.daily-picker[open]{display:flex;flex-direction:column}.daily-picker::backdrop{background:transparent}
.daily-picker *{box-sizing:border-box;min-width:0}.daily-picker .grow{flex:1}.daily-picker .row,.daily-picker .segments,.daily-picker button{display:flex;gap:6px;align-items:center}
.daily-picker button{font:inherit;color:inherit;background:transparent;border:0;border-radius:7px;padding:6px 8px;text-align:left;cursor:pointer}
.daily-picker button:hover{background:var(--soft,#f2f2f4)}.daily-picker button:focus-visible{outline:2px solid var(--accent,#2454bd);outline-offset:-2px}
.daily-picker .segments{background:var(--soft,#f2f2f4);padding:3px;border-radius:20px;gap:2px;flex-wrap:wrap}
.daily-picker .segments button{font-size:12px;padding:4px 8px;border-radius:18px}
.daily-picker :is(#choices,#brands) button[aria-pressed=true]{position:relative;background:var(--tint,#eff2f8);color:var(--ink,#141518);font-weight:600}
.daily-picker :is(#choices,#brands) button[aria-pressed=true]::before{
  content:"";position:absolute;left:0;top:20%;height:60%;width:3px;border-radius:2px;background:var(--accent,#2454bd)
}
.daily-picker .segments button[aria-pressed=true],.daily-picker .primary:enabled{background:var(--accent,#2454bd);color:var(--on,#fff);font-weight:600}
.daily-picker .primary{padding:6px 11px}.daily-picker button:disabled{cursor:not-allowed;color:var(--mute,#5a5c63);background:var(--panel,#f7f7f8)}
.daily-picker .bar,.daily-picker #pref{padding:10px 12px;flex:none}.daily-picker .bar{flex-wrap:wrap}
.daily-picker .find{margin:1px 12px 10px;border:1px solid var(--border,#e5e6ea);padding:0 9px;flex:none;border-radius:8px;background:var(--paper,#fff)}
.daily-picker .find:focus-within{border:1px solid var(--accent,#2454bd);outline:0;box-shadow:0 0 0 2px color-mix(in srgb,var(--accent,#2454bd) 26%,transparent)}
.daily-picker input{flex:1;font:inherit;border:0;outline:none;background:none;padding:7px 0;margin:0;color:inherit}
.daily-picker svg{width:16px;height:16px;flex:none}.daily-picker .brand{display:inline-flex;flex:none;padding:2px;background:#fff;color:#141518;border-radius:5px}.daily-picker .brand svg{width:1em;height:1em}
.daily-picker .catalog{display:flex;height:276px;min-height:76px;border-block:1px solid var(--border,#e5e6ea)}
.daily-picker #brands,.daily-picker #choices{overflow:auto;overscroll-behavior:contain;padding:6px;scrollbar-width:thin}
.daily-picker #brands{width:44px;flex:none;border-right:1px solid var(--border,#e5e6ea);padding:4px 2px 14px;scroll-padding-block:6px 12px;scrollbar-width:none}
.daily-picker #brands button{margin:3px auto;width:34px;height:34px;justify-content:center;padding:0}
.daily-picker #choices{flex:1}.daily-picker small{display:block;font-size:12px;line-height:18px;color:var(--mute,#5a5c63);font-weight:400}
.daily-picker #choices>small{padding:6px 7px;text-wrap:balance}.daily-picker .option{width:100%}.daily-picker .option[aria-pressed=true] small{color:inherit}
.daily-picker #pref>.row{margin-top:7px;flex-wrap:wrap}.daily-picker .end{margin-left:auto}
@media(max-width:450px){.daily-picker .segments button{padding:4px 6px}.daily-picker .bar,.daily-picker #pref{padding:8px}}
`
const compactScopes={...scopes,thread:'本会话',bot_project_default:'助手'}
export function ModelPicker({anchor,models,context,current,scopeKeys=['turn_once','thread','bot_project_default'],initialScope,
  label,onApply,onFollow,onManage,confirmLabel='应用选择'}){
  const el=document.createElement('dialog'), get=id=>el.querySelector('#'+id)
  const trigger=anchor.dataset.a
  el.className='picker daily-picker'
  el.setAttribute('aria-label','选择模型')
  let scope=initialScope||scopeKeys[0], active=models.find(m=>m.connectionId===current?.connectionId&&m.modelId===current.modelId)
  let effort=current?.effort,filter=active?.providerBrand||'',brands,shown
  const issue=m=>check(m,{...context,overrideScope:scope,hasBinding:false})
  el.innerHTML=`<style>${css}</style><div class="row bar"><b class="grow">${esc(label)}</b><div id="scope"></div>${ib('dismiss','关闭','X')}</div>
    <label class="row find">${icon('Search')}<input type="search" id="find" autofocus placeholder="搜索品牌、账户或型号" aria-label="搜索模型"></label>
    <div class="catalog"><div id="brands" role="group" aria-label="品牌"></div><div id="choices"></div></div><div id="pref"></div>`
  function position(){
    if(!el.open)return
    if(!anchor.isConnected){el.close();return}
    const r=anchor.getBoundingClientRect(),above=r.top-14,below=innerHeight-r.bottom-14
    const up=above>below
    el.style.maxHeight=Math.max(1,up?above:below)+'px'
    const x=r.left+r.width/2<innerWidth/2?r.left:r.right-el.offsetWidth
    el.style.left=Math.max(8,Math.min(innerWidth-el.offsetWidth-8,x))+'px'
    el.style.top=(up?r.top-6-el.offsetHeight:r.bottom+6)+'px'
  }
  function fill(){
    const list=models.filter(m=>!m.owner||m.owner===context.projectId&&scope!=='global_role_default')
    if(!list.includes(active))active=null
    const q=get('find').value.trim().toLowerCase()
    brands=[...new Set(list.map(m=>m.providerBrand))]
    if(q||!brands.includes(filter))filter=''
    get('scope').innerHTML=scopeKeys.length>1?segments('scope',Object.fromEntries(scopeKeys.map(k=>[k,compactScopes[k]])),scope,'作用范围'):`<small>${scopes[scope]}</small>`
    get('brands').innerHTML=['',...brands].map((k,i)=>{
      const title=list.find(m=>m.providerBrand===k)?.brandLabel||k||'全部品牌'
      return btn('brand:'+i,k?brand(k):icon('LayoutGrid'),'','ib',{ariaPressed:filter===k,ariaLabel:title,title})
    }).join('')
    shown=list.filter(m=>(!filter||filter===m.providerBrand)&&[m.brandLabel,m.providerBrand,m.accountLabel,m.modelId,m.area].join(' ').toLowerCase().includes(q))
    let prev
    get('choices').innerHTML=shown.map((m,i)=>{
      const title=[m.brandLabel||m.providerBrand,m.accountLabel,m.area,billing[m.billingBucket]].filter(Boolean).join(' · ')
      const group=prev===m.connectionId?'':`<small class="row">${brand(m.providerBrand,15)}${esc(title)}</small>`
      prev=m.connectionId
      const error=issue(m),risk=context.author&&familyRisk(context.author,m)
      const hint=m.enabled===false?'模型已停用':error?failures[error]:risk?failures[risk]:context.author?'不同家族':m.capabilities?.join(' · ')||health[m.healthState]
      return group+btn('model:'+i,sub(esc(m.modelId),esc(hint))+(active===m?icon('Check'):''),'','option',{ariaPressed:active===m&&!error,disabled:!!error})
    }).join('')||'<small>没有匹配的模型</small>'
    const levels=active?.efforts||[]
    if(!levels.includes(effort))effort=levels.includes('标准')?'标准':levels[0]||'标准'
    const error=issue(active)
    get('pref').innerHTML=`<small>${privacy[context.privacyTier]} · ${active?esc(active.modelId+' · '+active.accountLabel):'请选择模型'}${active&&error?' · '+failures[error]:''}</small>
      <div class="row">${levels.length?segments('effort',Object.fromEntries(levels.map((v,i)=>[i,v])),String(levels.indexOf(effort)),'思考深度'):''}
      ${onFollow?btn('follow',scope==='global_role_default'?'清除分配':'恢复跟随'):''}
      ${onManage?ib('manage','管理连接','Settings'):''}<span class="end"></span>${primary('apply',confirmLabel,!!error||!shown.includes(active))}</div>`
    position()
  }
  el.onclick=e=>{
    const action=e.target.closest('button')?.dataset.a
    if(!action)return
    const [key,i]=action.split(':')
    if(key==='dismiss')return el.close()
    if(key==='manage'){el.close();return onManage()}
    if(key==='follow'){el.close();return onFollow(scope)}
    if(key==='apply'&&!issue(active)&&shown.includes(active)){
      el.close()
      return onApply({connectionId:active.connectionId,modelId:active.modelId,overrideScope:scope,effort})
    }
    if(key==='brand'){filter=brands[i-1]||'';get('find').value='';get('choices').scrollTop=0}
    if(key==='model'){if(active!==shown[i])effort=null;active=shown[i]}
    if(key==='effort')effort=active.efforts[i]
    if(key==='scope')scope=i
    fill()
    el.querySelector(`[data-a="${action}"]`)?.focus()
  }
  get('find').oninput=fill
  el.onkeydown=e=>{
    if(e.isComposing)return
    const items=[...el.querySelectorAll('.option:enabled')]
    if(e.key==='Enter'&&e.target===get('find'))items[0]?.click()
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault()
      const i=items.indexOf(e.target)
      items[i<0?0:(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()
    }
  }
  el.onpointerdown=e=>{
    const r=el.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)el.close()
  }
  el.onclose=()=>{
    window.removeEventListener('resize',position)
    document.removeEventListener('scroll',position,true)
    el.remove()
    requestAnimationFrame(()=>{
      const target=anchor.isConnected?anchor:trigger&&document.querySelector(`[data-a="${CSS.escape(trigger)}"]`)
      target?.focus({preventScroll:true})
    })
  }
  document.body.append(el);fill();el.showModal();position()
  el.querySelector('#brands [aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  el.querySelector('.option[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  window.addEventListener('resize',position)
  document.addEventListener('scroll',position,true)
  return el
}
