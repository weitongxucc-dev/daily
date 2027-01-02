import icons from './icons.js'
import logos from './logos.js'
export const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let n=0
export const icon=k=>Object.hasOwn(icons,k)?icons[k]:''
export const brand=(k,size=20)=>{
  const prefix='brand'+(++n)+'-'
  const svg=Object.hasOwn(logos,k)&&logos[k].replaceAll('id="',`id="${prefix}`).replaceAll('url(#',`url(#${prefix}`)
  return `<span class="brand" aria-hidden="true" style="font-size:${size}px">${svg||icon(k==='gateway'?'Building2':'Cable')}</span>`
}
export function btn(a,t,i='',cl='',attr={}){
  let attrs=attr
  if(typeof attr!=='string'){
    const {ariaPressed,ariaCurrent,ariaSelected,ariaLabel,disabled,title}=attr
    attrs=Object.entries({'aria-pressed':ariaPressed,'aria-current':ariaCurrent,'aria-selected':ariaSelected,
      'aria-label':ariaLabel,title}).filter(([,v])=>v!=null).map(([k,v])=>`${k}="${esc(v)}"`).join(' ')+(disabled?' disabled':'')
  }
  return `<button type="button" data-a="${esc(a)}" class="${cl}" ${attrs}>${icon(i)}${t}</button>`
}
export const ib=(a,t,i,cl='',props={})=>btn(a,'',i,'ib '+cl,{ariaLabel:t,title:t,...props})
export const segments=(key,choices,value,label)=>`<div class="segments" role="group" aria-label="${esc(label)}">${Object.entries(choices).map(([k,t])=>btn(key+':'+k,esc(t),'','',{ariaPressed:k===value,ariaCurrent:key==='tab'&&k===value?'page':null})).join('')}</div>`
export const sub=(t,d)=>`<span class="grow"><b>${t}</b>${d?`<small>${d}</small>`:''}</span>`
export const line=(a,i,t,d='',end=icon('ChevronRight'))=>btn(a,`${i.startsWith('<')?i:icon(i)}${sub(t,d)}${end}`,'','line')
export const tip=(t,bad=false)=>`<div class="note ${bad?'bad':''}" role="status">${icon(bad?'CircleAlert':'Info')}<span>${t}</span></div>`
export const tick=(id,t,on=false)=>`<label class="row tick"><input id="${id}" type="checkbox" ${on?'checked':''}>${t}</label>`
export const toggle=(a,t,on,disabled=false)=>btn(a,'','','switch',`role="switch" aria-checked="${on}" aria-label="${esc(t)}" ${disabled?'disabled':''}`)
export const face=(i,size=32)=>`<span aria-hidden="true" class="face actor${i}" style="--d:${size}px"></span>`
export const primary=(a,t,disabled=false)=>btn(a,t,'','primary',{disabled})
export const foot=(...actions)=>`<footer>${actions.join('')}</footer>`
export const title=(t,d='',action='')=>`<div class="row wrap heading"><div class="grow"><h1>${t}</h1>${d?`<p>${d}</p>`:''}</div>${action}</div>`
