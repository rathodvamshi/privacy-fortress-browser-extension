const $=(id:string)=>document.getElementById(id)
function openDashboard(){
 chrome.tabs.create({url:chrome.runtime.getURL('index.html')})
  .catch(()=>{const s=$('status');if(s)s.textContent='Could not open dashboard tab.'})
}
$('panel').onclick=openDashboard
$('panel-fallback').onclick=openDashboard

function setFlag(id:string,label:string,cls:string){
 const el=$(id)
 if(!el)return
 el.textContent=label
 el.className=cls
}
function setBadge(text:string,cls:string){
 const b=$('badge')
 if(!b)return
 b.textContent=text
 b.className='badge'+(cls?' '+cls:'')
}
function renderHealth(h:any,workerReady:boolean,enabled:boolean,live:boolean){
 $('stats').hidden=false
 if(!h){
  setFlag('h-site','No','err')
  setFlag('h-editor','No','err')
  setFlag('h-engine',workerReady?'Ready':'Error',workerReady?'ok':'err')
  setFlag('h-overlay','No','err')
  setFlag('h-request','No','err')
  setFlag('h-count','—','warn')
  setFlag('s-engine',workerReady?'Ready':'Error',workerReady?'ok':'err')
  setFlag('s-live','Off','warn')
  setFlag('s-count','—','warn')
  setBadge('Refresh','err')
  $('overall').textContent='Refresh this tab to connect'
  $('overall').className='err'
  return
 }
 const eng=workerReady&&h.engineReady
 const count=h.lastScanCount??0
 setFlag('h-site',h.connected?'Yes':'No',h.connected?'ok':'err')
 setFlag('h-editor',h.editorDetected?'Yes'+(h.editorTag?' ('+h.editorTag+')':''):'No',h.editorDetected?'ok':'warn')
 setFlag('h-engine',eng?'Ready':'Error',eng?'ok':'err')
 setFlag('h-overlay',h.overlayActive?'Active':'Off',h.overlayActive?'ok':'err')
 setFlag('h-request',h.requestProtectionReady?'Ready':'Off',h.requestProtectionReady?'ok':'err')
 setFlag('h-count',String(count),count>0?'ok':'')
 setFlag('s-engine',eng?'Ready':'Error',eng?'ok':'err')
 setFlag('s-live',enabled&&live?'On':'Off',enabled&&live?'ok':'warn')
 setFlag('s-count',String(count),count>0?'ok':'')
 if(!enabled){
  setBadge('Paused','warn')
  $('overall').textContent='Protection is paused'
  $('overall').className='warn'
  $('status').textContent='Messages can be sent without masking.'
 }else if(h.contextInvalidated){
  setBadge('Reload','err')
  $('overall').textContent='Extension updated — refresh tab'
  $('overall').className='err'
  $('status').textContent='Reload this page to resume live protection.'
 }else if(!h.connected||!eng||!h.overlayActive||!h.requestProtectionReady){
  setBadge('Issue','err')
  $('overall').textContent='Protection needs a quick refresh'
  $('overall').className='err'
  $('status').textContent='Check System status below for details.'
 }else if(!h.editorDetected){
  setBadge('Waiting','warn')
  $('overall').textContent='Waiting for chat box'
  $('overall').className='warn'
  $('status').textContent='Click into the message box to start scanning.'
 }else{
  setBadge('Active','ok')
  $('overall').textContent='Protecting your prompt locally'
  $('overall').className='ok'
  $('status').textContent=count>0?count+' detail'+(count===1?'':'s')+' detected in your current draft.':'Detected details are masked before sending.'
 }
}
async function start(){
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
 const url=tab.url,site=adapter(new URL(url).hostname)
 if(site===generic)throw Error()
 let health:any=null,chat=''
 try{
  health=await chrome.tabs.sendMessage(tab.id,{op:'health'})
  chat=health?.chat||''
 }catch{}
 if(!chat){
  const where=await chrome.tabs.sendMessage(tab.id,{op:'where'})
  chat=where?.chat||''
 }
 $('controls').hidden=false
 $('panel-fallback').hidden=true
 $('site').textContent=site.hosts[0]+' · RAM only'
 const list=(parent:string,label:string,value:string,fn:any)=>{
  const row=document.createElement('div');row.className='list-item'
  const name=document.createElement('span');name.textContent=label
  const show=document.createElement('button');show.className='mini';show.textContent='Show'
  const remove=document.createElement('button');remove.className='mini';remove.textContent='Delete'
  show.onclick=()=>{const reveal=show.textContent==='Show';name.textContent=reveal?value:label;show.textContent=reveal?'Hide':'Show'}
  remove.onclick=fn
  row.append(name,show,remove)
  $(parent).append(row)
 }
 let workerReady=false
 async function load(op='read',fields={}){
  const s=await chrome.runtime.sendMessage({op,url,chat,...fields})
  if(!s||s.failed){
   workerReady=false
   setBadge('Issue','err')
   $('overall').textContent='Memory unavailable'
   $('overall').className='err'
   $('status').textContent='Refresh this tab to reconnect.'
   renderHealth(health,false,false,false)
   return
  }
  workerReady=true
  for(const field of ['enabled','live']){
   const el=$(field) as HTMLInputElement
   if(!el)continue
   el.checked=s[field]
   el.onchange=()=>load('setting',{field,value:el.checked})
  }
  try{health=await chrome.tabs.sendMessage(tab.id,{op:'health'})}catch{}
  renderHealth(health,workerReady,s.enabled,s.live)
  $('total').textContent='Protected items ('+s.entries.length+')'
  const box=$('entries')
  box.replaceChildren()
  if(!s.entries.length){
   const empty=document.createElement('small')
   empty.textContent='No labels saved in this session yet.'
   empty.style.color='var(--muted)'
   box.append(empty)
  }else{
   for(const e of s.entries.slice(0,50))list('entries',e.label,e.value,()=>load('remove',{label:e.label}))
  }
 }
 $('clear').onclick=()=>{if(confirm('Clear saved labels for this chat?'))load('clear')}
 $('wipe').onclick=()=>{if(confirm('Reset all saved labels and settings for this site?'))load('wipe')}
 await load()
}
start().catch(()=>{
 setBadge('Standby','')
 $('overall').textContent='Open a supported chat'
 $('status').textContent='Use the dashboard for private drafting on any site.'
 $('panel-fallback').hidden=false
})
