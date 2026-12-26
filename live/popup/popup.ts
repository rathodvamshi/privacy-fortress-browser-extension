const $=(id:string)=>document.getElementById(id)

$('panel').onclick=()=>{
 chrome.tabs.create({url:chrome.runtime.getURL('index.html')})
  .catch(()=>{const s=$('status');if(s)s.textContent='Could not open dashboard tab.'})
}

function isValidEmail(email:string){
 return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function showAuth(show:boolean){
 $('auth-view').hidden=!show
 $('app-view').hidden=show
}
function setState(cls:''|'ok'|'err',title:string,detail:string){
 const wrap=$('dot-wrap')
 if(wrap)wrap.className='dot-wrap'+(cls?' '+cls:'')
 const over=$('overall')
 if(over)over.textContent=title
 const st=$('status')
 if(st)st.textContent=detail
}
function renderStatus(h:any,workerReady:boolean,enabled:boolean){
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

async function start(){
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
 const url=tab.url||''
 let site=generic
 try{site=adapter(new URL(url).hostname)}catch{}

 let health:any=null,chat='pending:setup'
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
   const el=$(field) as HTMLInputElement
   if(!el)continue
   el.checked=field==='showUnmasked'?s[field]!==false:s[field]
   el.onchange=()=>loadControls('setting',{field,value:el.checked})
  }
  try{health=await chrome.tabs.sendMessage(tab.id,{op:'health'})}catch{}
  renderStatus(health,true,s.enabled)
 }

 let rawEmail='',emailVisible=true
 function maskEmail(email:string){
  const idx=email.indexOf('@')
  if(idx<=1)return '••••••••'
  return email.slice(0,2)+'••••••'+email.slice(idx)
 }
 function renderAcctLabel(offline:boolean){
  const prefix=offline?'Offline · ':''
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
 let lastOffline=false
 $('acct-eye').onclick=()=>{
  emailVisible=!emailVisible
  renderAcctLabel(lastOffline)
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
   renderAcctLabel(lastOffline)
   await loadControls()
  }else{
   showAuth(true)
  }
 }

 $('vault-unlock').onclick=async()=>{
  const account=($('vault-account') as HTMLInputElement).value.trim().toLowerCase()
  const err=$('vault-err')
  if(!isValidEmail(account)){
   err.textContent='Enter the valid email you use in your AI account.'
   return
  }
  if(site===generic){
   err.textContent='Open ChatGPT, Claude, Gemini, Perplexity or Copilot first.'
   return
  }
  err.textContent=''
  const btn=$('vault-unlock') as HTMLButtonElement
  btn.disabled=true
  btn.textContent='Signing in…'
  const res=await chrome.runtime.sendMessage({op:'vaultUnlock',url,chat,account})
  btn.disabled=false
  btn.textContent='Sign In'
  if(!res||res.failed){
   err.textContent=res?.reason||'Could not sign in.'
   return
  }
  await syncView()
 }

 $('vault-lock').onclick=async()=>{
  if(site!==generic)await chrome.runtime.sendMessage({op:'vaultLock',url,chat})
  showAuth(true)
 }

 $('clear').onclick=()=>{
  if(confirm('Clear saved labels for this chat?'))loadControls('clear')
 }

 await syncView()
}

start().catch(()=>showAuth(true))
