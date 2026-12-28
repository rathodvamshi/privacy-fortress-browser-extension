(()=>{"use strict";
const generic        ={key:'generic',hosts:[],input:'textarea,[contenteditable=true]',replies:'[data-message-author-role=assistant]',path:/^\/chat\/([^/]+)/,endpoint:/$^/}
const sites          =[
 {key:'chatgpt',hosts:['chatgpt.com','chat.openai.com'],input:'#prompt-textarea,#mobile-composer-prompt,textarea[data-mobile-composer-prompt],textarea[name="prompt"],div.ProseMirror[contenteditable="true"],[data-lexical-editor="true"][contenteditable="true"],div[contenteditable="true"][role="textbox"]',replies:'[data-message-author-role="assistant"] .markdown,article[data-turn="assistant"] .markdown,[data-message-author-role="assistant"],[data-turn="assistant"],main .markdown,main [class*="prose"]',path:/\/c\/([^/]+)/,endpoint:/\/(?:f\/)?conversation\/?$/},
 {key:'claude',hosts:['claude.ai'],input:'div.ProseMirror[contenteditable=true],div[contenteditable=true][data-testid=chat-input]',replies:'.font-claude-response,[data-testid=assistant-message]',path:/\/chat\/([^/]+)/,endpoint:/\/(?:completion|retry_completion)\/?$/},
 {key:'gemini',hosts:['gemini.google.com'],input:'rich-textarea [contenteditable=true]',replies:'model-response message-content',path:/\/app\/([^/]+)/,endpoint:/\/StreamGenerate$/},
 {key:'perplexity',hosts:['www.perplexity.ai','perplexity.ai'],input:'#ask-input,textarea[placeholder]',replies:'[data-testid=answer],.prose',path:/\/search\/([^/]+)/,endpoint:/\/(?:perplexity_ask|ask)\/?$/},
 {key:'copilot',hosts:['copilot.microsoft.com'],input:'#userInput,textarea',replies:'[data-content=ai-message],[data-testid=assistant-message]',path:/\/chats\/([^/]+)/,endpoint:/\/(?:chat|messages)\/?$/}
]
function adapter(host       ){return sites.find(a=>a.hosts.includes(host))||generic}
function conversation(a        ,path       ){
 const raw=path.match(a.path)?.[1]||''
 if(!raw)return ''
 try{return decodeURIComponent(raw).replace(/[^\w.-]/g,'_').slice(0,240)}
 catch{return raw.replace(/[^\w.-]/g,'_').slice(0,240)}
}
function decodeBody(body    )                                                  {
 if(typeof body==='string')return {text:body,kind:'string'}
 if(typeof URLSearchParams!=='undefined'&&body instanceof URLSearchParams)return {text:body.toString(),kind:'params'}
 if(typeof ArrayBuffer!=='undefined'&&(body instanceof ArrayBuffer||ArrayBuffer.isView(body))){
  try{
   const bytes=body instanceof ArrayBuffer?new Uint8Array(body):new Uint8Array(body.buffer,body.byteOffset,body.byteLength)
   return {text:new TextDecoder().decode(bytes),kind:'bytes'}
  }catch{return null}
 }
 return null
}
function encodeBody(value       ,kind                          ){
 if(kind==='bytes')return new TextEncoder().encode(value)
 if(kind==='params'&&typeof URLSearchParams!=='undefined')return new URLSearchParams(value)
 return value
}
function parseBody(body    ,site       ){
 const decoded=decodeBody(body)
 if(!decoded)return null
 const encoded=decoded.text
 if(encoded.length>8000000)return null
 try{
  if(site==='gemini'&&encoded.includes('f.req=')){
   const form=new URLSearchParams(encoded)
   const shell=JSON.parse(form.get('f.req') ),data=JSON.parse(shell[1])
   if(typeof data[0]?.[0]!=='string')return null
   return {text:data[0][0],write(value       ){data[0][0]=value;shell[1]=JSON.stringify(data);form.set('f.req',JSON.stringify(shell));return encodeBody(form.toString(),decoded.kind)}}
  }
  const data=JSON.parse(encoded)
  if(['variant','regenerate'].includes(data.action)&&!data.messages?.length&&!data.prompt&&!data.query&&!data.text&&!data.message&&!data.query_str)return {retry:true}
  const last=data.messages?.at(-1)
  const slots      =[[data,'prompt'],[data,'query_str'],[data,'query'],[data,'message'],[data,'text'],[last?.content?.parts,0],[last,'content'],[last?.content?.at?.(-1),'text']]
  if(last&&Array.isArray(last.content?.parts)&&last.content.parts.length>1){
   const textParts=last.content.parts.map((p    ,idx       )=>typeof p==='string'&&p.trim()?[last.content.parts,idx]:null).filter(Boolean)
   if(textParts.length===1)slots.push(textParts[0])
  }
  if(last&&Array.isArray(last.content)&&last.content.length>1){
   const textParts=last.content.map((p    )=>typeof p?.text==='string'&&p.text.trim()?[p,'text']:null).filter(Boolean)
   if(textParts.length===1)slots.push(textParts[0])
  }
  const found=slots.filter(([obj,k])=>typeof obj?.[k]==='string'&&obj[k].trim())
  if(found.length!==1)return null
  const [obj,k]=found[0]
  return {text:obj[k],write(value       ){obj[k]=value;return encodeBody(JSON.stringify(data),decoded.kind)}}
 }catch{return null}
}
function holdback(text       ,done=false){
 if(done)return text
 return text.replace(/\[{1,2}(?:PII:?)?[a-z_0-9]{0,32}\]?$/i,tail=>tail.endsWith(']')&&!tail.startsWith('[[')?tail:'')
}
const PALETTE=[
 {type:'PERSON',d:'103,191,235',l:'14,116,176'},    // Soft Sky
 {type:'ORG',d:'176,154,238',l:'109,62,196'},       // Muted Lavender
 {type:'EMAIL',d:'228,187,108',l:'161,102,28'},     // Warm Sand
 {type:'PHONE',d:'94,204,186',l:'15,118,110'},      // Calm Seafoam
 {type:'USERNAME',d:'232,140,156',l:'172,48,74'},   // Dusty Rose
 {type:'ADDRESS',d:'146,162,235',l:'67,82,178'},    // Soft Periwinkle
 {type:'CITY',d:'230,164,116',l:'174,84,32'},       // Warm Apricot
 {type:'SECRET',d:'210,150,224',l:'142,52,158'},    // Soft Lilac
 {type:'PRIVATE',d:'118,204,148',l:'28,124,72'},    // Quiet Sage
 {type:'URL',d:'106,198,218',l:'18,122,148'}        // Mist Aqua
]
function detectDark(){
 try{
  const html=document.documentElement,body=document.body
  const attr=(html?.getAttribute?.('data-theme')||body?.getAttribute?.('data-theme')||'').toLowerCase()
  if(attr==='dark')return true
  if(attr==='light')return false
  if(html?.classList?.contains?.('dark')||body?.classList?.contains?.('dark'))return true
  if(html?.classList?.contains?.('light')||body?.classList?.contains?.('light'))return false
  if(typeof getComputedStyle==='function'&&body){
   const bg=getComputedStyle(body).backgroundColor||getComputedStyle(html).backgroundColor||''
   const m=bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/)
   if(m&&(m[4]===undefined||parseFloat(m[4])>0.1)){
    const lum=(0.299*+m[1]+0.587*+m[2]+0.114*+m[3])/255
    return lum<0.5
   }
  }
  if(typeof matchMedia==='function')return matchMedia('(prefers-color-scheme: dark)').matches
 }catch{}
 return false
}
function clipBounds(editor            ){
 const vw=typeof innerWidth==='number'?innerWidth:9999
 const vh=typeof innerHeight==='number'?innerHeight:9999
 const raw=editor.getBoundingClientRect()
 let left=Math.max(0,raw.left??0)
 let top=Math.max(0,raw.top??0)
 let right=Math.min(vw,raw.right??vw)
 let bottom=Math.min(vh,raw.bottom??vh)
 if(typeof getComputedStyle==='function'){
  let p=editor.parentElement
  while(p&&p!==document.documentElement){
   const cs=getComputedStyle(p)
   if(/auto|scroll|hidden|clip/.test((cs.overflowX||'')+' '+(cs.overflowY||''))){
    const r=p.getBoundingClientRect()
    left=Math.max(left,r.left??0)
    top=Math.max(top,r.top??0)
    right=Math.min(right,r.right??vw)
    bottom=Math.min(bottom,r.bottom??vh)
   }
   p=p.parentElement
  }
 }
 return {raw,left,top,right,bottom,vw,vh}
}
function matchNodeOffset(text       ,data       ,offset       ){
 let idx=text.indexOf(data,offset)
 if(idx>=0)return idx
 if(data.includes('\u00a0')||text.includes('\u00a0')){
  idx=text.replace(/\u00a0/g,' ').indexOf(data.replace(/\u00a0/g,' '),offset)
  if(idx>=0)return idx
 }
 return -1
}
function layer(){
 const host=document.createElement('div')
 host.setAttribute?.('data-privacy-fortress-overlay','true')
 host.style.cssText='all:initial!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;pointer-events:none!important;z-index:2147483646!important;display:block!important;overflow:visible!important'
 const root=host.attachShadow({mode:'closed'})
 root.innerHTML='<style>'
  +':host{all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646}'
  +'*{box-sizing:border-box;font:12px/1.35 system-ui,-apple-system,Segoe UI,sans-serif}'
  +'.marks,.toast,.reader,.mirror{position:fixed;pointer-events:none}'
  +'.marks{inset:0}'
  +'button{border:0;cursor:pointer;pointer-events:auto;color:#fff;background:#126950;border-radius:15px;padding:4px 9px;font-weight:600;transition:transform 120ms ease,background-color 140ms ease,opacity 140ms ease}'
  +'button:hover{background:#0d523e}'
  +'.box{position:fixed;pointer-events:none;border-radius:5px;border:0;background:rgba(103,191,235,0.16);opacity:1;will-change:opacity;transition:left 85ms cubic-bezier(.22,1,.36,1),top 85ms cubic-bezier(.22,1,.36,1),width 85ms cubic-bezier(.22,1,.36,1),height 85ms cubic-bezier(.22,1,.36,1),opacity 140ms ease,background-color 140ms ease}'
  +'.box.instant{transition:opacity 140ms ease,background-color 140ms ease}'
  +'.box.enter{opacity:0}'
  +'.box.leave{opacity:0;pointer-events:none}'
  +'@media (prefers-reduced-motion:reduce){.box,button{transition:none!important}}'
  +'.x{position:fixed;padding:0;width:17px;height:17px;line-height:16px;font-size:12px;text-align:center;z-index:4;border-radius:50%;background:rgba(28,32,38,0.86);color:rgba(255,255,255,0.92);border:0;box-shadow:0 2px 8px rgba(0,0,0,0.28);backdrop-filter:blur(8px);opacity:0.94}'
  +'.x:hover{transform:scale(1.1);opacity:1;background:rgba(190,48,68,0.94);color:#fff}'
  +'.tip{position:fixed;pointer-events:none;z-index:5;padding:3px 8px;border-radius:8px;font-size:11px;font-weight:500;line-height:1.2;white-space:nowrap;color:#f8fafc;background:rgba(20,24,30,0.92);box-shadow:0 4px 12px rgba(0,0,0,0.26);backdrop-filter:blur(8px);transform:translate(-50%,-100%);opacity:0;transition:opacity 120ms ease}'
  +'.tip.light{color:#182026;background:rgba(255,255,255,0.94);box-shadow:0 4px 12px rgba(0,0,0,0.14)}'
  +'.tip.show{opacity:1}'
  +'.timer{position:fixed;right:16px;bottom:14px;pointer-events:none;z-index:4;display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:999px;font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums;color:rgba(255,255,255,0.92);background:rgba(10,10,10,0.72);border:1px solid rgba(255,255,255,0.14);backdrop-filter:blur(12px);box-shadow:0 2px 10px rgba(0,0,0,0.28);transition:color 180ms ease,border-color 180ms ease,background-color 180ms ease}'
  +'.timer[hidden]{display:none}'
  +'.timer.light{color:#09090b;background:rgba(255,255,255,0.82);border-color:rgba(0,0,0,0.10);box-shadow:0 2px 10px rgba(0,0,0,0.08)}'
  +'.timer.warn{color:#fde68a;border-color:rgba(245,158,11,0.45)}'
  +'.timer.light.warn{color:#b45309;border-color:rgba(217,119,6,0.45)}'
  +'.timer i{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:0.85}'
  +'.toast{left:50%;top:14px;transform:translateX(-50%);max-width:92vw;background:rgba(16,76,64,0.92);color:#fff;padding:6px 12px;border-radius:15px;box-shadow:0 4px 16px rgba(0,0,0,0.22);border:1px solid rgba(255,255,255,0.18);z-index:5;pointer-events:auto;backdrop-filter:blur(8px)}'
  +'.dark .toast{background:rgba(15,23,42,0.88);color:#f1f5f9;border-color:rgba(255,255,255,0.16)}'
  +'.toast button{margin-left:10px;padding:2px 8px;background:rgba(255,255,255,0.18);color:#fff}'
  +'.toast button:hover{background:rgba(255,255,255,0.28)}'
  +'.reader{bottom:24px;right:24px;pointer-events:auto;white-space:pre-wrap;background:rgba(255,255,255,0.96);color:#12382d;box-shadow:0 8px 38px rgba(23,53,38,0.22);border:1px solid #c6dcd6;width:min(460px,92vw);max-height:40vh;overflow:auto;border-radius:14px;padding:14px;overflow-wrap:anywhere;line-height:1.5;z-index:5;backdrop-filter:blur(10px)}'
  +'.dark .reader{background:rgba(18,22,26,0.94);color:#e5eef0;border-color:rgba(255,255,255,0.14);box-shadow:0 12px 42px rgba(0,0,0,0.5)}'
  +'.reader button{margin:0 6px 8px 0}'
  +'.mirror{position:fixed;visibility:hidden;pointer-events:none;white-space:pre-wrap;overflow-wrap:break-word;word-wrap:break-word;margin:0;border-color:transparent;border-style:solid;color:transparent}'
  +'</style>'
 function ensureMounted(){
  if(document.documentElement&&host.isConnected===false){
   document.documentElement.append(host)
  }
  const dark=detectDark()
  marks.className=dark?'marks dark':'marks'
  toast.className=dark?'toast dark':'toast'
  reader.className=dark?'reader dark':'reader'
 }
 function make(cls       ){const el=document.createElement('div');el.className=cls;root.append(el);return el}
 const marks=make('marks'),toast=make('toast'),reader=make('reader')
 toast.hidden=reader.hidden=true
 if(document.documentElement)document.documentElement.append(host)
 let boxes      =[],boxNodes=new Map            (),colorSlots=new Map               (),hoveredKey=''
 let timer    ,hover    ,shown='',dismissed='',lastCount=0
 const x=document.createElement('button');x.className='x';x.textContent='×';x.setAttribute?.('aria-label',"Don't mask");x.hidden=true;root.append(x)
 const tip=document.createElement('div');tip.className='tip';tip.textContent="Don't mask";tip.hidden=true;root.append(tip)
 const clock=document.createElement('div');clock.className='timer';clock.hidden=true;root.append(clock)
 const clockDot=document.createElement('i'),clockText=document.createElement('span')
 clock.append(clockDot,clockText)
 let expiresAt=0,clockTimer    =null
 function stopClock(){
  if(clockTimer!==null&&typeof clearInterval==='function')clearInterval(clockTimer)
  clockTimer=null
 }
 function renderClock(){
  const left=expiresAt?Math.max(0,expiresAt-Date.now()):0
  if(left<=0){
   expiresAt=0
   stopClock()
   clockText.textContent=''
   clock.hidden=true
   return
  }
  const s=Math.ceil(left/1000),m=Math.floor(s/60),r=s%60
  const warn=left<=120000
  clock.className=(detectDark()?'timer':'timer light')+(warn?' warn':'')
  clockText.textContent=String(m).padStart(2,'0')+':'+String(r).padStart(2,'0')
  clock.hidden=false
 }
 function setTimer(ts       ){
  expiresAt=typeof ts==='number'&&ts>Date.now()?ts:0
  stopClock()
  renderClock()
  if(expiresAt&&typeof setInterval==='function')clockTimer=setInterval(renderClock,1000)
 }
 function showTip(label        ){
  const vw=typeof innerWidth==='number'?innerWidth:9999
  const left=Math.max(40,Math.min(vw-40,(parseFloat(x.style.left)||0)+8))
  const top=Math.max(24,(parseFloat(x.style.top)||0)-6)
  tip.textContent=label||"Don't mask"
  tip.className=detectDark()?'tip show':'tip light show'
  tip.style.left=left+'px'
  tip.style.top=top+'px'
  tip.hidden=false
 }
 function hideTip(){tip.className=detectDark()?'tip':'tip light';tip.hidden=true}
 function pickColorSlot(valueKey       ,type       ,usedSlots            ){
  const existing=colorSlots.get(valueKey)
  if(existing!==undefined&&!usedSlots.has(existing)){
   usedSlots.add(existing)
   return existing
  }
  const pref=PALETTE.findIndex(p=>p.type===type)
  if(pref>=0&&!usedSlots.has(pref)){
   colorSlots.set(valueKey,pref)
   usedSlots.add(pref)
   return pref
  }
  for(let i=0;i<PALETTE.length;i++){
   if(!usedSlots.has(i)){
    colorSlots.set(valueKey,i)
    usedSlots.add(i)
    return i
   }
  }
  const fallback=existing??(colorSlots.size%PALETTE.length)
  colorSlots.set(valueKey,fallback)
  return fallback
 }
 function styleBox(el    ,rgb       ,dark        ,isHover        ){
  if(!el?.style)return
  el.style.border='0'
  if(dark){
   el.style.backgroundColor='rgba('+rgb+','+(isHover?'0.25':'0.15')+')'
   el.style.backgroundImage='linear-gradient(180deg, rgba(255,255,255,'+(isHover?'0.07':'0.03')+'), rgba(255,255,255,0))'
  }else{
   el.style.backgroundColor='rgba('+rgb+','+(isHover?'0.20':'0.12')+')'
   el.style.backgroundImage='linear-gradient(180deg, rgba(255,255,255,'+(isHover?'0.26':'0.16')+'), rgba(255,255,255,0))'
  }
 }
 function setHovered(groupKey       ){
  if(hoveredKey===groupKey)return
  hoveredKey=groupKey
  const dark=detectDark()
  for(const [k,rec] of boxNodes.entries()){
   styleBox(rec.el,rec.rgb,dark,!!groupKey&&k.startsWith(groupKey+'#'))
  }
 }
 x.onpointerdown=e=>{e.preventDefault();e.stopPropagation()}
 x.onpointerenter=()=>{
  clearTimeout(hover)
  const activeBox=boxes.find(b=>b.groupKey===hoveredKey)
  const tipText=activeBox?.reason?activeBox.reason+" · Don't mask":"Don't mask"
  showTip(tipText)
 }
 x.onpointerleave=()=>{hideTip();hover=setTimeout(()=>{x.hidden=true;setHovered('')},220)}
 window.addEventListener('pointermove',e=>{
  if(e.target===host||!boxes.length)return
  const hit=boxes.find(b=>e.clientX>=b.left-3&&e.clientX<=b.right+3&&e.clientY>=b.top-3&&e.clientY<=b.bottom+3)
  clearTimeout(hover)
  if(!hit){hover=setTimeout(()=>{x.hidden=true;hideTip();setHovered('')},220);return}
  setHovered(hit.groupKey)
  const anchor=boxes.find(b=>b.groupKey===hit.groupKey)||hit
  const vw=typeof innerWidth==='number'?innerWidth:9999
  x.hidden=false
  x.style.left=Math.max(2,Math.min(vw-19,anchor.right-7))+'px'
  x.style.top=Math.max(2,anchor.top-9)+'px'
  x.onclick=event=>{event.preventDefault();event.stopPropagation();hideTip();hit.ignore()}
 },{passive:true})
 function note(message       ,undo          ,ms=3500){
  ensureMounted()
  toast.textContent=message;toast.hidden=false;clearTimeout(timer)
  if(undo){const b=document.createElement('button');b.textContent='Undo';b.onclick=()=>{toast.hidden=true;undo()};toast.append(b)}
  timer=setTimeout(()=>{toast.hidden=true;toast.replaceChildren()},ms)
 }
 function clear(){
  marks.replaceChildren()
  boxNodes.clear()
  boxes=[]
  hoveredKey=''
  lastCount=0
  x.hidden=true
  hideTip()
  x.onclick=null
 }
 function draw(editor            ,text       ,spans      ,ignore         ,instant=false){
  ensureMounted()
  if(!spans.length){clear();return}
  lastCount=spans.length
  const dark=detectDark()
  const clip=clipBounds(editor),bounds=clip.raw
  const area=typeof HTMLTextAreaElement!=='undefined'&&editor instanceof HTMLTextAreaElement
  let source    =editor,mirror    =null
  let clipLeft=clip.left,clipTop=clip.top,clipRight=clip.right,clipBottom=clip.bottom
  if(area){
   mirror=make('mirror')
   if(typeof getComputedStyle==='function'){
    const css=getComputedStyle(editor)
    for(const k of ['fontFamily','fontSize','fontWeight','fontStyle','fontVariant','fontStretch','lineHeight','letterSpacing','wordSpacing','textAlign','textTransform','paddingTop','paddingRight','paddingBottom','paddingLeft','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','direction','tabSize','textIndent','overflowWrap','wordBreak']){
     if(css[k]!==undefined)mirror.style[k]=css[k]
    }
   }
   mirror.style.boxSizing='border-box'
   const w=editor.clientWidth||(bounds.width||0)
   const h=editor.clientHeight||(bounds.height||0)
   const cl=editor.clientLeft||0,ct=editor.clientTop||0
   const sl=editor.scrollLeft||0,st=editor.scrollTop||0
   Object.assign(mirror.style,{
    width:(bounds.width||w)+'px',
    height:(bounds.height||h)+'px',
    left:((bounds.left??0)-sl)+'px',
    top:((bounds.top??0)-st)+'px',
    overflow:'hidden'
   })
   clipLeft=Math.max(clipLeft,(bounds.left??0)+cl)
   clipTop=Math.max(clipTop,(bounds.top??0)+ct)
   clipRight=Math.min(clipRight,(bounds.left??0)+cl+w)
   clipBottom=Math.min(clipBottom,(bounds.top??0)+ct+h)
   mirror.textContent=text
   source=mirror
  }
  const usedSlots=new Set        ()
  const nextKeys=new Set        ()
  const nextBoxes      =[]
  const entered      =[]
  const occurrence=new Map               ()
  if(colorSlots.size>300)colorSlots.clear()
  const padX=2.5,padY=1.5
  const walker=document.createTreeWalker(source,NodeFilter.SHOW_TEXT)
  let n,offset=0,index=0
  while((n=walker.nextNode())){
   const data=n.data||''
   if(!data)continue
   const start=matchNodeOffset(text,data,offset)
   if(start<0)continue
   offset=start+data.length
   while(index<spans.length&&spans[index][1]<=start)index++
   for(let j=index;j<spans.length&&spans[j][0]<offset;j++){
    const [a,b,type,action,reason]=spans[j]
    const rawVal=text.slice(a,b)
    const normVal=rawVal.normalize('NFKC').trim().toLowerCase()
    const slot=pickColorSlot(normVal,type||'PRIVATE',usedSlots)
    const entry=PALETTE[slot]
    const rgb=dark?entry.d:entry.l
    const occ=occurrence.get(normVal)||0
    occurrence.set(normVal,occ+1)
    const range=document.createRange()
    const rs=Math.max(0,a-start),re=Math.min(data.length,b-start)
    if(rs>=re)continue
    range.setStart(n,rs);range.setEnd(n,re)
    let rIdx=0
    for(const rect of range.getClientRects()){
     const top=Math.max(clipTop,rect.top-padY)
     const bottom=Math.min(clipBottom,rect.bottom+padY)
     const left=Math.max(clipLeft,rect.left-padX)
     const right=Math.min(clipRight,rect.right+padX)
     if(top>=bottom||left>=right)continue
     const groupKey=normVal+'#'+occ
     const key=groupKey+'#'+(rIdx++)
     nextKeys.add(key)
     let rec=boxNodes.get(key)
     if(!rec){
      const el=document.createElement('div')
      el.className='box enter'
      marks.append(el)
      rec={el,rgb}
      boxNodes.set(key,rec)
      entered.push(el)
     }else{
      rec.rgb=rgb
      rec.el.classList?.remove?.('leave')
     }
     if(instant)rec.el.classList?.add?.('instant')
     else rec.el.classList?.remove?.('instant')
     Object.assign(rec.el.style,{
      top:top.toFixed(1)+'px',
      left:left.toFixed(1)+'px',
      width:(right-left).toFixed(1)+'px',
      height:(bottom-top).toFixed(1)+'px'
     })
     styleBox(rec.el,rgb,dark,hoveredKey===groupKey)
     nextBoxes.push({key,groupKey,type:type||'SENSITIVE',action:action||'mask',reason:reason||'',rgb,top,bottom,left,right,ignore:()=>ignore(rawVal)})
    }
   }
  }
  if(mirror)mirror.remove()
  if(entered.length){
   requestAnimationFrame(()=>{for(const el of entered)el.classList?.remove?.('enter')})
  }
  for(const [k,rec] of [...boxNodes.entries()]){
   if(!nextKeys.has(k)){
    boxNodes.delete(k)
    if(hoveredKey&&k.startsWith(hoveredKey+'#')){hoveredKey='';x.hidden=true;hideTip()}
    rec.el.classList?.add?.('leave')
    setTimeout(()=>rec.el.remove?.(),160)
   }
  }
  boxes=nextBoxes
 }
 function show(value       ,key       ){
  ensureMounted()
  if(!value){reader.hidden=true;reader.replaceChildren();shown=dismissed='';return}
  if(dismissed===key||shown===value)return
  shown=value
  const head=document.createElement('div'),title=document.createElement('span')
  const copy=document.createElement('button'),close=document.createElement('button'),body=document.createElement('section')
  head.style.cssText='display:flex;align-items:center;gap:6px;margin-bottom:8px;position:static'
  title.style.cssText='flex:1;font-size:11px;font-weight:600;opacity:0.75'
  title.textContent='Unmasked locally · Private reader'
  body.textContent=value;copy.textContent='Copy';close.textContent='Close'
  copy.onclick=()=>navigator.clipboard.writeText(value).then(()=>note('Copied restored text'),()=>note('Select and copy the text manually'))
  close.onclick=()=>{dismissed=key;reader.hidden=true}
  head.append(title,copy,close)
  reader.replaceChildren(head,body);reader.hidden=false
 }
 function status(){
  return {connected:host.isConnected!==false,boxes:boxes.length,count:lastCount,theme:detectDark()?'dark':'light'}
 }
 return {clear,note,draw,show,ensureMounted,status,setTimer}
}
const site=adapter(location.hostname)
let bridge                 =null,nonce='',ui    =null,editor    =null,last='',spans      =[],version=0,ready=false,timer    ,scheduled=false,responseSeq=0,finalTimer
let prefs    ={live:true,enabled:true,showUnmasked:true},path=location.pathname,temp='pending:'+crypto.randomUUID()
let initialized=false,composing=false,contextInvalidated=false,engineReady=false,lastError='',lastScanAt=0,initAt=Date.now(),bridgeActive=false
let resize                    =null,observer                      =null,routeTimer    =null,pingTimer    =null
function session(){
 const id=conversation(site,location.pathname)
 return id?'chat:'+id:temp
}
function isContextError(err    ){
 const msg=String(err?.message||err||'')
 return msg.includes('Extension context invalidated')||msg.includes('Receiving end does not exist')||typeof chrome==='undefined'||!chrome.runtime?.sendMessage
}
async function rpc(op       ,fields={}){
 if(contextInvalidated)return {failed:true,reason:'context_invalidated'}
 try{
  const res=await chrome.runtime.sendMessage({op,chat:session(),...fields})
  if(op==='preview'||op==='config'||op==='ping'){
   if(res&&!res.failed)engineReady=true
  }
  return res
 }catch(err){
  if(isContextError(err)){
   contextInvalidated=true
   engineReady=false
   lastError='context_invalidated'
  }
  return {failed:true,reason:isContextError(err)?'context_invalidated':'rpc_error'}
 }
}
function textOf(el    ){
 if(!el)return ''
 if(typeof HTMLTextAreaElement!=='undefined'&&el instanceof HTMLTextAreaElement)return el.value
 if(typeof el.value==='string'&&el.tagName==='TEXTAREA')return el.value
 return el.innerText??el.textContent??''
}
function isVisibleEditor(el    ){
 if(!el||el.disabled||el.hidden)return false
 if(el.getAttribute?.('aria-hidden')==='true')return false
 const rects=el.getClientRects?.()
 if(!rects||!rects.length)return false
 if(typeof getComputedStyle==='function'){
  const cs=getComputedStyle(el)
  if(cs.display==='none'||cs.visibility==='hidden'||cs.opacity==='0')return false
 }
 if(el.getBoundingClientRect){
  const r=el.getBoundingClientRect()
  if(r.width!==undefined&&r.height!==undefined&&(r.width<=0||r.height<=0))return false
 }
 return true
}
function findEditor(){
 const candidates=[...document.querySelectorAll(site.input)]
 const visible=candidates.filter(isVisibleEditor)
 if(!visible.length)return null
 const active=document.activeElement
 const focused=visible.find(el=>el===active||el.contains?.(active))
 return focused||visible[0]
}
function debounceFor(len       ){
 if(len>12000)return 180
 if(len>2000)return 90
 return 40
}
function scanLater(force=false){
 if(!ui||composing)return
 if(!prefs.enabled||!prefs.live||!editor){ready=false;version++;clearTimeout(timer);ui.clear();last='';spans=[];return}
 const cur=textOf(editor)
 if(!force&&ready&&cur===last)return
 ready=false;version++;clearTimeout(timer)
 if(!cur.trim()){ui.clear();last='';spans=[];ready=true;lastScanAt=Date.now();return}
 if(cur.length>50000){
  lastError='Draft too large'
  ui.clear()
  ui.note('Draft is very large (>50k chars). Use the private editor.',undefined,6000)
  return
 }
 const v=version
 timer=setTimeout(async()=>{
  if(composing||v!==version)return
  const value=textOf(editor)
  if(!value.trim()){ui.clear();last='';spans=[];ready=true;lastScanAt=Date.now();return}
  if(!force&&value===last&&spans.length){ready=true;lastScanAt=Date.now();paint();return}
  const res=await rpc('preview',{text:value,fast:true})
  if(v!==version||textOf(editor)!==value)return
  if(!res||res.failed||(!res.spans&&!res.paused)){
   lastError=res?.reason||'preview_failed'
   engineReady=false
   ui.clear()
   if(res?.reason==='context_invalidated')ui.note('Extension reloaded. Refresh this tab to resume protection.')
   else if(res?.reason==='Draft too large')ui.note('Draft is very large (>50k chars). Use the private editor.',undefined,6000)
   else ui.note('Review unavailable. Use the privacy side panel.')
   return
  }
  if(res.paused){ui.clear();return}
  lastError='';engineReady=true;last=value;spans=res.spans;ready=true;lastScanAt=Date.now();paint()
  if(res.needsDeep){
   rpc('preview',{text:value,fast:false}).then(deep=>{
    if(v!==version||textOf(editor)!==value||!deep?.spans||deep.failed||deep.paused)return
    if(JSON.stringify(deep.spans)!==JSON.stringify(spans)){
     spans=deep.spans;lastScanAt=Date.now();paint(true)
    }
   }).catch(()=>{})
  }
 },debounceFor(cur.length))
}
function paint(instant=false){
 ui?.ensureMounted?.()
 if(ready&&editor&&textOf(editor)===last)ui.draw(editor,last,spans,async(value       )=>{
  const chat=session()
  ready=false
  const result=await rpc('ignore',{value})
  if(chat!==session())return
  scanLater(true)
  if(!result?.failed)ui.note('Unmasked in this chat',async()=>{if(session()===chat){await rpc('undo',{value});scanLater(true)}})
 },instant)
}
let frozen    =null,frozenTimer    =null
function sameDraft(a       ,b       ){
 if(a===b)return true
 const n=(s       )=>s.replace(/\r\n/g,'\n').replace(/\s+/g,' ').trim()
 return n(a)===n(b)
}
function capture(){
 if(!editor||!prefs.enabled)return
 const text=textOf(editor)
 if(!text.trim())return
 frozen={text,chat:session(),spans:ready&&sameDraft(last,text)?spans:null,time:Date.now()}
 clearTimeout(frozenTimer)
 frozenTimer=setTimeout(()=>{if(frozen&&Date.now()-frozen.time>=14900)frozen=null},15000)
}
function attachBridgeListener(){
 window.addEventListener('message',e=>{
  if(e.source!==window||e.origin!==location.origin||e.data?.pf!=='ready'||!e.ports?.[0])return
  if(bridge&&(bridgeActive||Date.now()-initAt>5000))return
  if(bridge){try{bridge.close?.()}catch{}}
  bridge=e.ports[0];nonce=e.data.nonce
  if(pingTimer){clearInterval(pingTimer);pingTimer=null}
  bridge.onmessage=async({data})=>{
   if(data.pf==='blocked'){
    const r=data.reason||'scan_skipped'
    ui?.note('Privacy scan skipped ('+r+'). Message sent normally.',undefined,4500)
    return
   }
   if(data.pf!=='request')return
   bridgeActive=true
   const {text,id}=data
   const reply=(fields    )=>bridge?.postMessage({pf:'result',nonce,id,...fields})
   try{
    if(!prefs.enabled)return reply({paused:true})
    if(typeof text!=='string'||!text.trim())return reply({})
    const current=editor&&sameDraft(textOf(editor),text)
    const sameChat=frozen&&(frozen.chat===session()||frozen.chat.startsWith('pending:')||frozen.chat.startsWith('chat:local-'))
    const saved=frozen&&sameDraft(frozen.text,text)&&sameChat&&Date.now()-frozen.time<15000
    const selected=current&&ready&&sameDraft(last,text)?spans:saved?frozen.spans:null
    const result=await rpc('send',selected?{text,spans:selected}:{text,liveScan:true})
    if(result?.failed)return reply({reason:result?.reason||'send_failed'})
    if(result?.map&&typeof result.map==='object'){labelMap=result.map;mapLoaded=true;if(typeof result.mapVersion==='number')mapVersion=result.mapVersion}
    if(typeof result?.expiresAt==='number')ui?.setTimer?.(prefs.enabled&&result.expiresAt>Date.now()?result.expiresAt:0)
    reply({output:result.output,paused:result.paused});frozen=null;schedule()
   }catch{reply({reason:'handler_error'})}
  }
  bridge.postMessage({pf:'mode',nonce,paused:!prefs.enabled})
 })
}
function requestBridge(){
 if(bridge)return
 try{window.postMessage({pf:'ping'},location.origin)}catch{}
}
async function refresh(){
 frozen=null;ready=false;version++;responseSeq++;labelMap={};mapLoaded=false;mapVersion=-1;pendingUnmaskNodes.clear();waitingForMap.clear();ui?.clear();ui?.show('','')
 const config=await rpc('config')
 if(!config||config.failed){ui?.setTimer?.(0);return}
 prefs=config
 ui?.setTimer?.(prefs.enabled&&config.expiresAt>Date.now()?config.expiresAt:0)
 bridge?.postMessage({pf:'mode',nonce,paused:!prefs.enabled})
 scanLater(true);schedule()
 if(!prefs.enabled||prefs.showUnmasked===false){
  remaskAll()
  return
 }
 await refreshLabelMap([],true,true)
 setTimeout(()=>{if(prefs.enabled&&prefs.showUnmasked!==false&&Object.keys(labelMap).length)scanAllUnmask()},800)
 setTimeout(()=>{if(prefs.enabled&&prefs.showUnmasked!==false&&Object.keys(labelMap).length)scanAllUnmask()},2000)
}
function health(){
 const overlay=ui?.status?.()||{connected:false,boxes:0,count:0,theme:'light'}
 return {
  site:site.key,
  connected:true,
  chat:session(),
  editorDetected:!!editor,
  editorTag:editor?.tagName?.toLowerCase()||'',
  engineReady,
  overlayActive:overlay.connected,
  overlayBoxes:overlay.boxes,
  theme:overlay.theme,
  requestProtectionReady:!!bridge,
  lastScanCount:spans.length,
  lastScanAt,
  enabled:prefs.enabled,
  live:prefs.live,
  error:lastError,
  contextInvalidated
 }
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
 if(m.op==='where')reply({chat:session()})
 else if(m.op==='health')reply(health())
 else if(m.op==='refresh')refresh()
})
const PLACEHOLDER_RE=/\[\[PII:[a-z]+_\d+\]\]|\[[a-z]+\d+\]/
let unmasking=false,labelMap                      ={},pendingUnmaskNodes=new Set     (),waitingForMap=new Set     (),unmaskedOriginals=new Map            (),unmaskRaf=false,mapFetching=false,mapLoaded=false,mapVersion=-1
function mapDiffers(next                      ){
 const a=Object.keys(labelMap),b=Object.keys(next)
 if(a.length!==b.length)return true
 for(const k of b)if(labelMap[k]!==next[k])return true
 return false
}
function remaskAll(){
 if(!unmaskedOriginals.size)return
 unmasking=true
 try{
  for(const [node,raw] of [...unmaskedOriginals.entries()]){
   if(node.isConnected===false){unmaskedOriginals.delete(node);continue}
   if(node.data!==raw)node.data=raw
  }
 }finally{
  unmasking=false
 }
}
const CODE_TAGS=/^(?:PRE|TEXTAREA|INPUT|SCRIPT|STYLE)$/
const PLACEHOLDER_GLOBAL=/\[\[PII:[a-z]+_\d+\]\]|\[[a-z]+\d+\]/g
const PURE_TOKEN_RE=/^\s*(?:\[\[PII:[a-z]+_\d+\]\]|\[[a-z]+\d+\])\s*$/
function skipUnmask(node    ){
 if(!node)return true
 if(editor&&(node===editor||editor.contains?.(node)||node.contains?.(editor)))return true
 let p=node.parentElement
 while(p){
  if(CODE_TAGS.test(p.tagName||'')||p.isContentEditable)return true
  if(p.tagName==='CODE'&&!PURE_TOKEN_RE.test(node.data||''))return true
  p=p.parentElement
 }
 return false
}
function applyCachedMap(node    )        {
 if(prefs.showUnmasked===false)return false
 const t=node?.data||''
 if(!t||t.indexOf('[')<0||skipUnmask(node))return false
 if(!PLACEHOLDER_RE.test(t))return false
 let missing=false
 const next=t.replace(PLACEHOLDER_GLOBAL,(tok       )=>{
  if(Object.prototype.hasOwnProperty.call(labelMap,tok))return labelMap[tok]
  missing=true
  return tok
 })
 if(next!==t){
  unmaskedOriginals.set(node,t)
  unmasking=true
  try{node.data=next}finally{unmasking=false}
 }
 return missing
}
 async function refreshLabelMap(triggerNodes      =[],fullScan=false,forcePull=false){
 for(const n of triggerNodes)waitingForMap.add(n)
 if(mapFetching||!prefs.enabled)return
 mapFetching=true
 try{
  const mustPull=forcePull||triggerNodes.length>0
  const res=await rpc('restore',{text:'',withMap:true,forcePull:mustPull,mapVersion:(!mustPull&&mapLoaded)?mapVersion:undefined})
  if(res?.unchanged){
   if(waitingForMap.size){
    const rest=[...waitingForMap];waitingForMap.clear()
    for(const n of rest)if(n&&n.isConnected!==false)applyCachedMap(n)
   }
   return
  }
  if(res?.map&&typeof res.map==='object'){
   const first=!mapLoaded
   const changed=first||mapDiffers(res.map)
   labelMap=res.map
   mapLoaded=true
   if(typeof res.mapVersion==='number')mapVersion=res.mapVersion
   const list=[...waitingForMap]
   waitingForMap.clear()
   for(const n of list){
    if(n&&n.isConnected!==false)applyCachedMap(n)
   }
   if(fullScan&&changed)scanAllUnmask()
  }
 }finally{
  mapFetching=false
  if(waitingForMap.size&&!mapLoaded)return
  if(waitingForMap.size){
   const rest=[...waitingForMap]
   waitingForMap.clear()
   for(const n of rest){
    if(n&&n.isConnected!==false)applyCachedMap(n)
   }
  }
 }
}
function queueNode(node    ){
 if(!node||unmasking||!prefs.enabled)return
 if(editor&&(node===editor||editor.contains?.(node)))return
 if(node.nodeType===3){
  const t=node.data||''
  if(t.indexOf('[')>=0&&PLACEHOLDER_RE.test(t))pendingUnmaskNodes.add(node)
  return
 }
 if(node.nodeType===1&&typeof document.createTreeWalker==='function'){
  const t=node.textContent||''
  if(t.indexOf('[')<0||!PLACEHOLDER_RE.test(t))return
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT)
  let n
  while((n=walker.nextNode())){
   const d=n.data||''
   if(d.indexOf('[')>=0&&PLACEHOLDER_RE.test(d))pendingUnmaskNodes.add(n)
  }
 }
}
function flushUnmask(){
 unmaskRaf=false
 if(!prefs.enabled||!pendingUnmaskNodes.size)return
 const batch=[...pendingUnmaskNodes]
 pendingUnmaskNodes.clear()
 const needFetch      =[]
 for(const n of batch){
  if(n.isConnected!==false&&applyCachedMap(n))needFetch.push(n)
 }
 if(needFetch.length)refreshLabelMap(needFetch)
}
function scheduleUnmask(node     ){
 if(!prefs.enabled||unmasking)return
 if(node)queueNode(node)
 if(!pendingUnmaskNodes.size||unmaskRaf)return
 unmaskRaf=true
 requestAnimationFrame(flushUnmask)
}
function scanAllUnmask(){
 if(!prefs.enabled)return
 const root=(typeof document.querySelector==='function'?document.querySelector('main'):null)||document.body||document.documentElement
 if(root)scheduleUnmask(root)
}
async function renderReply(node    ,text       ,done=false){
 const ticket=++responseSeq
 clearTimeout(finalTimer)
 const stable=holdback(text,done)
 if(!done&&stable!==text)finalTimer=setTimeout(()=>{if(ticket===responseSeq&&node.isConnected&&node.innerText===text)renderReply(node,text,true)},2500)
 if(!PLACEHOLDER_RE.test(stable)){
  if(done||stable===text)ui.show('','')
  return
 }
 const response=await rpc('restore',{text:stable.slice(0,50000)})
 if(ticket!==responseSeq||!node.isConnected)return
 if(typeof response?.expiresAt==='number'&&response.expiresAt>Date.now())ui?.setTimer?.(response.expiresAt)
 const value=response?.value
 if(value&&value!==stable){
  ui.show(value,session()+':'+document.querySelectorAll(site.replies).length)
 }else if(done){
  ui.show('','')
 }
}
function update(){
 scheduled=false
 if(!ui)return
 ui.ensureMounted?.()
 if(path!==location.pathname){
  const before=conversation(site,path),after=conversation(site,location.pathname)
  const from=before?'chat:'+before:temp
  const isPromotion=!!after&&(from.startsWith('pending:')||before.startsWith('local-'))
  if(isPromotion&&before!==after)rpc('promote',{from})
  if(!after)temp='pending:'+crypto.randomUUID()
  path=location.pathname
  if(isPromotion&&frozen&&Date.now()-frozen.time<15000){
   frozen.chat='chat:'+after
  }else{
   frozen=null
  }
  responseSeq++;ui.show('','');scanLater()
  rpc('config').then(cfg=>{
   if(cfg&&!cfg.failed){prefs=cfg;ui?.setTimer?.(prefs.enabled&&cfg.expiresAt>Date.now()?cfg.expiresAt:0)}
  }).catch(()=>{})
 }
 const target=findEditor()
 if(target!==editor){
  resize?.disconnect()
  editor=target
  if(editor)resize?.observe(editor)
  scanLater()
 }
 if(!prefs.enabled)return
}
function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(update)}}
function init(){
 if(initialized)return
 initialized=true
 ui=layer()
 resize=new ResizeObserver(()=>paint(true))
 window.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing)capture()},true)
 window.addEventListener('pointerdown',capture,true)
 window.addEventListener('submit',capture,true)
 attachBridgeListener()
 const onInput=(e    )=>{
  const t=e.target
  if(!editor||!editor.contains(t)){
   const next=findEditor()
   if(next&&next.contains(t)){editor=next;resize?.disconnect();resize?.observe(editor)}
  }
  if(editor&&(editor===t||editor.contains(t))){
   if(textOf(editor))frozen=null
   scanLater()
  }
 }
 document.addEventListener('input',onInput,true)
 document.addEventListener('beforeinput',(e    )=>{if(editor&&(editor===e.target||editor.contains(e.target)))frozen=null},true)
 document.addEventListener('paste',onInput,true)
 document.addEventListener('compositionstart',(e    )=>{if(editor&&(editor===e.target||editor.contains(e.target)))composing=true},true)
 document.addEventListener('compositionend',(e    )=>{composing=false;onInput(e)},true)
 document.addEventListener('scroll',()=>paint(true),true)
 document.addEventListener('click',e=>{
  if(!prefs.enabled||!e.altKey)return
  const node=e.target.closest?.(site.replies)
  if(node){e.preventDefault();ui.show('','');renderReply(node,node.innerText,true)}
 },true)
 window.addEventListener('resize',()=>paint(true))
 observer=new MutationObserver(records=>{
  ui?.ensureMounted?.()
  if(editor&&records.some(r=>editor===r.target||editor.contains(r.target))&&ready&&last!==textOf(editor)&&!composing)scanLater()
  if(!unmasking&&prefs.enabled){
   for(const r of records){
    if(r.type==='characterData')queueNode(r.target)
    else if(r.addedNodes){
     for(const node of r.addedNodes)queueNode(node)
    }
   }
   if(pendingUnmaskNodes.size)scheduleUnmask()
  }
  if(path!==location.pathname||!editor||editor.isConnected===false)schedule()
 })
 observer.observe(document.documentElement,{childList:true,subtree:true,characterData:true})
 window.addEventListener('popstate',schedule)
 window.addEventListener('pageshow',schedule)
 document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&prefs.enabled&&prefs.showUnmasked!==false)refreshLabelMap([],true,true)
 })
 window.addEventListener('focus',()=>{
  if(prefs.enabled&&prefs.showUnmasked!==false)refreshLabelMap([],true,true)
 })
 let lastPollAt=Date.now()
 setInterval(()=>{
  if(document.visibilityState!=='visible'||!prefs.enabled||prefs.showUnmasked===false)return
  const gap=prefs.liveSync?60000:20000
  if(Date.now()-lastPollAt<gap)return
  lastPollAt=Date.now()
  refreshLabelMap([],true,false)
 },20000)
 routeTimer=setInterval(()=>{if(path!==location.pathname)schedule()},650)
 let pings=0
 pingTimer=setInterval(()=>{
  if(bridge||++pings>10){clearInterval(pingTimer);pingTimer=null;return}
  requestBridge()
 },300)
 requestBridge()
 update();refresh()
 const idlePrewarm=()=>{if(prefs.enabled&&prefs.showUnmasked!==false&&!mapLoaded)refreshLabelMap([],true,false)}
 if(typeof requestIdleCallback==='function')requestIdleCallback(idlePrewarm,{timeout:1500})
 else if(typeof setTimeout==='function')setTimeout(idlePrewarm,800)
}
if(document.documentElement)init()
else document.addEventListener('DOMContentLoaded',init,{once:true})
})()
