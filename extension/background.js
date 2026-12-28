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
function active(s      ,chat       ,rows      ){
 if(!s.ignored.length)return rows.filter(r=>r.action!=='keep'||r.manual)
 const skip=new Set()
 for(const i of s.ignored)if(!i.chat||i.chat===chat)skip.add(i.value)
 return rows.filter(r=>(r.action!=='keep'||r.manual)&&!skip.has(r.value))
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
const SYNC_API='http://localhost:8787'
const SESSION_KEY='pf_active_login'
const DIRTY_KEYS_KEY='pf_dirty_keys'
const PENDING_DEL_KEY='pf_pending_deletes'
const VAULT_TTL_MS=30*60*1000
const RECONNECT_MS=8000
const MAX_CONFLICT_RETRIES=3
let activeVault                  =null
let draining=false,reconnectTimer    =null,offlineDirtyCount=0
let clientId=''
function getClientId(){
 if(!clientId){
  try{clientId='c_'+crypto.randomUUID().slice(0,12)}
  catch{clientId='c_'+Math.random().toString(36).slice(2,14)}
 }
 return clientId
}
const knownRevs=new Map               ()
const lastGlobalSig=new Map               ()
const activeStreams=new Map                    ()
let vaultUpdateListener                                       =null
function setVaultUpdateListener(fn                                ){vaultUpdateListener=fn}
function isStreamConnected(ai       ){return !!activeStreams.get(ai)?.connected}
function revKey(accountHash       ,ai       ,scope       ,sessionHash        ){
 return accountHash+':'+ai+':'+scope+(sessionHash?':'+sessionHash:'')
}
function globalSig(g                                                             ){
 const labels=g.entries.map(e=>e.label+'='+e.value).join('\x01')
 const nextKeys=Object.keys(g.next).sort().map(k=>k+':'+g.next[k]).join(',')
 const custom=[...g.custom].sort().join('\x01')
 return g.entries.length+'|'+labels.length+'|'+labels+'|'+nextKeys+'|'+custom
}
function mergeEntryLists(target        ,incoming                  )        {
 let changed=false
 const entryKey=(e      )=>(e.id||e.type+'|'+norm(e.value||''))+'|'+(e.role||'')
 const byKey=new Map(target.map(e=>[entryKey(e),e]))
 const byLabel=new Map(target.map(e=>[e.label,e]))
 for(const e of incoming||[]){
  if(!e?.label)continue
  const ek=entryKey(e)
  if(byKey.has(ek))continue
  if(!byLabel.has(e.label)){
   target.push(e);byKey.set(ek,e);byLabel.set(e.label,e);changed=true
   continue
  }
  const tag=entryTag(e.type||'item')
  const strict=e.label.startsWith('[[PII:')
  let n=1,relabel=''
  do{
   relabel=strict?'[[PII:'+tag+'_'+n+']]':'['+tag+n+']'
   n++
  }while(byLabel.has(relabel)&&n<10000)
  const copy={...e,label:relabel}
  target.push(copy);byKey.set(ek,copy);byLabel.set(relabel,copy);changed=true
 }
 return changed
}
function mergeGlobalData(local    ,remote    ){
 const entries        =[...(local?.entries||[])]
 mergeEntryLists(entries,remote?.entries)
 const next                      ={...(local?.next||{})}
 if(remote?.next&&typeof remote.next==='object'){
  for(const [k,v] of Object.entries(remote.next)){
   if(typeof v==='number'&&v>(next[k]||0))next[k]=v
  }
 }
 const custom=[...new Set([...(local?.custom||[]),...(remote?.custom||[])])]
 return {entries,next,custom}
}
function mergeSessionData(local    ,remote    ){
 const entries        =[...(local?.entries||[])]
 mergeEntryLists(entries,remote?.entries)
 const labels=[...new Set([...(local?.labels||[]),...(remote?.labels||[])])]
 const seen=new Set((local?.ignored||[]).map((i    )=>i.chat+'\x01'+i.value))
 const ignored=[...(local?.ignored||[])]
 for(const i of remote?.ignored||[]){
  const k=i?.chat+'\x01'+i?.value
  if(i&&!seen.has(k)){seen.add(k);ignored.push(i)}
 }
 return {entries,labels,ignored}
}
async function readLocal   (k       ,fallback  )           {
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const r=await chrome.storage.local.get(k)
   return (r&&r[k]!==undefined)?r[k]:fallback
  }
 }catch{}
 return fallback
}
async function writeLocal(k       ,v    ){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.set({[k]:v})}catch{}
}
async function markDirtyKey(k       ){
 const list=await readLocal          (DIRTY_KEYS_KEY,[])
 if(!list.includes(k)){list.push(k);await writeLocal(DIRTY_KEYS_KEY,list)}
 offlineDirtyCount=list.length
 scheduleReconnect()
}
async function unmarkDirtyKey(k       ){
 const list=await readLocal          (DIRTY_KEYS_KEY,[])
 const next=list.filter(x=>x!==k)
 if(next.length!==list.length)await writeLocal(DIRTY_KEYS_KEY,next)
 offlineDirtyCount=next.length
}
async function unmarkDirtyPrefix(prefix       ){
 const list=await readLocal          (DIRTY_KEYS_KEY,[])
 const next=list.filter(x=>!x.startsWith(prefix))
 if(next.length!==list.length)await writeLocal(DIRTY_KEYS_KEY,next)
 offlineDirtyCount=next.length
}
async function queuePendingDelete(item           ){
 const list=await readLocal              (PENDING_DEL_KEY,[])
 list.push(item)
 await writeLocal(PENDING_DEL_KEY,list)
 scheduleReconnect()
}
function scheduleReconnect(){
 if(reconnectTimer||typeof setTimeout!=='function')return
 reconnectTimer=setTimeout(()=>{
  reconnectTimer=null
  drainOfflineQueue().catch(()=>{})
 },RECONNECT_MS)
}
function parseBakKey(k       ){
 const parts=k.split(':')
 if(parts.length<4||parts[0]!=='pf_bak')return null
 return {accountHash:parts[1],ai:parts[2],scope:parts[3],sessionHash:parts[4]||undefined}
}
function stopAllStreams(){
 for(const entry of activeStreams.values()){
  entry.stopped=true
  clearTimeout(entry.timer)
  try{entry.ctrl.abort()}catch{}
 }
 activeStreams.clear()
}
function ensureVaultStream(ai       ){
 const vs=activeVault
 if(!vs||typeof fetch!=='function'||typeof AbortController!=='function'||typeof TextDecoder!=='function')return
 const existing=activeStreams.get(ai)
 if(existing&&!existing.stopped)return
 const entry            ={ctrl:new AbortController(),timer:null,connected:false,backoff:1000,stopped:false}
 activeStreams.set(ai,entry)
 const connect=async()=>{
  if(entry.stopped||activeVault!==vs)return
  entry.ctrl=new AbortController()
  const url=`${SYNC_API}/vault/stream?userId=${encodeURIComponent(vs.userId)}&accountHash=${encodeURIComponent(vs.accountHash)}&ai=${encodeURIComponent(ai)}&clientId=${encodeURIComponent(getClientId())}`
  try{
   const res=await fetch(url,{method:'GET',headers:{accept:'text/event-stream'},signal:entry.ctrl.signal})
   if(!res.ok||!res.body)throw Error('stream unavailable')
   entry.connected=true
   entry.backoff=1000
   vs.offline=false
   const reader=res.body.getReader()
   const dec=new TextDecoder()
   let buf=''
   while(!entry.stopped&&activeVault===vs){
    const {value,done}=await reader.read()
    if(done)break
    buf+=dec.decode(value,{stream:true})
    let idx
    while((idx=buf.indexOf('\n\n'))!==-1){
     const frame=buf.slice(0,idx)
     buf=buf.slice(idx+2)
     for(const line of frame.split('\n')){
      if(!line.startsWith('data:'))continue
      const raw=line.slice(5).trim()
      if(!raw)continue
      try{
       const ev=JSON.parse(raw)
       if(ev.type==='put'&&typeof ev.rev==='number'){
        const rk=revKey(vs.accountHash,ai,ev.scope||'global',ev.sessionHash||undefined)
        if(ev.rev<=(knownRevs.get(rk)||0))continue
       }
       if(ev.type==='wipe'){
        lastGlobalSig.delete(vs.accountHash+':'+ai)
        for(const k of [...knownRevs.keys()])if(k.startsWith(vs.accountHash+':'+ai+':'))knownRevs.delete(k)
       }
       vaultUpdateListener?.(ai,ev)
      }catch{}
     }
    }
   }
  }catch{}
  entry.connected=false
  if(!entry.stopped&&activeVault===vs&&typeof setTimeout==='function'){
   const delay=entry.backoff
   entry.backoff=Math.min(30000,entry.backoff*2)
   entry.timer=setTimeout(connect,delay)
  }else if(activeStreams.get(ai)===entry){
   activeStreams.delete(ai)
  }
 }
 connect()
}
async function drainOfflineQueue(){
 const vs=activeVault
 if(!vs||draining)return false
 draining=true
 try{
  const dels=await readLocal              (PENDING_DEL_KEY,[])
  const remainingDels             =[]
  let serverUp=true
  for(const d of dels){
   if(d.accountHash!==vs.accountHash){remainingDels.push(d);continue}
   if(!serverUp){remainingDels.push(d);continue}
   const res=await syncFetchRaw('/vault/delete',{userId:d.userId,ai:d.ai,accountHash:d.accountHash,sessionHash:d.sessionHash,wipeAll:!!d.wipeAll,clientId:getClientId()})
   if(!res.ok){serverUp=false;remainingDels.push(d)}
  }
  if(remainingDels.length!==dels.length)await writeLocal(PENDING_DEL_KEY,remainingDels)
  const keys=await readLocal          (DIRTY_KEYS_KEY,[])
  const remainingKeys         =[]
  for(const k of keys){
   const parsed=parseBakKey(k)
   if(!parsed)continue
   if(parsed.accountHash!==vs.accountHash){remainingKeys.push(k);continue}
   if(!serverUp){remainingKeys.push(k);continue}
   const blob=await bakGet(k)
   if(!blob?.ciphertext||!blob?.iv)continue
   let payload    =null
   try{payload=await decryptPayload(vs.key,blob.iv,blob.ciphertext)}catch{}
   if(payload){
    const ok=await putWithMerge(vs,parsed.ai,parsed.scope                      ,parsed.sessionHash,payload,k)
    if(!ok){serverUp=false;remainingKeys.push(k)}
   }else{
    const rk=revKey(vs.accountHash,parsed.ai,parsed.scope,parsed.sessionHash)
    const res=await syncFetchRaw('/vault/put',{
     userId:vs.userId,ai:parsed.ai,accountHash:vs.accountHash,scope:parsed.scope,
     sessionHash:parsed.sessionHash,salt:blob.salt||vs.salt,iv:blob.iv,ciphertext:blob.ciphertext,
     clientId:getClientId()
    })
    if(res.ok){if(typeof res.data?.rev==='number')knownRevs.set(rk,res.data.rev)}
    else{serverUp=false;remainingKeys.push(k)}
   }
  }
  await writeLocal(DIRTY_KEYS_KEY,remainingKeys)
  offlineDirtyCount=remainingKeys.length
  if(serverUp){vs.offline=false;pruneExpiredLocalBackups().catch(()=>{})}
  else vs.offline=true
  if(!serverUp&&(remainingKeys.length||remainingDels.length))scheduleReconnect()
  return serverUp
 }finally{
  draining=false
 }
}
async function saveLoginMeta(accountLabel       ,expiresAt       ){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.set({[SESSION_KEY]:{accountLabel,expiresAt}})}catch{}
}
async function clearLoginMeta(){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.remove(SESSION_KEY)}catch{}
}
async function ensureVaultLoaded(ai       ){
 if(activeVault){ensureVaultStream(ai);return activeVault}
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const r=await chrome.storage.local.get(SESSION_KEY)
   const saved=r?.[SESSION_KEY]
   if(saved?.accountLabel){
    const expiresAt=typeof saved.expiresAt==='number'?saved.expiresAt:0
    await unlockVault(ai,saved.accountLabel,'',expiresAt)
   }
  }
 }catch{}
 return activeVault
}
function bakKey(accountHash       ,ai       ,scope       ,sessionHash        ){
 return 'pf_bak:'+accountHash+':'+ai+':'+scope+(sessionHash?':'+sessionHash:'')
}
async function bakPut(k       ,blob    ){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.set({[k]:blob})}catch{}
}
async function bakGet(k       ){
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const r=await chrome.storage.local.get(k)
   return r?.[k]||null
  }
 }catch{}
 return null
}
async function bakDel(k       ){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.remove(k)}catch{}
}
async function bakWipePrefix(prefix       ){
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const all=await chrome.storage.local.get(null)
   const keys=Object.keys(all||{}).filter(k=>k.startsWith(prefix))
   if(keys.length)await chrome.storage.local.remove(keys)
  }
 }catch{}
}
async function pruneExpiredLocalBackups(){
 try{
  if(typeof chrome==='undefined'||!chrome.storage?.local)return 0
  const dirty=new Set(await readLocal          (DIRTY_KEYS_KEY,[]))
  const all=await chrome.storage.local.get(null)
  const cutoff=Date.now()-VAULT_TTL_MS
  const stale         =[]
  for(const [k,v] of Object.entries(all||{})){
   if(!k.startsWith('pf_bak:')||!k.includes(':session:'))continue
   if(dirty.has(k))continue
   const ts=v?.updatedAt?Date.parse(v.updatedAt):0
   if(ts>0&&ts<cutoff)stale.push(k)
  }
  if(stale.length)await chrome.storage.local.remove(stale)
  return stale.length
 }catch{return 0}
}
function toB64(bytes           )       {
 let bin=''
 for(let i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i])
 return btoa(bin)
}
function fromB64(b64       )           {
 const bin=atob(b64)
 const out=new Uint8Array(bin.length)
 for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i)
 return out
}
async function sha256Hex(text       )                {
 const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
 return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('')
}
async function deriveVaultKey(passphrase       ,saltB64       )                   {
 const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(passphrase),'PBKDF2',false,['deriveKey'])
 return crypto.subtle.deriveKey(
  {name:'PBKDF2',salt:fromB64(saltB64),iterations:150000,hash:'SHA-256'},
  base,
  {name:'AES-GCM',length:256},
  false,
  ['encrypt','decrypt']
 )
}
async function encryptPayload(key          ,data    ){
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const raw=new TextEncoder().encode(JSON.stringify(data))
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,raw)
 return {iv:toB64(iv),ciphertext:toB64(new Uint8Array(ct))}
}
async function decryptPayload(key          ,ivB64       ,ctB64       ){
 const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(ivB64)},key,fromB64(ctB64))
 return JSON.parse(new TextDecoder().decode(pt))
}
async function syncFetchRaw(path       ,body    )                                             {
 if(typeof fetch!=='function')return {status:0,ok:false,data:null}
 try{
  const res=await fetch(SYNC_API+path,{
   method:'POST',
   headers:{'content-type':'application/json'},
   body:JSON.stringify(body)
  })
  let data    =null
  try{data=await res.json()}catch{}
  return {status:res.status,ok:res.ok,data}
 }catch{return {status:0,ok:false,data:null}}
}
async function syncFetch(path       ,body    ){
 const res=await syncFetchRaw(path,body)
 return res.ok?res.data:null
}
async function deriveLabelKey(secret       ,saltB64       )                   {
 const raw=new TextEncoder().encode('pf-label-key:'+secret+'|'+saltB64)
 const hash=await crypto.subtle.digest('SHA-256',raw)
 return crypto.subtle.importKey('raw',hash,{name:'HMAC',hash:'SHA-256'},false,['sign'])
}
async function buildLabelCodes(rows      )                                         {
 const lk=activeVault?.labelKey
 if(!lk||!rows?.length||typeof crypto==='undefined'||!crypto.subtle?.sign)return undefined
 const out                      ={}
 for(const r of rows){
  const key=entryIdentity(r)+'|'+(r.relation||'')
  if(Object.prototype.hasOwnProperty.call(out,key))continue
  const sig=await crypto.subtle.sign('HMAC',lk,new TextEncoder().encode(key))
  const v=new DataView(sig).getUint32(0,false)
  out[key]=String((v%900000)+100000)
 }
 return out
}
async function unlockVault(ai       ,accountLabel       ,passphrase='',existingExpiry        ){
 const clean=(accountLabel||'').trim().toLowerCase()
 if(!clean||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean))throw Error('Enter a valid email address')
 const userId='u_'+(await sha256Hex('pf-user:'+clean)).slice(0,24)
 const accountHash='a_'+(await sha256Hex('pf-acc:'+clean)).slice(0,24)
 if(activeVault&&activeVault.accountHash!==accountHash){
  stopAllStreams()
  knownRevs.clear()
  lastGlobalSig.clear()
 }
 const saltBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('pf-salt:'+clean))
 const salt=toB64(new Uint8Array(saltBytes).slice(0,16))
 const secret=passphrase&&passphrase.length>=4?passphrase:'pf-email-key:'+clean
 const key=await deriveVaultKey(secret,salt)
 const labelKey=await deriveLabelKey(secret,salt)
 let serverOk=false
 try{
  const h=await fetch(SYNC_API+'/health')
  serverOk=h.ok
 }catch{}
 const expiresAt=existingExpiry&&existingExpiry>Date.now()?existingExpiry:0
 activeVault={userId,accountHash,accountLabel:clean,salt,key,labelKey,offline:!serverOk,expiresAt}
 await saveLoginMeta(clean,expiresAt)
 ensureVaultStream(ai)
 pruneExpiredLocalBackups().catch(()=>{})
 return {unlocked:true,ai,accountHash,accountLabel:clean,offline:!serverOk,expiresAt}
}
const dirtyQueue=new Map                                        ()
let dirtyTimer    =null
const DIRTY_FLUSH_MS=1500
function touchVaultExpiry(){
 if(!activeVault)return 0
 activeVault.expiresAt=Date.now()+VAULT_TTL_MS
 saveLoginMeta(activeVault.accountLabel,activeVault.expiresAt)
 return activeVault.expiresAt
}
function clearVaultExpiry(){
 if(!activeVault)return 0
 activeVault.expiresAt=0
 saveLoginMeta(activeVault.accountLabel,0)
 return 0
}
function lockVault(ai       ){
 clearTimeout(dirtyTimer);dirtyTimer=null;dirtyQueue.clear()
 clearTimeout(reconnectTimer);reconnectTimer=null
 stopAllStreams()
 knownRevs.clear()
 lastGlobalSig.clear()
 activeVault=null
 clearLoginMeta()
 return {unlocked:false,ai,expiresAt:0}
}
function getVaultStatus(ai       ){
 return {unlocked:!!activeVault,ai,accountHash:activeVault?.accountHash||'',accountLabel:activeVault?.accountLabel||'',offline:!!activeVault?.offline,pendingWrites:dirtyQueue.size+offlineDirtyCount,expiresAt:activeVault?.expiresAt||0,liveSync:isStreamConnected(ai)}
}
async function putWithMerge(vs             ,ai       ,scope                   ,sessionHash                 ,data    ,bKey       )                 {
 const rk=revKey(vs.accountHash,ai,scope,sessionHash)
 let curData=data
 const cid=getClientId()
 for(let attempt=0;attempt<=MAX_CONFLICT_RETRIES;attempt++){
  const enc=await encryptPayload(vs.key,curData)
  const nowIso=new Date().toISOString()
  await bakPut(bKey,{...enc,salt:vs.salt,updatedAt:nowIso})
  const baseRev=knownRevs.get(rk)||0
  const res=await syncFetchRaw('/vault/put',{
   userId:vs.userId,ai,accountHash:vs.accountHash,scope,
   sessionHash,salt:vs.salt,...enc,baseRev,clientId:cid
  })
  if(res.ok){
   vs.offline=false
   if(typeof res.data?.rev==='number')knownRevs.set(rk,res.data.rev)
   if(scope==='global')lastGlobalSig.set(vs.accountHash+':'+ai,globalSig(curData))
   await unmarkDirtyKey(bKey)
   return true
  }
  if(res.status===409&&res.data?.current?.ciphertext&&res.data?.current?.iv){
   const cur=res.data.current
   if(typeof cur.rev==='number')knownRevs.set(rk,cur.rev)
   try{
    const remote=await decryptPayload(vs.key,cur.iv,cur.ciphertext)
    curData=scope==='global'?mergeGlobalData(remote,curData):mergeSessionData(remote,curData)
   }catch{
   }
   continue
  }
  vs.offline=true
  await markDirtyKey(bKey)
  return false
 }
 return false
}
async function flushOne(ai       ,s      ,chat       ){
 const vs=activeVault
 if(!vs||!s.entries.length)return
 const globalData={entries:s.entries,next:s.next,custom:s.custom}
 const gSig=globalSig(globalData)
 const gSigKey=vs.accountHash+':'+ai
 if(lastGlobalSig.get(gSigKey)!==gSig){
  const gKey=bakKey(vs.accountHash,ai,'global')
  await putWithMerge(vs,ai,'global',undefined,globalData,gKey)
 }
 const linked=s.chats[chat]||[]
 if(chat.startsWith('chat:')&&!chat.startsWith('chat:local-')&&linked.length){
  const sessionHash='s_'+(await sha256Hex(vs.accountHash+':'+ai+':'+chat)).slice(0,24)
  const sessEntries=s.entries.filter(e=>linked.includes(e.label))
  const sData={entries:sessEntries,labels:linked,ignored:s.ignored.filter(i=>i.chat===chat)}
  const sKey=bakKey(vs.accountHash,ai,'session',sessionHash)
  await putWithMerge(vs,ai,'session',sessionHash,sData,sKey)
 }
}
async function flushDirty(){
 clearTimeout(dirtyTimer);dirtyTimer=null
 if(!dirtyQueue.size)return
 const batch=[...dirtyQueue.values()]
 dirtyQueue.clear()
 for(const item of batch){
  try{await flushOne(item.ai,item.s,item.chat)}catch{}
 }
}
async function pushVault(ai       ,s      ,chat       ,immediate=false){
 if(!activeVault||!s.entries.length)return
 touchVaultExpiry()
 dirtyQueue.set(ai+'|'+chat,{ai,s:structuredClone(s),chat})
 if(immediate){await flushDirty();return}
 clearTimeout(dirtyTimer)
 dirtyTimer=setTimeout(()=>{flushDirty().catch(()=>{})},DIRTY_FLUSH_MS)
}
async function pullVault(ai       ,s      ,chat       ,force=false)                 {
 const vs=activeVault
 if(!vs)return false
 const sessionHash=chat.startsWith('chat:')?'s_'+(await sha256Hex(vs.accountHash+':'+ai+':'+chat)).slice(0,24):undefined
 const gRevKey=revKey(vs.accountHash,ai,'global')
 const sRevKey=sessionHash?revKey(vs.accountHash,ai,'session',sessionHash):''
 const globalRev=force?0:(knownRevs.get(gRevKey)||0)
 const sessionRev=force?0:(sRevKey?(knownRevs.get(sRevKey)||0):0)
 const res=await syncFetch('/vault/get',{userId:vs.userId,ai,accountHash:vs.accountHash,sessionHash,globalRev,sessionRev})
 vs.offline=!res?.ok
 if(res?.ok&&res.unchanged)return false
 const gBlob=res?.globalUnchanged?null:(res?.global||(await bakGet(bakKey(vs.accountHash,ai,'global'))))
 const sBlob=res?.sessionUnchanged?null:(res?.session||(sessionHash?await bakGet(bakKey(vs.accountHash,ai,'session',sessionHash)):null))
 let changed=false
 if(gBlob?.ciphertext&&gBlob?.iv){
  try{
   const g=await decryptPayload(vs.key,gBlob.iv,gBlob.ciphertext)
   if(mergeEntryLists(s.entries,g.entries))changed=true
   if(g.next&&typeof g.next==='object'){
    for(const [k,v] of Object.entries(g.next)){
     if(typeof v==='number'&&v>(s.next[k]||0)){s.next[k]=v;changed=true}
    }
   }
   if(typeof gBlob.rev==='number')knownRevs.set(gRevKey,gBlob.rev)
   lastGlobalSig.set(vs.accountHash+':'+ai,globalSig({entries:s.entries,next:s.next,custom:s.custom}))
   if(res?.global)await bakPut(bakKey(vs.accountHash,ai,'global'),{iv:gBlob.iv,ciphertext:gBlob.ciphertext,salt:gBlob.salt||vs.salt,updatedAt:gBlob.updatedAt||new Date().toISOString()})
  }catch{}
 }
 if(sBlob?.ciphertext&&sBlob?.iv){
  try{
   const sd=await decryptPayload(vs.key,sBlob.iv,sBlob.ciphertext)
   if(mergeEntryLists(s.entries,sd.entries))changed=true
   if(Array.isArray(sd.labels)&&sd.labels.length){
    const merged=[...new Set([...(s.chats[chat]||[]),...sd.labels])]
    if(merged.length!==(s.chats[chat]||[]).length){s.chats[chat]=merged;changed=true}
   }
   if(sRevKey&&typeof sBlob.rev==='number')knownRevs.set(sRevKey,sBlob.rev)
   if(sessionHash&&res?.session)await bakPut(bakKey(vs.accountHash,ai,'session',sessionHash),{iv:sBlob.iv,ciphertext:sBlob.ciphertext,salt:sBlob.salt||vs.salt,updatedAt:sBlob.updatedAt||new Date().toISOString()})
  }catch{}
 }
 return changed
}
async function purgeSessionByHash(ai       ,sessionHash       ,clientIdOverride        ){
 const vs=activeVault
 if(!vs||!sessionHash)return
 for(const k of [...dirtyQueue.keys()])if(k.startsWith(ai+'|'))dirtyQueue.delete(k)
 knownRevs.delete(revKey(vs.accountHash,ai,'session',sessionHash))
 const sKey=bakKey(vs.accountHash,ai,'session',sessionHash)
 await unmarkDirtyKey(sKey)
 await bakDel(sKey)
 const res=await syncFetch('/vault/delete',{userId:vs.userId,ai,accountHash:vs.accountHash,sessionHash,clientId:clientIdOverride||getClientId()})
 if(!res?.ok)await queuePendingDelete({userId:vs.userId,accountHash:vs.accountHash,ai,sessionHash})
}
async function purgeGlobalVault(ai       ,clientIdOverride        ){
 const vs=activeVault
 if(!vs)return
 for(const k of [...dirtyQueue.keys()])if(k.startsWith(ai+'|'))dirtyQueue.delete(k)
 lastGlobalSig.delete(vs.accountHash+':'+ai)
 knownRevs.delete(revKey(vs.accountHash,ai,'global'))
 const gKey=bakKey(vs.accountHash,ai,'global')
 await unmarkDirtyKey(gKey)
 await bakDel(gKey)
 const res=await syncFetch('/vault/delete',{userId:vs.userId,ai,accountHash:vs.accountHash,wipeAll:false,scope:'global',clientId:clientIdOverride||getClientId()})
 return !!res?.ok
}
async function deleteVaultSession(ai       ,chat       ,wipeAll=false){
 const vs=activeVault
 if(!vs)return
 const cid=getClientId()
 if(wipeAll){
  for(const k of [...dirtyQueue.keys()])if(k.startsWith(ai+'|'))dirtyQueue.delete(k)
  lastGlobalSig.delete(vs.accountHash+':'+ai)
  for(const k of [...knownRevs.keys()])if(k.startsWith(vs.accountHash+':'+ai+':'))knownRevs.delete(k)
  await unmarkDirtyPrefix('pf_bak:'+vs.accountHash+':'+ai+':')
  await bakWipePrefix('pf_bak:'+vs.accountHash+':'+ai+':')
  const res=await syncFetch('/vault/delete',{userId:vs.userId,ai,accountHash:vs.accountHash,wipeAll:true,clientId:cid})
  if(!res?.ok)await queuePendingDelete({userId:vs.userId,accountHash:vs.accountHash,ai,wipeAll:true})
  return
 }
 if(!chat.startsWith('chat:'))return
 dirtyQueue.delete(ai+'|'+chat)
 const sessionHash='s_'+(await sha256Hex(vs.accountHash+':'+ai+':'+chat)).slice(0,24)
 knownRevs.delete(revKey(vs.accountHash,ai,'session',sessionHash))
 const sKey=bakKey(vs.accountHash,ai,'session',sessionHash)
 await unmarkDirtyKey(sKey)
 await bakDel(sKey)
 const res=await syncFetch('/vault/delete',{userId:vs.userId,ai,accountHash:vs.accountHash,sessionHash,clientId:cid})
 if(!res?.ok)await queuePendingDelete({userId:vs.userId,accountHash:vs.accountHash,ai,sessionHash})
}
async function deleteVaultAccount(){
 const vs=activeVault
 if(!vs)return {deleted:false,reason:'No active account'}
 clearTimeout(dirtyTimer);dirtyTimer=null;dirtyQueue.clear()
 clearTimeout(reconnectTimer);reconnectTimer=null
 stopAllStreams()
 knownRevs.clear()
 lastGlobalSig.clear()
 await unmarkDirtyPrefix('pf_bak:'+vs.accountHash+':')
 await bakWipePrefix('pf_bak:'+vs.accountHash+':')
 const res=await syncFetch('/vault/delete-account',{userId:vs.userId,accountHash:vs.accountHash,clientId:getClientId()})
 activeVault=null
 clearLoginMeta()
 return {deleted:true,deletedCount:res?.deletedCount??0,offline:!res?.ok}
}
import {scan} from './engine.mjs'
import {review} from './review.mjs'
function hasSessionDetails(s      ,chat        ){
 if(!s.entries.length||!chat)return false
 return (s.chats[chat]?.length||0)>0
}
function config(s      ,ai        ,chat        ){
 const {live,enabled,global,strictLabels,hint,showUnmasked}=s
 const vs=ai?getVaultStatus(ai):null
 const showTimer=!!(vs?.unlocked&&vs.expiresAt>Date.now()&&hasSessionDetails(s,chat))
 return {live,enabled,global,strictLabels,hint,showUnmasked:showUnmasked!==false,expiresAt:showTimer?vs.expiresAt:0,liveSync:!!vs?.liveSync}
}
function detect(text       ,s      ,chat       ){
 if(text.length>50000)throw Error('Draft too large')
 const manual=[]
 for(const v of s.custom){
  for(let i=text.indexOf(v);i!==-1;i=text.indexOf(v,i+v.length)){
   if(manual.length>=400)throw Error('Too many matches')
   manual.push({start:i,end:i+v.length,type:'PRIVATE'})
  }
 }
 const remembered=[]
 const linked=new Set(s.chats[chat]||[])
 const known=new Map(s.entries.filter(e=>linked.has(e.label)&&['PERSON','ORG','CITY','USERNAME'].includes(e.type)&&e.value.length>=3).map(e=>[norm(e.value),e]))
 if(known.size)for(const m of text.matchAll(/@?[\p{L}\p{M}\d_-]+/gu)){
  const e=known.get(norm(m[0]))
  if(!e)continue
  if(remembered.length>=400)throw Error('Too many mentions')
  remembered.push({type:e.type,value:m[0],start:m.index,end:m.index+m[0].length,rank:3,why:'Earlier turn'})
 }
 const rows=scan(text,manual,remembered)
 const plan=review(text,rows)
 if(plan.issues.length)throw Error('Unverified detail')
 return active(s,chat,rows)
}
function buildMap(s      ,chat       ){
 return s.enabled?Object.fromEntries(s.entries.filter(e=>s.global||(s.chats[chat]||[]).includes(e.label)).map(e=>[e.label,e.value])):{}
}
const queues=new Map()
const mapVersions=new Map               ()
function bumpMapVersion(key       ){
 const v=(mapVersions.get(key)||0)+1
 mapVersions.set(key,v)
 return v
}
const detectCache=new Map                                 ()
function cacheSig(key       ,chat       ,s      ){
 return key+'|'+chat+'|'+s.custom.length+'|'+s.ignored.length+'|'+(s.chats[chat]?.length||0)+'|'+s.entries.length
}
function detectCached(key       ,text       ,s      ,chat       ){
 const sig=cacheSig(key,chat,s)
 const hit=detectCache.get(sig)
 if(hit&&hit.text===text)return hit.rows
 const rows=detect(text,s,chat)
 detectCache.clear()
 detectCache.set(sig,{text,rows})
 return rows
}
async function processMessage(m    ,sender    ){
 const admin=sender.url===chrome.runtime.getURL('popup.html')||sender.url?.startsWith(chrome.runtime.getURL('index.html'))
 const sourceUrl=admin?m.url:(sender.url||sender.tab?.url||'')
 if(!sourceUrl)throw Error('Missing origin')
 const site=adapter(new URL(sourceUrl).hostname)
 if(site===generic||(!admin&&sender.frameId!==0))throw Error('Unsupported')
 const key='fortress:'+site.key
 const run=async()=>{
  const s=(await chrome.storage.session.get(key))[key]||fresh()
  const chat=m.chat
  if(!/^(?:chat|pending):[\w.%:-]{1,240}$/.test(chat))throw Error('Unknown chat')
  let result    ={},save=true,notify=false
  if(admin){
   if(m.op==='ping'){save=false;result={ready:true,site:site.key}}
   else if(m.op==='vaultStatus'){save=false;await ensureVaultLoaded(site.key);if(getVaultStatus(site.key).unlocked)drainOfflineQueue().catch(()=>{});result=getVaultStatus(site.key)}
   else if(m.op==='vaultUnlock'){
    save=false
    const prevAccount=getVaultStatus(site.key).accountHash||''
    result=await unlockVault(site.key,m.account||'',m.password||'')
    const switched=!!(prevAccount&&prevAccount!==result.accountHash)
    const targetState=switched?fresh():s
    if(switched){await chrome.storage.session.set({[key]:targetState});detectCache.clear();notify=true}
    await drainOfflineQueue().catch(()=>{})
    const pulled=await pullVault(site.key,targetState,chat)
    if(pulled){await chrome.storage.session.set({[key]:targetState});notify=true}
    if(targetState.entries.length)await pushVault(site.key,targetState,chat,true).catch(()=>{})
    result={...result,entries:targetState.entries.length,switched}
   }
   else if(m.op==='vaultLock'){
    save=false
    result=lockVault(site.key)
    for(const st of sites){
     for(const tab of await chrome.tabs.query({url:st.hosts.map(h=>'https://'+h+'/*')}))
      chrome.tabs.sendMessage(tab.id,{op:'refresh'}).catch(()=>{})
    }
   }
   else if(m.op==='vaultResetAll'){
    save=false
    result=lockVault(site.key)
    detectCache.clear()
    mapVersions.clear()
    try{await chrome.storage.local.clear()}catch{}
    try{await chrome.storage.session.clear()}catch{}
    for(const st of sites){
     for(const tab of await chrome.tabs.query({url:st.hosts.map(h=>'https://'+h+'/*')}))
      chrome.tabs.sendMessage(tab.id,{op:'refresh'}).catch(()=>{})
    }
   }
   else if(m.op==='vaultDeleteAccount'){
    save=false
    result=await deleteVaultAccount()
    for(const st of sites)await chrome.storage.session.remove('fortress:'+st.key)
    detectCache.clear()
    notify=true
   }
   else if(m.op==='wipe'){await chrome.storage.session.remove(key);await ensureVaultLoaded(site.key);clearVaultExpiry();await deleteVaultSession(site.key,chat,true);notify=true}
   else if(m.op==='clear'){forget(s,chat);await ensureVaultLoaded(site.key);if(!s.entries.length)clearVaultExpiry();await deleteVaultSession(site.key,chat,false);notify=true}
   else if(m.op==='vaultSyncDelete'){
    save=false
    await ensureVaultLoaded(site.key)
    if(m.scope==='session'&&m.sessionHash){
     await purgeSessionByHash(site.key,m.sessionHash,m.clientId)
    }else if(m.scope==='global'&&m.clearAll){
     s.entries=[];s.next={}
     clearVaultExpiry()
     await chrome.storage.session.set({[key]:s})
     detectCache.clear();bumpMapVersion(key)
     await purgeGlobalVault(site.key,m.clientId)
    }else if(m.scope==='global'&&m.label){
     s.entries=s.entries.filter(e=>e.label!==m.label)
     for(const k of Object.keys(s.chats))s.chats[k]=s.chats[k].filter(x=>x!==m.label)
     if(!s.entries.length)clearVaultExpiry()
     await chrome.storage.session.set({[key]:s})
     detectCache.clear();bumpMapVersion(key)
     if(!s.entries.length)await purgeGlobalVault(site.key,m.clientId)
     else if(getVaultStatus(site.key).unlocked)await pushVault(site.key,s,chat,true).catch(()=>{})
    }
    notify=true
    result={ok:true}
   }
   else if(m.op==='remove'){
    s.entries=s.entries.filter(e=>e.label!==m.label)
    for(const k of Object.keys(s.chats))s.chats[k]=s.chats[k].filter(x=>x!==m.label)
    if(!s.entries.length)clearVaultExpiry()
   }
   else if(m.op==='setting'&&Object.hasOwn(config(s),m.field))s[m.field]=!!m.value
   else if(m.op==='custom'&&m.value?.trim()&&m.value.length<=200&&s.custom.length<100&&!s.custom.includes(m.value))s.custom.push(m.value)
   else if(m.op==='uncustom')s.custom=s.custom.filter(v=>v!==m.value)
   else if(m.op==='allow'&&m.value?.trim()&&m.value.length<=200)s.ignored.push({chat:'',value:m.value})
   else if(m.op==='undo')s.ignored=s.ignored.filter(i=>i.chat!==m.scope||i.value!==m.value)
   else save=false
   notify=notify||save
   result=m.op==='ping'||m.op==='vaultStatus'||m.op==='vaultUnlock'||m.op==='vaultLock'||m.op==='vaultResetAll'||m.op==='vaultDeleteAccount'||m.op==='vaultSyncDelete'?result:(m.op==='wipe'?fresh():s)
   if(m.op==='wipe')save=false
  }else{
   switch(m.op){
    case 'ping':save=false;result={ready:true,site:site.key};break
    case 'config':save=false;await ensureVaultLoaded(site.key);result=config(s,site.key,chat);break
    case 'promote':
     promote(s,m.from,chat)
     if(getVaultStatus(site.key).unlocked){
      if(m.from?.startsWith('chat:')&&m.from!==chat)deleteVaultSession(site.key,m.from,false).catch(()=>{})
      if(s.chats[chat]?.length&&!chat.startsWith('chat:local-'))pushVault(site.key,s,chat).catch(()=>{})
     }
     break
    case 'ignore':if(s.ignored.length>=500)throw Error('Limit');s.ignored.push({chat,value:m.value});break
    case 'undo':s.ignored=s.ignored.filter(i=>i.chat!==chat||i.value!==m.value);break
    case 'restore':{
     save=false
     await ensureVaultLoaded(site.key)
     let pulled=false
     const missingSession=chat.startsWith('chat:')&&!(s.chats[chat]?.length)
     if((m.forcePull||!s.entries.length||missingSession)&&getVaultStatus(site.key).unlocked){
      pulled=await pullVault(site.key,s,chat,!!m.forcePull)
      if(pulled){await chrome.storage.session.set({[key]:s});bumpMapVersion(key)}
     }
     const curVer=mapVersions.get(key)||0
     if(m.withMap&&m.text===''&&!m.forcePull&&!pulled&&typeof m.mapVersion==='number'&&m.mapVersion===curVer){
      result={value:'',mapVersion:curVer,unchanged:true}
      break
     }
     const value=s.enabled?(m.text?restore(s,chat,m.text):''):m.text
     const vs=getVaultStatus(site.key)
     const unmasked=!!(s.enabled&&m.text&&value!==m.text)
     const expiresAt=(vs.unlocked&&(unmasked||hasSessionDetails(s,chat)))?(vs.expiresAt>Date.now()?vs.expiresAt:touchVaultExpiry()):0
     result=m.withMap?{value,map:buildMap(s,chat),mapVersion:curVer,expiresAt}:{value,expiresAt}
     break
    }
    case 'preview':case 'send':{
     if(!s.enabled){save=false;result={paused:true};break}
     if(typeof m.text!=='string')throw Error('Invalid input')
     const rows=detectCached(key,m.text,s,chat)
     const spans=rows.map(({start,end,type})=>[start,end,type])
     if(m.op==='preview'){result={spans,ready:true};save=false;break}
     if(s.live&&!m.liveScan&&JSON.stringify(spans)!==JSON.stringify(m.spans))throw Error('Review changed')
     await ensureVaultLoaded(site.key)
     if(!s.entries.length&&getVaultStatus(site.key).unlocked){
      await pullVault(site.key,s,chat,true).catch(()=>{})
     }
     const labelCodes=await buildLabelCodes(rows)
     const out=protect(s,chat,m.text,rows,labelCodes)
     const activeDetails=hasSessionDetails(s,chat)
     const expiresAt=(getVaultStatus(site.key).unlocked&&activeDetails)?touchVaultExpiry():0
     result={output:out,map:buildMap(s,chat),mapVersion:(mapVersions.get(key)||0)+1,expiresAt}
     if(getVaultStatus(site.key).unlocked&&activeDetails)pushVault(site.key,s,chat).catch(()=>{})
     break
    }
    default:throw Error('Invalid command')
   }
  }
  if(save){detectCache.clear();bumpMapVersion(key);await chrome.storage.session.set({[key]:s})}
  if(m.op==='wipe'||m.op==='clear'){detectCache.clear();bumpMapVersion(key)}
  if(notify)for(const tab of await chrome.tabs.query({url:site.hosts.map(h=>'https://'+h+'/*')}))
   chrome.tabs.sendMessage(tab.id,{op:'refresh'}).catch(()=>{})
  return result
 }
 const pending=(queues.get(key)||Promise.resolve()).then(run,run)
 queues.set(key,pending.then(()=>{},()=>{}))
 return pending
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
 processMessage(m,sender).then(reply,err=>reply({failed:true,reason:err instanceof Error?err.message:'Worker error'}))
 return true
})
chrome.runtime.onInstalled?.addListener(async()=>{
 const urls=sites.flatMap(s=>s.hosts.map(h=>'https://'+h+'/*'))
 try{
  const tabs=await chrome.tabs.query({url:urls})
  for(const tab of tabs){
   if(tab.id!==undefined)chrome.tabs.reload(tab.id).catch(()=>{})
  }
 }catch{}
})
setVaultUpdateListener((ai,ev)=>{
 const site=sites.find(s=>s.key===ai)
 if(!site)return
 const key='fortress:'+ai
 const run=async()=>{
  if(ev.type==='wipe'){
   await chrome.storage.session.remove(key)
   detectCache.clear()
   bumpMapVersion(key)
  }else if(ev.type==='put'&&getVaultStatus(ai).unlocked){
   const s=(await chrome.storage.session.get(key))[key]||fresh()
   const changed=await pullVault(ai,s,'pending:push',true)
   if(changed){await chrome.storage.session.set({[key]:s});detectCache.clear();bumpMapVersion(key)}
  }
  const tabs=await chrome.tabs.query({url:site.hosts.map(h=>'https://'+h+'/*')})
  for(const tab of tabs){
   if(tab.id!==undefined)chrome.tabs.sendMessage(tab.id,{op:'refresh'}).catch(()=>{})
  }
 }
 const pending=(queues.get(key)||Promise.resolve()).then(run,run)
 queues.set(key,pending.then(()=>{},()=>{}))
})