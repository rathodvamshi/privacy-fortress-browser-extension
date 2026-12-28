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
function fresh()      {return {entries:[],chats:{},ignored:[],custom:[],next:{},live:true,enabled:true,global:true,strictLabels:false,hint:false,showUnmasked:true}}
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
function entryTag(type       ){return type.toLowerCase().replace(/_/g,'')}
function entryIdentity(r    ){
 const tag=entryTag(r.type)
 return tag+'|'+(['PERSON','CITY','AREA','ORG','USERNAME'].includes(r.type)?norm(r.value):String(r.value).trim())
}
function protect(s      ,chat       ,text       ,rows      ,labelCodes                       ){
 let output='',last=0
 const used=new Map(),links=s.chats[chat]??=[],first=!links.length
 for(const r of rows){
  if(r.start<last||text.slice(r.start,r.end)!==r.value)throw Error('Stale span')
  const tag=entryTag(r.type)
  const id=entryIdentity(r)
  const role=r.relation||''
  let e=s.entries.find(x=>x.id===id&&x.role===role&&!text.includes(x.label)&&(!used.has(x.label)||used.get(x.label)===r.label))
  if(!e){
   const candidates=s.entries.filter(x=>x.id===id&&(!role||!x.role)&&!text.includes(x.label)&&!used.has(x.label))
   if(candidates.length===1)e=candidates[0]
  }
  if(!e){
   if(s.entries.length>=1500)throw Error('Clear model memory')
   const preset=labelCodes?.[id+'|'+role]
   let label
   if(preset){
    const base=Number(preset)
    const taken=new Set(s.entries.map(x=>x.label))
    let step=0
    do{
     const n=((base-100000+step)%900000)+100000
     label=s.strictLabels?'[[PII:'+tag+'_'+n+']]':'['+tag+n+']'
     step++
    }while((text.includes(label)||taken.has(label))&&step<900000)
   }else{
    do{
     const n=s.next[tag]=(s.next[tag]||0)+1
     label=s.strictLabels?'[[PII:'+tag+'_'+n+']]':'['+tag+n+']'
    }while(text.includes(label))
   }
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
$('panel').onclick=()=>{
 chrome.tabs.create({url:chrome.runtime.getURL('index.html')})
  .catch(()=>{const s=$('status');if(s)s.textContent='Could not open dashboard tab.'})
}
function isValidEmail(email       ){
 return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}
function showAuth(show        ){
 $('auth-view').hidden=!show
 $('app-view').hidden=show
}
function setState(cls              ,title       ,detail       ){
 const wrap=$('dot-wrap')
 if(wrap)wrap.className='dot-wrap'+(cls?' '+cls:'')
 const over=$('overall')
 if(over)over.textContent=title
 const st=$('status')
 if(st)st.textContent=detail
}
function renderStatus(h    ,workerReady        ,enabled        ){
 if(!h){
  setState('err','Refresh this tab','Reconnect to resume protection')
  return
 }
 const eng=workerReady&&h.engineReady
 const count=h.lastScanCount??0
 if(!enabled)setState('','Paused','Messages are sent without masking')
 else if(h.contextInvalidated)setState('err','Refresh this tab','Extension updated in the background')
 else if(!h.connected||!eng||!h.overlayActive||!h.requestProtectionReady)setState('err','Needs refresh','A protection component is offline')
 else if(!h.editorDetected)setState('','Standby','Open a chat box to start scanning')
 else if(count>0)setState('ok','Protected',count+' detail'+(count===1?'':'s')+' detected in this draft')
 else setState('ok','Protected','Private details are masked on send')
}
let modelPollTimer    =null
async function start(){
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
 const url=tab.url||''
 let site=generic
 try{site=adapter(new URL(url).hostname)}catch{}
 let health    =null,chat='pending:setup'
 if(site!==generic){
  $('site').textContent=site.hosts[0]
  try{
   health=await chrome.tabs.sendMessage(tab.id,{op:'health'})
   chat=health?.chat||''
  }catch{}
  if(!chat){
   try{
    const where=await chrome.tabs.sendMessage(tab.id,{op:'where'})
    chat=where?.chat||chat
   }catch{}
  }
 }
 async function loadControls(op='read',fields={}){
  if(site===generic){
   $('controls').hidden=true
   $('clear').hidden=true
   const cm=$('clear-modal');if(cm)cm.hidden=true
   setState('','Standby','Open a supported AI chat to protect')
   return
  }
  const s=await chrome.runtime.sendMessage({op,url,chat,...fields})
  if(!s||s.failed){
   setState('err','Memory unavailable','Refresh this tab to reconnect')
   return
  }
  $('controls').hidden=false
  $('clear').hidden=false
  for(const field of ['enabled','live','showUnmasked']){
   const el=$(field)
   if(!el)continue
   el.checked=field==='showUnmasked'?s[field]!==false:s[field]
   el.onchange=()=>loadControls('setting',{field,value:el.checked})
  }
  try{health=await chrome.tabs.sendMessage(tab.id,{op:'health'})}catch{}
  renderStatus(health,true,s.enabled)
  const badge=$('model-badge')
  if(badge){
   if(modelPollTimer){clearInterval(modelPollTimer);modelPollTimer=null}
   const refreshBadge=async()=>{
    try{
     const ms=await chrome.runtime.sendMessage({op:'modelStatus',url,chat})
     if(ms?.state==='ready'){badge.textContent='GLiNER · '+(ms.provider||'local').toUpperCase();return false}
     if(ms?.state==='downloading'){
      const pct=typeof ms.progress==='number'&&ms.progress>0?ms.progress+'%':'…'
      badge.textContent='GLiNER · Downloading '+pct
      return true
     }
     if(ms?.state==='error'){badge.textContent='Local engine (retry on reload)';return false}
     badge.textContent='RAM key · Local engine'
     return false
    }catch{badge.textContent='RAM key · Local engine';return false}
   }
   if(await refreshBadge()){
    modelPollTimer=setInterval(async()=>{
     if(!(await refreshBadge())&&modelPollTimer){clearInterval(modelPollTimer);modelPollTimer=null}
    },1200)
   }
  }
 }
 let rawEmail='',emailVisible=true
 function maskEmail(email       ){
  const idx=email.indexOf('@')
  if(idx<=1)return '••••••••'
  return email.slice(0,2)+'••••••'+email.slice(idx)
 }
 function renderAcctLabel(offline        ,pending=0){
  const prefix=offline?(pending>0?'Offline · '+pending+' queued · ':'Offline · '):''
  const display=rawEmail?(emailVisible?rawEmail:maskEmail(rawEmail)):'Vault active'
  $('acct-label').textContent=prefix+display
  const btn=$('acct-eye')
  if(btn)btn.title=emailVisible?'Hide email':'Show email'
  const icon=$('eye-icon')
  if(icon){
   icon.innerHTML=emailVisible
    ?'<path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a21.8 21.8 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.94 10.94 0 0 1 12 5c6.5 0 10 7 10 7a21.8 21.8 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/>'
    :'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>'
  }
 }
 let lastOffline=false,lastPending=0
 $('acct-eye').onclick=()=>{
  emailVisible=!emailVisible
  renderAcctLabel(lastOffline,lastPending)
 }
 async function syncView(){
  if(site===generic){
   showAuth(true)
   $('vault-err').textContent=''
   return
  }
  const vs=await chrome.runtime.sendMessage({op:'vaultStatus',url,chat})
  if(vs?.unlocked){
   showAuth(false)
   rawEmail=vs.accountLabel||''
   lastOffline=!!vs.offline
   lastPending=vs.pendingWrites||0
   renderAcctLabel(lastOffline,lastPending)
   await loadControls()
  }else{
   showAuth(true)
  }
 }
 const KNOWN_EMAILS_KEY='pf_known_emails'
 async function sha256HexPopup(text       ){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('')
 }
 async function isKnownEmail(email       ){
  try{
   const r=await chrome.storage.local.get(KNOWN_EMAILS_KEY)
   const list         =r?.[KNOWN_EMAILS_KEY]||[]
   if(list.includes(email))return true
  }catch{}
  try{
   const userId='u_'+(await sha256HexPopup('pf-user:'+email)).slice(0,24)
   const accountHash='a_'+(await sha256HexPopup('pf-acc:'+email)).slice(0,24)
   const res=await fetch('http://localhost:8787/vault/ais',{
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({userId,accountHash})
   })
   if(res.ok){
    const body=await res.json()
    if(Array.isArray(body?.used)&&body.used.length>0)return true
   }
  }catch{}
  return false
 }
 async function saveKnownEmail(email       ){
  try{
   const r=await chrome.storage.local.get(KNOWN_EMAILS_KEY)
   const list         =r?.[KNOWN_EMAILS_KEY]||[]
   if(!list.includes(email)){list.push(email);await chrome.storage.local.set({[KNOWN_EMAILS_KEY]:list})}
  }catch{}
 }
 function setBtnSpin(btn                  ,text       ){
  btn.replaceChildren()
  const sp=document.createElement('span');sp.className='auth-spin'
  btn.append(sp,document.createTextNode(text))
 }
 function setBtnSuccess(btn                  ,text       ){
  btn.classList.remove('loading')
  btn.classList.add('success')
  btn.replaceChildren()
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','auth-check')
  svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor')
  svg.setAttribute('stroke-width','2.6');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round')
  const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d','M5 12.5l4.2 4.2L19 7')
  svg.append(p)
  btn.append(svg,document.createTextNode(text))
 }
 function resetBtn(btn                  ){
  btn.classList.remove('loading','success')
  btn.disabled=false
  btn.innerHTML='<span>Sign In</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>'
 }
 let popupAuthBusy=false
 $('vault-unlock').onclick=async()=>{
  if(popupAuthBusy)return
  const account=($('vault-account')                    ).value.trim().toLowerCase()
  const err=$('vault-err')
  if(!isValidEmail(account)){
   err.textContent='Enter the valid email you use in your AI account.'
   return
  }
  if(site===generic){
   err.textContent='Open ChatGPT, Claude, Gemini, Perplexity or Copilot first.'
   return
  }
  popupAuthBusy=true
  err.textContent=''
  const btn=$('vault-unlock')
  const card=$('auth-view')
  btn.disabled=true
  btn.classList.add('loading')
  setBtnSpin(btn,'Authenticating…')
  const existing=await isKnownEmail(account)
  setBtnSpin(btn,existing?'Signing you in…':'Creating your account…')
  const [res]=await Promise.all([
   chrome.runtime.sendMessage({op:'vaultUnlock',url,chat,account}),
   new Promise(r=>setTimeout(r,650))
  ])
  if(!res||res.failed){
   resetBtn(btn)
   popupAuthBusy=false
   err.textContent=res?.reason||'Could not sign in.'
   return
  }
  await saveKnownEmail(account)
  setBtnSuccess(btn,existing?'Welcome back':'Account created')
  await new Promise(r=>setTimeout(r,520))
  card?.classList.add('leaving')
  await new Promise(r=>setTimeout(r,220))
  card?.classList.remove('leaving')
  resetBtn(btn)
  popupAuthBusy=false
  await syncView()
 }
 $('vault-lock').onclick=async()=>{
  try{await chrome.runtime.sendMessage({op:'vaultLock',url:site!==generic?url:'https://chatgpt.com/',chat:chat||'pending:lock'})}catch{}
  try{await chrome.storage.local.remove('pf_active_login')}catch{}
  showAuth(true)
 }
 chrome.storage?.onChanged?.addListener((changes,area)=>{
  if(area==='local'&&changes.pf_active_login&&!popupAuthBusy){
   if(!changes.pf_active_login.newValue?.accountLabel)showAuth(true)
   else syncView()
  }
 })
 $('clear').onclick=()=>{
  const cm=$('clear-modal');if(cm)cm.hidden=false
 }
 $('clear-no').onclick=()=>{
  const cm=$('clear-modal');if(cm)cm.hidden=true
 }
 $('clear-yes').onclick=async()=>{
  const cm=$('clear-modal');if(cm)cm.hidden=true
  await loadControls('clear')
 }
 $('clear-modal')?.addEventListener('click',e=>{
  if(e.target===$('clear-modal'))($('clear-modal')               ).hidden=true
 })
 await syncView()
}
start().catch(()=>showAuth(true))
})()
