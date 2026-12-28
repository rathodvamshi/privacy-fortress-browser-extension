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
const CHUNK_CACHE_MAX=256
const CHUNK_MAX_CHARS=900
const CHUNK_OVERLAP_CHARS=120
const sentenceCache=new Map                        ()
function chunkHash(text       ,labelsKey       )       {
 let h=2166136261
 const s=labelsKey+'|'+text
 for(let i=0;i<s.length;i++){
  h^=s.charCodeAt(i)
  h=Math.imul(h,16777619)
 }
 return (h>>>0).toString(36)+':'+text.length
}
function getCachedChunkSpans(hash       )               {
 const hit=sentenceCache.get(hash)
 if(!hit)return null
 hit.ts=Date.now()
 return hit.spans.map(s=>({...s}))
}
function setCachedChunkSpans(hash       ,spans          ){
 if(sentenceCache.size>=CHUNK_CACHE_MAX){
  let oldestKey='',oldestTs=Infinity
  for(const [k,v] of sentenceCache.entries()){
   if(v.ts<oldestTs){oldestTs=v.ts;oldestKey=k}
  }
  if(oldestKey)sentenceCache.delete(oldestKey)
 }
 sentenceCache.set(hash,{spans:spans.map(s=>({...s})),ts:Date.now()})
}
function clearSentenceCache(){
 sentenceCache.clear()
}
function splitIntoChunks(text       ,labelsKey='default')            {
 const out            =[]
 if(!text||!text.trim())return out
 const pushWindow=(start       ,end       )=>{
  if(end<=start)return
  const slice=text.slice(start,end)
  if(!slice.trim())return
  if(end-start<=CHUNK_MAX_CHARS){
   const hash=chunkHash(slice,labelsKey)
   out.push({id:start+'-'+end,start,end,text:slice,hash})
   return
  }
  let pos=start
  while(pos<end){
   let wEnd=Math.min(end,pos+CHUNK_MAX_CHARS)
   if(wEnd<end){
    const ws=text.lastIndexOf(' ',wEnd)
    if(ws>pos+CHUNK_MAX_CHARS*0.5)wEnd=ws
   }
   const winText=text.slice(pos,wEnd)
   if(winText.trim()){
    out.push({id:pos+'-'+wEnd,start:pos,end:wEnd,text:winText,hash:chunkHash(winText,labelsKey)})
   }
   if(wEnd>=end)break
   pos=Math.max(pos+1,wEnd-CHUNK_OVERLAP_CHARS)
  }
 }
 let segStart=0
 const boundary=/(?:[.!?]+(?:\s+|$)|\r?\n+)/g
 for(const m of text.matchAll(boundary)){
  const segEnd=(m.index??0)+m[0].length
  pushWindow(segStart,segEnd)
  segStart=segEnd
 }
 if(segStart<text.length)pushWindow(segStart,text.length)
 return out
}
const GLINER_LABEL_MAP                      ={
 'person':'PERSON',
 'name':'PERSON',
 'first name':'PERSON',
 'last name':'PERSON',
 'full name':'PERSON',
 'city':'CITY',
 'location':'CITY',
 'place':'CITY',
 'address':'ADDRESS',
 'street address':'ADDRESS',
 'email':'EMAIL',
 'email address':'EMAIL',
 'phone':'PHONE',
 'phone number':'PHONE',
 'mobile number':'PHONE',
 'password':'SECRET',
 'passcode':'SECRET',
 'api key':'SECRET',
 'secret':'SECRET',
 'access token':'SECRET',
 'private key':'SECRET',
 'otp':'SECRET',
 'bank account':'ACCOUNT',
 'account number':'ACCOUNT',
 'credit card':'CARD',
 'card number':'CARD',
 'ifsc':'IFSC',
 'pan':'PAN',
 'upi':'UPI',
 'national id':'ID',
 'tax id':'ID',
 'ssn':'ID',
 'date of birth':'DOB',
 'dob':'DOB',
 'username':'USERNAME',
 'user name':'USERNAME',
 'organization':'ORG',
 'company':'ORG'
}
const GLINER_MIN_SCORE=0.40
function normalizeSpanType(label       )       {
 const raw=(label||'').trim().toLowerCase()
 return GLINER_LABEL_MAP[raw]||raw.toUpperCase().replace(/[^A-Z0-9_]+/g,'_')||'PRIVATE'
}
function mergeAndDedupeSpans(text       ,candidates          )          {
 const valid          =[]
 for(const c of candidates){
  if(!c||!Number.isInteger(c.start)||!Number.isInteger(c.end))continue
  if(c.start<0||c.end>text.length||c.end<=c.start)continue
  const value=text.slice(c.start,c.end)
  if(!value.trim())continue
  const score=typeof c.score==='number'&&Number.isFinite(c.score)?c.score:0.8
  if(c.source==='gliner'&&score<GLINER_MIN_SCORE)continue
  valid.push({...c,value,type:normalizeSpanType(c.type),score})
 }
 if(!valid.length)return []
 const priority=(s        )=>s.source==='custom'?4:s.locked?3:s.source==='remembered'?1:2
 valid.sort((a,b)=>{
  if(a.start!==b.start)return a.start-b.start
  const pa=priority(a),pb=priority(b)
  if(pa!==pb)return pb-pa
  if(Math.abs(a.score-b.score)>0.05)return b.score-a.score
  return (b.end-b.start)-(a.end-a.start)
 })
 const merged          =[]
 for(const cur of valid){
  const prev=merged.at(-1)
  if(!prev||cur.start>=prev.end){
   merged.push(cur)
   continue
  }
  const pa=priority(prev),pb=priority(cur)
  const sameType=prev.type===cur.type
  const prevContainsCur=prev.start<=cur.start&&prev.end>=cur.end
  const curContainsPrev=cur.start<=prev.start&&cur.end>=prev.end
  const neitherPinned=pa<3&&pb<3
  if(sameType&&neitherPinned&&(prevContainsCur||curContainsPrev)&&((prev.end-prev.start)!==(cur.end-cur.start))){
   if(curContainsPrev)merged[merged.length-1]=cur
   continue
  }
  const prevWins=pa>pb||(pa===pb&&(prev.score>cur.score+0.05||(Math.abs(prev.score-cur.score)<=0.05&&(prev.end-prev.start)>=(cur.end-cur.start))))
  if(!prevWins){
   merged[merged.length-1]=cur
  }
 }
 const joined          =[]
 for(const cur of merged){
  const prev=joined.at(-1)
  if(prev&&prev.type==='PERSON'&&cur.type==='PERSON'&&prev.source!=='custom'&&cur.source!=='custom'&&cur.start>prev.end){
   const gap=text.slice(prev.end,cur.start)
   if(/^[ \t]+$/.test(gap)){
    joined[joined.length-1]={
     ...prev,
     end:cur.end,
     value:text.slice(prev.start,cur.end),
     score:Math.max(prev.score,cur.score),
     source:prev.source==='gliner'||cur.source==='gliner'?'gliner':prev.source
    }
    continue
   }
  }
  joined.push(cur)
 }
 return joined
}
const CRITICAL_TYPES=new Set(['SECRET','PASSWORD','CARD','ACCOUNT','PAN','ID','PRIVATE'])
const HIGH_TYPES=new Set(['EMAIL','PHONE','ADDRESS','DOB','IFSC','UPI'])
function riskTierOf(type       ,locked=false)         {
 if(locked||CRITICAL_TYPES.has(type))return 'CRITICAL'
 if(HIGH_TYPES.has(type))return 'HIGH'
 return 'CONTEXTUAL'
}
const OWNERSHIP_RE=/(?:\b(?:my|our|mine|his|her|their|i live|i stay|i reside|i am from|i'm from|i work|i study|born in|moved to|home ?town|native place|my city|my friend|my brother|my sister|my boss|my manager|my dad|my mom|my wife|my husband|naa|nenu|mera|meri|mere|hamara)\b|मेरा|मेरी|मेरे|నా|మా)/i
const PUBLIC_CITY_RE=/\b(?:weather|temperature|climate|forecast|population|history|capital|tourist|tourism|sightseeing|hotels?|restaurants?|cafes?|museums?|parks?|landmarks?|colleges?|universities|famous|places to visit|itinerar(?:y|ies)|map|distance|route|bus|buses|train|trains|flight|flights|travel|directions?|journey|concerts?|attractions)\b|मौसम|इतिहास|వాతావరణం|చరిత్ర|mausam|ghumne/i
const PUBLIC_NAME_RE=/\b(?:meaning of|pronounce|origin of|spell|define|translate)(?: the name)?\s*$/i
const RESTRICT_RE=/\b(?:hide|mask|redact|private|never|don['’]?t|do not|avoid|exclude|omit|secret|confidential|mat dikhao|chupao|vaddu|daachu)\b|छुपा|मत |వద్దు|దాచ/i
const EMAIL_DOMAIN_CUE_RE=/\b(?:email provider|email domain|mail provider|mail host|mail service|domain of|extract the domain|which provider|which domain)\b|डोमेन|मेल सेवा|డొమైన్/i
const IFSC_BANK_CUE_RE=/\b(?:which bank|bank name|name of the bank|name the bank|identify the bank|what bank)\b/i
const IFSC_BRANCH_CUE_RE=/\b(?:branch|shakha|office|address|location)\b|शाखा|బ్రాంచ్|శాఖ/i
const DOB_YEAR_CUE_RE=/\b(?:how old|what age|age group|eligible|eligibility|generation|birth year|zodiac|which year)\b/i
const PHONE_COUNTRY_CUE_RE=/\b(?:country code|which country|what country|dial(?:ing)? code|area code|from which nation)\b/i
function scoreContextIntent(left       ,right       ,predictFn                            )                                          {
 if(typeof predictFn==='function'){
  try{
   const res=predictFn(left,right)
   if(res&&typeof res.intent==='string'&&typeof res.score==='number')return res
  }catch{}
 }
 return {intent:'unknown',score:0,known:0}
}
function evaluateDecisions(
 text       ,
 spans          ,
 opts
)           {
 const chat=opts?.chat||''
 const ignoredList=opts?.ignored||[]
 const skipValues=new Set        ()
 for(const ig of ignoredList){
  if(!ig.chat||ig.chat===chat)skipValues.add(ig.value)
 }
 const remembered=opts?.rememberedValues||new Set        ()
 const restrictAll=RESTRICT_RE.test(text.length<=1600?text:'')
 const decisions           =[]
 for(const sp of spans){
  const tier=riskTierOf(sp.type,!!sp.locked)
  const locked=tier==='CRITICAL'||!!sp.locked
  const conf=typeof sp.score==='number'&&Number.isFinite(sp.score)?sp.score:0.85
  const left=text.slice(Math.max(0,sp.start-170),sp.start).split(/[.!?;\n]|\b(?:but|and then)\b/i).at(-1)||''
  const right=text.slice(sp.end,sp.end+130).split(/[.!?;\n]|\b(?:but|and then)\b/i)[0]||''
  const ctx=left+' '+right
  if(sp.source==='custom'||sp.manual){
   decisions.push({
    start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier,
    action:'mask',riskScore:1,utilityScore:0,confidence:1,
    reason:'Selected by you',locked:false,source:sp.source,relation:sp.relation,manual:true
   })
   continue
  }
  if(!locked&&skipValues.has(sp.value)){
   decisions.push({
    start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier,
    action:'keep',riskScore:0.2,utilityScore:0.8,confidence:1,
    reason:'Allowed by you',locked:false,source:sp.source,relation:sp.relation
   })
   continue
  }
  if(locked){
   decisions.push({
    start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'CRITICAL',
    action:'mask',riskScore:1,utilityScore:0,confidence:Math.max(conf,0.9),
    reason:sp.why||'Critical secret · locked',locked:true,source:sp.source,relation:sp.relation
   })
   continue
  }
  if(tier==='HIGH'){
   if(sp.type==='EMAIL'&&sp.value.includes('@')&&!/\s/.test(sp.value)&&!restrictAll&&EMAIL_DOMAIN_CUE_RE.test(ctx)){
    const domain=sp.value.split('@').at(-1)||''
    if(domain){
     decisions.push({
      start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'HIGH',
      action:'partial',partialValue:domain,riskScore:0.75,utilityScore:0.9,confidence:conf,
      reason:'Domain only · mailbox hidden',locked:false,source:sp.source,relation:sp.relation
     })
     continue
    }
   }
   if(sp.type==='IFSC'&&/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(sp.value)&&!restrictAll&&IFSC_BANK_CUE_RE.test(ctx)&&!IFSC_BRANCH_CUE_RE.test(ctx)){
    decisions.push({
     start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'HIGH',
     action:'partial',partialValue:sp.value.slice(0,4).toUpperCase(),riskScore:0.7,utilityScore:0.9,confidence:conf,
     reason:'Bank prefix only · branch hidden',locked:false,source:sp.source,relation:sp.relation
    })
    continue
   }
   if(sp.type==='DOB'&&!restrictAll&&DOB_YEAR_CUE_RE.test(ctx)){
    const yr=sp.value.match(/\b(19|20)\d{2}\b/)?.[0]
    if(yr){
     decisions.push({
      start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'HIGH',
      action:'partial',partialValue:yr,riskScore:0.65,utilityScore:0.88,confidence:conf,
      reason:'Year only · exact date hidden',locked:false,source:sp.source,relation:sp.relation
     })
     continue
    }
   }
   if(sp.type==='PHONE'&&!restrictAll&&PHONE_COUNTRY_CUE_RE.test(ctx)){
    const cc=sp.value.match(/^\+\d{1,3}/)?.[0]
    if(cc){
     decisions.push({
      start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'HIGH',
      action:'partial',partialValue:cc,riskScore:0.65,utilityScore:0.9,confidence:conf,
      reason:'Country code only · number hidden',locked:false,source:sp.source,relation:sp.relation
     })
     continue
    }
   }
   decisions.push({
    start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'HIGH',
    action:'mask',riskScore:0.9,utilityScore:0.1,confidence:conf,
    reason:sp.why||'Personal identifier · masked',locked:false,source:sp.source,relation:sp.relation,review:sp.review
   })
   continue
  }
  const {intent,score:intentScore,known}=scoreContextIntent(left,right,opts?.predictFn)
  const hasOwnership=OWNERSHIP_RE.test(left)||/^\s*(?:is (?:my|our) (?:home|city)|is where i live|mein\s+reht|lo\s+unta)/i.test(right)
  const isRemembered=remembered.has(norm(sp.value))
  let riskScore=0.35
  let utilityScore=0.15
  if(hasOwnership||isRemembered)riskScore=Math.max(riskScore,0.85)
  if(intent==='private'&&intentScore>=0.65)riskScore=Math.max(riskScore,0.82)
  if(intent==='draft'&&intentScore>=0.6)riskScore=Math.max(riskScore,0.75)
  if(sp.type==='CITY'){
   const isRoute=/\b(?:distance|route|bus|buses|trains?|flight|flights|travel|directions?|journey)\b/i.test(ctx)||/^\s+to\s+\p{L}/iu.test(right)
   const isPublic=PUBLIC_CITY_RE.test(ctx)
   if(isPublic||isRoute)utilityScore=Math.max(utilityScore,0.92)
   else if(intent==='place'&&known>=2&&intentScore>=0.80)utilityScore=Math.max(utilityScore,0.86)
  }else if(sp.type==='PERSON'){
   const isNameTopic=PUBLIC_NAME_RE.test(left)||/^\s+(?:mean\b|meaning\b|pronunciation|ka matlab|ante enti)/i.test(right)
   if(isNameTopic&&!OWNERSHIP_RE.test(left))utilityScore=Math.max(utilityScore,0.90)
   else if(intent==='meaning'&&known>=2&&intentScore>=0.75)utilityScore=Math.max(utilityScore,0.85)
  }
  let action               ='mask'
  let reason=sp.why||'Personal detail · masked'
  if(riskScore<0.5&&utilityScore>=0.8){
   action='keep'
   reason=sp.type==='CITY'?'Public place topic · kept visible':'Name is the topic · kept visible'
  }else if(riskScore>=0.7&&utilityScore>=0.8){
   action='review'
   reason='Both personal and useful · masked for safety'
  }else if(conf<0.65&&!sp.locked){
   action='review'
   reason='Low confidence · masked for review'
  }
  decisions.push({
   start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'CONTEXTUAL',
   action,riskScore,utilityScore,confidence:conf,
   reason,locked:false,source:sp.source,relation:sp.relation,
   review:action==='review'?reason:sp.review
  })
 }
 const maskedKeys=new Set        ()
 for(const d of decisions){
  if(d.action==='mask'||d.action==='review'||d.locked){
   maskedKeys.add(norm(d.value))
  }
 }
 for(const d of decisions){
  if(d.action==='keep'&&maskedKeys.has(norm(d.value))){
   d.action='mask'
   d.riskScore=Math.max(d.riskScore,0.9)
   d.reason='Consistent mask · hidden elsewhere in draft'
  }
 }
 return decisions
}
function verifyNoCriticalLeak(output       ,decisions           )         {
 const issues         =[]
 for(const d of decisions){
  if(!d.locked)continue
  if(d.value.length>=4&&output.toLowerCase().includes(d.value.toLowerCase())){
   issues.push('Critical secret leak detected')
  }
 }
 return issues
}
import {scan} from './engine.mjs'
import {review} from './review.mjs'
import {predict} from './predict.mjs'
let offscreenCreating                      =null
let offscreenWarmupStarted=false
let lastModelStatus    ={state:'idle',modelId:'onnx-community/gliner_multi_pii-v1',provider:'none',error:'',labels:14}
async function ensureOffscreen()                 {
 try{
  if(typeof chrome==='undefined'||!chrome.offscreen?.createDocument)return false
  if(typeof chrome.runtime?.getContexts==='function'){
   const ctxs=await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})
   if(Array.isArray(ctxs)&&ctxs.length>0)return true
  }
  if(offscreenCreating)return offscreenCreating
  offscreenCreating=(async()=>{
   try{
    await chrome.offscreen.createDocument({
     url:'offscreen.html',
     reasons:['WORKERS'],
     justification:'Run local GLiNER ONNX PII detection model off the main thread'
    })
    return true
   }catch(e    ){
    if(String(e?.message||'').includes('Only a single offscreen'))return true
    return false
   }finally{
    offscreenCreating=null
   }
  })()
  return offscreenCreating
 }catch{
  return false
 }
}
async function queryOffscreen(op                         ,payload    ={},timeoutMs=0)             {
 const ok=await ensureOffscreen()
 if(!ok)return null
 try{
  const send=chrome.runtime.sendMessage({target:'pf-offscreen',op,...payload})
  const res=timeoutMs>0
   ?await Promise.race([send,new Promise(resolve=>setTimeout(()=>resolve(null),timeoutMs))])
   :await send
  if(res?.status)lastModelStatus=res.status
  return res
 }catch{
  return null
 }
}
function getLocalModelStatus(){
 return lastModelStatus
}
function kickOffscreenWarmup(){
 if(offscreenWarmupStarted)return
 offscreenWarmupStarted=true
 queryOffscreen('warmup').then(res=>{
  if(res?.status)lastModelStatus=res.status
  if(res?.status?.state==='error')offscreenWarmupStarted=false
 }).catch(()=>{offscreenWarmupStarted=false})
}
function collectManualSpans(text       ,s      )          {
 const manual          =[]
 for(const v of s.custom){
  for(let i=text.indexOf(v);i!==-1;i=text.indexOf(v,i+v.length)){
   if(manual.length>=400)throw Error('Too many matches')
   manual.push({start:i,end:i+v.length,value:v,type:'PRIVATE',score:1,source:'custom',why:'Selected by you',manual:true})
  }
 }
 return manual
}
function collectRememberedSpans(text       ,s      ,chat       )                                     {
 const remembered          =[]
 const linked=new Set(s.chats[chat]||[])
 const known=new Map(s.entries.filter(e=>linked.has(e.label)&&['PERSON','ORG','CITY','USERNAME'].includes(e.type)&&e.value.length>=3).map(e=>[norm(e.value),e]))
 const values=new Set        (known.keys())
 if(known.size)for(const m of text.matchAll(/@?[\p{L}\p{M}\d_-]+/gu)){
  const e=known.get(norm(m[0]))
  if(!e)continue
  if(remembered.length>=400)throw Error('Too many mentions')
  remembered.push({type:e.type,value:m[0],start:m.index,end:m.index+m[0].length,score:0.9,source:'remembered',why:'Earlier turn'})
 }
 return {spans:remembered,values}
}
function applyDecisionsToText(s      ,chat       ,text       ,decisions           ,labelCodes                       ){
 const activeDecisions=decisions.filter(d=>d.action==='mask'||d.action==='review'||d.action==='partial')
 const fullMaskRows=activeDecisions
  .filter(d=>d.action!=='partial')
  .map(d=>({start:d.start,end:d.end,value:d.value,type:d.type,relation:d.relation,locked:d.locked}))
 if(!activeDecisions.some(d=>d.action==='partial')){
  return protect(s,chat,text,fullMaskRows,labelCodes)
 }
 const hadNoLinks=!(s.chats[chat]?.length)
 const savedHint=s.hint
 s.hint=false
 let output='',last=0,hasMasked=false
 try{
  for(const d of [...activeDecisions].sort((a,b)=>a.start-b.start)){
   if(d.start<last)continue
   output+=text.slice(last,d.start)
   if(d.action==='partial'&&d.partialValue){
    output+=d.partialValue
   }else{
    output+=protect(s,chat,d.value,[{start:0,end:d.value.length,value:d.value,type:d.type,relation:d.relation,locked:d.locked}],labelCodes)
    hasMasked=true
   }
   last=d.end
  }
  output+=text.slice(last)
 }finally{
  s.hint=savedHint
 }
 return hadNoLinks&&savedHint&&hasMasked?'Keep bracketed placeholders verbatim in your reply.\n'+output:output
}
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
function calibrateEngineScore(r    )       {
 if(r?.locked||r?.manual)return 1
 const rank=typeof r?.rank==='number'?r.rank:0
 if(rank>=40)return 0.97
 if(rank>=30)return 0.94
 if(rank>=20)return 0.88
 if(rank>=10)return 0.78
 return 0.62
}
function detect(text       ,s      ,chat       ){
 if(text.length>50000)throw Error('Draft too large')
 const manual=collectManualSpans(text,s)
 const {spans:rememberedSpans,values:rememberedValues}=collectRememberedSpans(text,s,chat)
 const manualRows=manual.map(m=>({start:m.start,end:m.end,type:'PRIVATE'}))
 const rememberedRows=rememberedSpans.map(r=>({type:r.type,value:r.value,start:r.start,end:r.end,rank:3,why:'Earlier turn'}))
 const rows=scan(text,manualRows,rememberedRows)
 const plan=review(text,rows)
 if(plan.issues.length)throw Error('Unverified detail')
 const rawSpans          =rows.map((r    )=>({
  start:r.start,
  end:r.end,
  value:r.value,
  type:r.type,
  score:calibrateEngineScore(r),
  source:r.manual?'custom':(r.why==='Earlier turn'?'remembered':'engine'),
  why:r.why,
  locked:!!r.locked,
  action:r.action,
  relation:r.relation,
  manual:!!r.manual,
  review:r.review
 }))
 const merged=mergeAndDedupeSpans(text,rawSpans)
 const decisions=evaluateDecisions(text,merged,{chat,ignored:s.ignored,rememberedValues,predictFn:predict})
 return decisions.filter(d=>d.action==='mask'||d.action==='review'||d.action==='partial')
}
async function detectWithOffscreen(text       ,s      ,chat       ,timeoutMs=1500)                    {
 if(text.length>50000)throw Error('Draft too large')
 const glinerRes=await queryOffscreen('detect',{text},timeoutMs)
 if(!glinerRes?.ok||!Array.isArray(glinerRes.spans)){
  return detect(text,s,chat)
 }
 const manual=collectManualSpans(text,s)
 const {spans:rememberedSpans,values:rememberedValues}=collectRememberedSpans(text,s,chat)
 let engineSpans          =[]
 try{
  const manualRows=manual.map(m=>({start:m.start,end:m.end,type:'PRIVATE'}))
  const rememberedRows=rememberedSpans.map(r=>({type:r.type,value:r.value,start:r.start,end:r.end,rank:3,why:'Earlier turn'}))
  const rows=scan(text,manualRows,rememberedRows)
  const plan=review(text,rows)
  if(!plan.issues.length){
   engineSpans=rows.map((r    )=>({
    start:r.start,end:r.end,value:r.value,type:r.type,
    score:calibrateEngineScore(r),
    source:r.manual?'custom':(r.why==='Earlier turn'?'remembered':'engine'),
    why:r.why,locked:!!r.locked,action:r.action,relation:r.relation,manual:!!r.manual,review:r.review
   }))
  }
 }catch{}
 const merged=mergeAndDedupeSpans(text,[...glinerRes.spans,...engineSpans,...manual,...rememberedSpans])
 const decisions=evaluateDecisions(text,merged,{chat,ignored:s.ignored,rememberedValues,predictFn:predict})
 return decisions.filter(d=>d.action==='mask'||d.action==='review'||d.action==='partial')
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
   if(m.op==='ping'){save=false;result={ready:true,site:site.key,model:getLocalModelStatus()}}
   else if(m.op==='modelStatus'){save=false;kickOffscreenWarmup();await queryOffscreen('ping');result=getLocalModelStatus()}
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
   result=m.op==='ping'||m.op==='modelStatus'||m.op==='vaultStatus'||m.op==='vaultUnlock'||m.op==='vaultLock'||m.op==='vaultResetAll'||m.op==='vaultDeleteAccount'||m.op==='vaultSyncDelete'?result:(m.op==='wipe'?fresh():s)
   if(m.op==='wipe')save=false
  }else{
   switch(m.op){
    case 'ping':save=false;result={ready:true,site:site.key};break
    case 'config':save=false;kickOffscreenWarmup();await ensureVaultLoaded(site.key);result=config(s,site.key,chat);break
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
     let rows
     const sig=cacheSig(key,chat,s)
     const hit=detectCache.get(sig)
     if(hit&&hit.text===m.text){
      rows=hit.rows
     }else if(m.op==='preview'&&m.fast){
      rows=detect(m.text,s,chat)
      const spans=rows.map(({start,end,type,action,reason})=>[start,end,type,action,reason])
      result={spans,ready:true,fast:true,needsDeep:lastModelStatus.state==='ready',model:getLocalModelStatus()}
      save=false
      break
     }else{
      const budget=2500
      rows=lastModelStatus.state==='ready'?await detectWithOffscreen(m.text,s,chat,budget):detect(m.text,s,chat)
      detectCache.clear()
      detectCache.set(sig,{text:m.text,rows})
     }
     const spans=rows.map(({start,end,type,action,reason})=>[start,end,type,action,reason])
     if(m.op==='preview'){result={spans,ready:true,model:getLocalModelStatus()};save=false;break}
     if(s.live&&!m.liveScan&&JSON.stringify(spans.map(x=>x.slice(0,3)))!==JSON.stringify((m.spans||[]).map((x    )=>x.slice(0,3))))throw Error('Review changed')
     await ensureVaultLoaded(site.key)
     if(!s.entries.length&&getVaultStatus(site.key).unlocked){
      await pullVault(site.key,s,chat,true).catch(()=>{})
     }
     const labelCodes=await buildLabelCodes(rows)
     const out=applyDecisionsToText(s,chat,m.text,rows,labelCodes)
     const leakIssues=verifyNoCriticalLeak(out,rows)
     if(leakIssues.length)throw Error(leakIssues[0])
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
 if(m?.target==='pf-offscreen')return false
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