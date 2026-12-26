const site=adapter(location.hostname)
let bridge:MessagePort|null=null,nonce='',ui:any=null,editor:any=null,last='',spans:any[]=[],version=0,ready=false,timer:any,scheduled=false,observed='',responseSeq=0,finalTimer:any
let prefs:any={live:true,enabled:true,showUnmasked:true},path=location.pathname,temp='pending:'+crypto.randomUUID()
let initialized=false,composing=false,contextInvalidated=false,engineReady=false,lastError='',lastScanAt=0,initAt=Date.now(),bridgeActive=false
let resize:ResizeObserver|null=null,observer:MutationObserver|null=null,routeTimer:any=null,pingTimer:any=null

function session(){
 const id=conversation(site,location.pathname)
 return id?'chat:'+id:temp
}
function isContextError(err:any){
 const msg=String(err?.message||err||'')
 return msg.includes('Extension context invalidated')||msg.includes('Receiving end does not exist')||typeof chrome==='undefined'||!chrome.runtime?.sendMessage
}
async function rpc(op:string,fields={}){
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
function textOf(el:any){
 if(!el)return ''
 if(typeof HTMLTextAreaElement!=='undefined'&&el instanceof HTMLTextAreaElement)return el.value
 if(typeof el.value==='string'&&el.tagName==='TEXTAREA')return el.value
 return el.innerText??el.textContent??''
}
function isVisibleEditor(el:any){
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
function debounceFor(len:number){
 if(len>12000)return 350
 if(len>2000)return 220
 return 120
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
  const res=await rpc('preview',{text:value})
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
 },debounceFor(cur.length))
}
function paint(instant=false){
 ui?.ensureMounted?.()
 if(ready&&editor&&textOf(editor)===last)ui.draw(editor,last,spans,async(value:string)=>{
  const chat=session()
  ready=false
  const result=await rpc('ignore',{value})
  if(chat!==session())return
  scanLater(true)
  if(!result?.failed)ui.note('Unmasked in this chat',async()=>{if(session()===chat){await rpc('undo',{value});scanLater(true)}})
 },instant)
}
let frozen:any=null,frozenTimer:any=null
function sameDraft(a:string,b:string){
 if(a===b)return true
 const n=(s:string)=>s.replace(/\r\n/g,'\n').replace(/\s+/g,' ').trim()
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
    const r=data.reason||'verify_failed'
    const msg=r==='unsupported_transport'?'Send blocked: unsupported request format. Use the private editor.':r==='timeout'?'Send blocked: privacy scan timed out. Try again.':'Send blocked ('+r+'). Check the draft or refresh.'
    ui?.note(msg,undefined,8000)
    return
   }
   if(data.pf!=='request')return
   bridgeActive=true
   const {text,id}=data
   const reply=(fields:any)=>bridge?.postMessage({pf:'result',nonce,id,...fields})
   try{
    if(!prefs.enabled)return reply({paused:true})
    if(typeof text!=='string'||!text.trim())return reply({})
    const current=editor&&sameDraft(textOf(editor),text)
    const sameChat=frozen&&(frozen.chat===session()||frozen.chat.startsWith('pending:')||frozen.chat.startsWith('chat:local-'))
    const saved=frozen&&sameDraft(frozen.text,text)&&sameChat&&Date.now()-frozen.time<15000
    const selected=current&&ready&&sameDraft(last,text)?spans:saved?frozen.spans:null
    const pendingLive=prefs.live&&!selected&&!!(current||saved)
    if(prefs.live&&!selected&&!pendingLive)return reply({reason:'draft_mismatch'})
    const result=await rpc('send',pendingLive?{text,liveScan:true}:{text,spans:selected})
    if(result?.failed)return reply({reason:result?.reason||'send_failed'})
    if(result?.map&&typeof result.map==='object')labelMap=result.map
    if(typeof result?.expiresAt==='number')ui?.setTimer?.(result.expiresAt)
    // Strip private map before posting back to main-world interceptor
    reply({output:result.output,paused:result.paused});frozen=null;observed='';schedule()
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
 frozen=null;ready=false;version++;observed='';responseSeq++;labelMap={};mapLoaded=false;pendingUnmaskNodes.clear();waitingForMap.clear();ui?.clear();ui?.show('','')
 const config=await rpc('config')
 if(!config||config.failed)return
 prefs=config
 ui?.setTimer?.(config.expiresAt||0)
 bridge?.postMessage({pf:'mode',nonce,paused:!prefs.enabled})
 scanLater(true);schedule()
 if(!prefs.enabled||prefs.showUnmasked===false){
  remaskAll()
  return
 }
 await refreshLabelMap([],true)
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
function findLatestReply(){
 const nodes=[...document.querySelectorAll(site.replies)]
 if(nodes.length)return nodes[nodes.length-1]
 // Fallback if site DOM omits known assistant attributes
 const candidates=[...document.querySelectorAll('main p, main div, main article, [role="main"] p, [role="main"] div')].filter((el:any)=>{
  if(editor&&(el===editor||el.contains?.(editor)||editor.contains?.(el)))return false
  if(el.closest?.('[data-message-author-role="user"],[data-turn="user"]'))return false
  const t=el.innerText||''
  return t.length>0&&t.length<50000&&PLACEHOLDER_RE.test(t)
 })
 // Prefer the deepest (smallest) matching element in the latest turn
 for(let i=candidates.length-1;i>=0;i--){
  const el:any=candidates[i]
  const hasChildMatch=candidates.some(other=>other!==el&&el.contains?.(other))
  if(!hasChildMatch)return el
 }
 return null
}
let unmasking=false,labelMap:Record<string,string>={},pendingUnmaskNodes=new Set<any>(),waitingForMap=new Set<any>(),unmaskedOriginals=new Map<any,string>(),unmaskRaf=false,mapFetching=false,mapLoaded=false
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
const CODE_TAGS=/^(?:CODE|PRE|TEXTAREA|INPUT|SCRIPT|STYLE)$/
const PLACEHOLDER_GLOBAL=/\[\[PII:[a-z]+_\d+\]\]|\[[a-z]+\d+\]/g
function skipUnmask(node:any){
 if(!node)return true
 if(editor&&(node===editor||editor.contains?.(node)||node.contains?.(editor)))return true
 let p=node.parentElement
 while(p){
  if(CODE_TAGS.test(p.tagName||'')||p.isContentEditable)return true
  p=p.parentElement
 }
 return false
}
function applyCachedMap(node:any):boolean{
 if(prefs.showUnmasked===false)return false
 const t=node?.data||''
 if(!t||t.indexOf('[')<0||skipUnmask(node))return false
 if(!PLACEHOLDER_RE.test(t))return false
 let missing=false
 const next=t.replace(PLACEHOLDER_GLOBAL,(tok:string)=>{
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
async function refreshLabelMap(triggerNodes:any[]=[],fullScan=false){
 for(const n of triggerNodes)waitingForMap.add(n)
 if(mapFetching||!prefs.enabled)return
 mapFetching=true
 try{
  const res=await rpc('restore',{text:'',withMap:true})
  if(res?.map&&typeof res.map==='object'){
   labelMap=res.map
   mapLoaded=true
   const list=[...waitingForMap]
   waitingForMap.clear()
   for(const n of list){
    if(n&&n.isConnected!==false)applyCachedMap(n)
   }
   if(fullScan)scanAllUnmask()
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
function queueNode(node:any){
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
  let n:any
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
 const needFetch:any[]=[]
 for(const n of batch){
  if(n.isConnected!==false&&applyCachedMap(n))needFetch.push(n)
 }
 if(needFetch.length)refreshLabelMap(needFetch)
}
function scheduleUnmask(node?:any){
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
async function renderReply(node:any,text:string,done=false){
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
  observed='';responseSeq++;ui.show('','');scanLater()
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
 const onInput=(e:any)=>{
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
 document.addEventListener('beforeinput',(e:any)=>{if(editor&&(editor===e.target||editor.contains(e.target)))frozen=null},true)
 document.addEventListener('paste',onInput,true)
 document.addEventListener('compositionstart',(e:any)=>{if(editor&&(editor===e.target||editor.contains(e.target)))composing=true},true)
 document.addEventListener('compositionend',(e:any)=>{composing=false;onInput(e)},true)
 document.addEventListener('scroll',()=>paint(true),true)
 // Alt-click lets the user review earlier turns without inserting restored text into the site.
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
  schedule()
 })
 observer.observe(document.documentElement,{childList:true,subtree:true,characterData:true})
 window.addEventListener('popstate',schedule)
 window.addEventListener('pageshow',schedule)
 routeTimer=setInterval(()=>{if(path!==location.pathname)schedule()},650)
 let pings=0
 pingTimer=setInterval(()=>{
  if(bridge||++pings>10){clearInterval(pingTimer);pingTimer=null;return}
  requestBridge()
 },300)
 requestBridge()
 update();refresh()
}
if(document.documentElement)init()
else document.addEventListener('DOMContentLoaded',init,{once:true})