const PALETTE=[
 // Refined, low-glare pastel glass tones (dark / light RGB) — distinct, never neon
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
function clipBounds(editor:HTMLElement){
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
function matchNodeOffset(text:string,data:string,offset:number){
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
 function make(cls:string){const el=document.createElement('div');el.className=cls;root.append(el);return el}
 const marks=make('marks'),toast=make('toast'),reader=make('reader')
 toast.hidden=reader.hidden=true
 if(document.documentElement)document.documentElement.append(host)
 let boxes:any[]=[],boxNodes=new Map<string,any>(),colorSlots=new Map<string,number>(),hoveredKey=''
 let timer:any,hover:any,shown='',dismissed='',lastCount=0
 const x=document.createElement('button');x.className='x';x.textContent='×';x.setAttribute?.('aria-label',"Don't mask");x.hidden=true;root.append(x)
 const tip=document.createElement('div');tip.className='tip';tip.textContent="Don't mask";tip.hidden=true;root.append(tip)
 const clock=document.createElement('div');clock.className='timer';clock.hidden=true;root.append(clock)
 const clockDot=document.createElement('i'),clockText=document.createElement('span')
 clock.append(clockDot,clockText)
 let expiresAt=0,clockTimer:any=null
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
 function setTimer(ts:number){
  expiresAt=typeof ts==='number'&&ts>Date.now()?ts:0
  stopClock()
  renderClock()
  if(expiresAt&&typeof setInterval==='function')clockTimer=setInterval(renderClock,1000)
 }
 function showTip(label?:string){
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
 function pickColorSlot(valueKey:string,type:string,usedSlots:Set<number>){
  const existing=colorSlots.get(valueKey)
  if(existing!==undefined&&!usedSlots.has(existing)){
   usedSlots.add(existing)
   return existing
  }
  // Prefer semantic hue if free; otherwise pick next unused palette slot deterministically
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
 function styleBox(el:any,rgb:string,dark:boolean,isHover:boolean){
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
 function setHovered(groupKey:string){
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
 function note(message:string,undo?:Function,ms=3500){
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
 function draw(editor:HTMLElement,text:string,spans:any[],ignore:Function,instant=false){
  ensureMounted()
  if(!spans.length){clear();return}
  lastCount=spans.length
  const dark=detectDark()
  const clip=clipBounds(editor),bounds=clip.raw
  const area=typeof HTMLTextAreaElement!=='undefined'&&editor instanceof HTMLTextAreaElement
  let source:any=editor,mirror:any=null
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
  const usedSlots=new Set<number>()
  const nextKeys=new Set<string>()
  const nextBoxes:any[]=[]
  const entered:any[]=[]
  const occurrence=new Map<string,number>()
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
 function show(value:string,key:string){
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