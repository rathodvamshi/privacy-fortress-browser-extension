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

                                                                        
                                                                                                                                                                                                                        
function fresh()      {return {entries:[],chats:{},ignored:[],custom:[],next:{},live:true,enabled:true,global:true,strictLabels:false,hint:false}}
function norm(s       ){return s.normalize('NFKC').trim().toLowerCase()}
function promote(s      ,from       ,to       ){
 if((!from.startsWith('pending:')&&!from.startsWith('chat:local-'))||!to.startsWith('chat:'))return
 if(s.chats[from]){s.chats[to]=[...new Set([...(s.chats[to]||[]),...s.chats[from]])];delete s.chats[from]}
 for(const i of s.ignored)if(i.chat===from)i.chat=to
}
function forget(s      ,chat       ){
 delete s.chats[chat]
 s.ignored=s.ignored.filter(i=>i.chat!==chat)
 const used=new Set(Object.values(s.chats).flat())
 s.entries=s.entries.filter(e=>used.has(e.label))
}
function active(s      ,chat       ,rows      ){
 if(!s.ignored.length)return rows.filter(r=>r.action!=='keep'||r.manual)
 const skip=new Set()
 for(const i of s.ignored)if(!i.chat||i.chat===chat)skip.add(i.value)
 return rows.filter(r=>(r.action!=='keep'||r.manual)&&!skip.has(r.value))
}
function protect(s      ,chat       ,text       ,rows      ){
 let output='',last=0
 const used=new Map(),links=s.chats[chat]??=[],first=!links.length
 for(const r of rows){
  if(r.start<last||text.slice(r.start,r.end)!==r.value)throw Error('Stale span')
  const tag=r.type.toLowerCase().replace(/_/g,'')
  const id=tag+'|'+(['PERSON','CITY','AREA','ORG','USERNAME'].includes(r.type)?norm(r.value):r.value.trim())
  const role=r.relation||''
  let e=s.entries.find(x=>x.id===id&&x.role===role&&!text.includes(x.label)&&(!used.has(x.label)||used.get(x.label)===r.label))
  if(!e){
   const candidates=s.entries.filter(x=>x.id===id&&(!role||!x.role)&&!text.includes(x.label)&&!used.has(x.label))
   if(candidates.length===1)e=candidates[0]
  }
  if(!e){
   if(s.entries.length>=1500)throw Error('Clear model memory')
   let label
   do{
    const n=s.next[tag]=(s.next[tag]||0)+1
    label=s.strictLabels?'[[PII:'+tag+'_'+n+']]':'['+tag+n+']'
   }while(text.includes(label))
   e={id,label,value:r.value,type:r.type,role}
   s.entries.push(e)
  }
  used.set(e.label,r.label)
  if(!links.includes(e.label))links.push(e.label)
  output+=text.slice(last,r.start)+e.label
  last=r.end
 }
 output+=text.slice(last)
 if(links.length)s.chats[chat]=links
 return first&&s.hint&&rows.length?'Keep bracketed placeholders verbatim in your reply.\n'+output:output
}
function restore(s      ,chat       ,text       ){
 const linked=s.chats[chat]||[]
 const map=new Map(s.entries.filter(e=>s.global||linked.includes(e.label)).map(e=>[e.label,e.value]))
 return text.replace(/`{3}[\s\S]*?(?:`{3}|$)|`[^`\n]*(?:`|$)|\[\[PII:[a-z]+_\d+\]\]|\[[a-z]+\d+\]/g,t=>map.get(t)??t)
}

const $=(id       )=>document.getElementById(id)
function openDashboard(){
 chrome.tabs.create({url:chrome.runtime.getURL('index.html')})
  .catch(()=>{const s=$('status');if(s)s.textContent='Could not open dashboard tab.'})
}
$('panel').onclick=openDashboard
$('panel-fallback').onclick=openDashboard

function setFlag(id       ,label       ,cls       ){
 const el=$(id)
 if(!el)return
 el.textContent=label
 el.className=cls
}
function setBadge(text       ,cls       ){
 const b=$('badge')
 if(!b)return
 b.textContent=text
 b.className='badge'+(cls?' '+cls:'')
}
function renderHealth(h    ,workerReady        ,enabled        ,live        ){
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
 let health    =null,chat=''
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
 const list=(parent       ,label       ,value       ,fn    )=>{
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
   const el=$(field)                    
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

})()
