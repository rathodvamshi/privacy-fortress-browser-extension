const SYNC_API='http://localhost:8787'
const SESSION_KEY='pf_active_login'
const DIRTY_KEYS_KEY='pf_dirty_keys'
const PENDING_DEL_KEY='pf_pending_deletes'
const VAULT_TTL_MS=30*60*1000
const RECONNECT_MS=8000
const MAX_CONFLICT_RETRIES=3
type VaultSession={userId:string,accountHash:string,accountLabel:string,salt:string,key:CryptoKey,labelKey:CryptoKey,offline:boolean,expiresAt:number}
type PendingDel={userId:string,accountHash:string,ai:string,sessionHash?:string,wipeAll?:boolean}
type VaultEvent={type:'put'|'delete'|'wipe',ai:string,scope?:string,sessionHash?:string|null,rev?:number}
type StreamEntry={ctrl:AbortController,timer:any,connected:boolean,backoff:number,stopped:boolean}
let activeVault:VaultSession|null=null
let draining=false,reconnectTimer:any=null,offlineDirtyCount=0
let clientId=''
function getClientId(){
 if(!clientId){
  try{clientId='c_'+crypto.randomUUID().slice(0,12)}
  catch{clientId='c_'+Math.random().toString(36).slice(2,14)}
 }
 return clientId
}
const knownRevs=new Map<string,number>()
const lastGlobalSig=new Map<string,string>()
const activeStreams=new Map<string,StreamEntry>()
let vaultUpdateListener:((ai:string,ev:VaultEvent)=>void)|null=null
function setVaultUpdateListener(fn:(ai:string,ev:VaultEvent)=>void){vaultUpdateListener=fn}
function isStreamConnected(ai:string){return !!activeStreams.get(ai)?.connected}
function revKey(accountHash:string,ai:string,scope:string,sessionHash?:string){
 return accountHash+':'+ai+':'+scope+(sessionHash?':'+sessionHash:'')
}
function globalSig(g:{entries:Entry[],next:Record<string,number>,custom:string[]}){
 const labels=g.entries.map(e=>e.label+'='+e.value).join('\x01')
 const nextKeys=Object.keys(g.next).sort().map(k=>k+':'+g.next[k]).join(',')
 const custom=[...g.custom].sort().join('\x01')
 return g.entries.length+'|'+labels.length+'|'+labels+'|'+nextKeys+'|'+custom
}
function mergeEntryLists(target:Entry[],incoming:Entry[]|undefined):boolean{
 let changed=false
 const entryKey=(e:Entry)=>(e.id||e.type+'|'+norm(e.value||''))+'|'+(e.role||'')
 const byKey=new Map(target.map(e=>[entryKey(e),e]))
 const byLabel=new Map(target.map(e=>[e.label,e]))
 for(const e of incoming||[]){
  if(!e?.label)continue
  const ek=entryKey(e)
  // Same real-world entity already present — deduplicate so MongoDB never stores duplicates
  if(byKey.has(ek))continue
  if(!byLabel.has(e.label)){
   target.push(e);byKey.set(ek,e);byLabel.set(e.label,e);changed=true
   continue
  }
  // Legacy sequential collision (same label, different person): preserve both without dropping data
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
function mergeGlobalData(local:any,remote:any){
 const entries:Entry[]=[...(local?.entries||[])]
 mergeEntryLists(entries,remote?.entries)
 const next:Record<string,number>={...(local?.next||{})}
 if(remote?.next&&typeof remote.next==='object'){
  for(const [k,v] of Object.entries(remote.next)){
   if(typeof v==='number'&&v>(next[k]||0))next[k]=v
  }
 }
 const custom=[...new Set([...(local?.custom||[]),...(remote?.custom||[])])]
 return {entries,next,custom}
}
function mergeSessionData(local:any,remote:any){
 const entries:Entry[]=[...(local?.entries||[])]
 mergeEntryLists(entries,remote?.entries)
 const labels=[...new Set([...(local?.labels||[]),...(remote?.labels||[])])]
 const seen=new Set((local?.ignored||[]).map((i:any)=>i.chat+'\x01'+i.value))
 const ignored=[...(local?.ignored||[])]
 for(const i of remote?.ignored||[]){
  const k=i?.chat+'\x01'+i?.value
  if(i&&!seen.has(k)){seen.add(k);ignored.push(i)}
 }
 return {entries,labels,ignored}
}
async function readLocal<T>(k:string,fallback:T):Promise<T>{
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const r=await chrome.storage.local.get(k)
   return (r&&r[k]!==undefined)?r[k]:fallback
  }
 }catch{}
 return fallback
}
async function writeLocal(k:string,v:any){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.set({[k]:v})}catch{}
}
async function markDirtyKey(k:string){
 const list=await readLocal<string[]>(DIRTY_KEYS_KEY,[])
 if(!list.includes(k)){list.push(k);await writeLocal(DIRTY_KEYS_KEY,list)}
 offlineDirtyCount=list.length
 scheduleReconnect()
}
async function unmarkDirtyKey(k:string){
 const list=await readLocal<string[]>(DIRTY_KEYS_KEY,[])
 const next=list.filter(x=>x!==k)
 if(next.length!==list.length)await writeLocal(DIRTY_KEYS_KEY,next)
 offlineDirtyCount=next.length
}
async function unmarkDirtyPrefix(prefix:string){
 const list=await readLocal<string[]>(DIRTY_KEYS_KEY,[])
 const next=list.filter(x=>!x.startsWith(prefix))
 if(next.length!==list.length)await writeLocal(DIRTY_KEYS_KEY,next)
 offlineDirtyCount=next.length
}
async function queuePendingDelete(item:PendingDel){
 const list=await readLocal<PendingDel[]>(PENDING_DEL_KEY,[])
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
function parseBakKey(k:string){
 // pf_bak:<accountHash>:<ai>:<scope>[:<sessionHash>]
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
function ensureVaultStream(ai:string){
 const vs=activeVault
 if(!vs||typeof fetch!=='function'||typeof AbortController!=='function'||typeof TextDecoder!=='function')return
 const existing=activeStreams.get(ai)
 if(existing&&!existing.stopped)return
 const entry:StreamEntry={ctrl:new AbortController(),timer:null,connected:false,backoff:1000,stopped:false}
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
    let idx:number
    while((idx=buf.indexOf('\n\n'))!==-1){
     const frame=buf.slice(0,idx)
     buf=buf.slice(idx+2)
     for(const line of frame.split('\n')){
      if(!line.startsWith('data:'))continue
      const raw=line.slice(5).trim()
      if(!raw)continue
      try{
       const ev=JSON.parse(raw) as VaultEvent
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
  // 1. Replay pending deletes first so deleted chats never resurrect
  const dels=await readLocal<PendingDel[]>(PENDING_DEL_KEY,[])
  const remainingDels:PendingDel[]=[]
  let serverUp=true
  for(const d of dels){
   if(d.accountHash!==vs.accountHash){remainingDels.push(d);continue}
   if(!serverUp){remainingDels.push(d);continue}
   const res=await syncFetchRaw('/vault/delete',{userId:d.userId,ai:d.ai,accountHash:d.accountHash,sessionHash:d.sessionHash,wipeAll:!!d.wipeAll,clientId:getClientId()})
   if(!res.ok){serverUp=false;remainingDels.push(d)}
  }
  if(remainingDels.length!==dels.length)await writeLocal(PENDING_DEL_KEY,remainingDels)
  // 2. Upload queued encrypted backups with optimistic rev merge on 409
  const keys=await readLocal<string[]>(DIRTY_KEYS_KEY,[])
  const remainingKeys:string[]=[]
  for(const k of keys){
   const parsed=parseBakKey(k)
   if(!parsed)continue
   if(parsed.accountHash!==vs.accountHash){remainingKeys.push(k);continue}
   if(!serverUp){remainingKeys.push(k);continue}
   const blob=await bakGet(k)
   if(!blob?.ciphertext||!blob?.iv)continue
   let payload:any=null
   try{payload=await decryptPayload(vs.key,blob.iv,blob.ciphertext)}catch{}
   if(payload){
    const ok=await putWithMerge(vs,parsed.ai,parsed.scope as 'global'|'session',parsed.sessionHash,payload,k)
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
async function saveLoginMeta(accountLabel:string,expiresAt:number){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.set({[SESSION_KEY]:{accountLabel,expiresAt}})}catch{}
}
async function clearLoginMeta(){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.remove(SESSION_KEY)}catch{}
}
async function ensureVaultLoaded(ai:string){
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
function bakKey(accountHash:string,ai:string,scope:string,sessionHash?:string){
 return 'pf_bak:'+accountHash+':'+ai+':'+scope+(sessionHash?':'+sessionHash:'')
}
async function bakPut(k:string,blob:any){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.set({[k]:blob})}catch{}
}
async function bakGet(k:string){
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const r=await chrome.storage.local.get(k)
   return r?.[k]||null
  }
 }catch{}
 return null
}
async function bakDel(k:string){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.remove(k)}catch{}
}
async function bakWipePrefix(prefix:string){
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
  const dirty=new Set(await readLocal<string[]>(DIRTY_KEYS_KEY,[]))
  const all=await chrome.storage.local.get(null)
  const cutoff=Date.now()-VAULT_TTL_MS
  const stale:string[]=[]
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

function toB64(bytes:Uint8Array):string{
 let bin=''
 for(let i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i])
 return btoa(bin)
}
function fromB64(b64:string):Uint8Array{
 const bin=atob(b64)
 const out=new Uint8Array(bin.length)
 for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i)
 return out
}
async function sha256Hex(text:string):Promise<string>{
 const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
 return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('')
}
async function deriveVaultKey(passphrase:string,saltB64:string):Promise<CryptoKey>{
 const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(passphrase),'PBKDF2',false,['deriveKey'])
 return crypto.subtle.deriveKey(
  {name:'PBKDF2',salt:fromB64(saltB64),iterations:150000,hash:'SHA-256'},
  base,
  {name:'AES-GCM',length:256},
  false,
  ['encrypt','decrypt']
 )
}
async function encryptPayload(key:CryptoKey,data:any){
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const raw=new TextEncoder().encode(JSON.stringify(data))
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,raw)
 return {iv:toB64(iv),ciphertext:toB64(new Uint8Array(ct))}
}
async function decryptPayload(key:CryptoKey,ivB64:string,ctB64:string){
 const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(ivB64)},key,fromB64(ctB64))
 return JSON.parse(new TextDecoder().decode(pt))
}
async function syncFetchRaw(path:string,body:any):Promise<{status:number,ok:boolean,data:any}>{
 if(typeof fetch!=='function')return {status:0,ok:false,data:null}
 try{
  const res=await fetch(SYNC_API+path,{
   method:'POST',
   headers:{'content-type':'application/json'},
   body:JSON.stringify(body)
  })
  let data:any=null
  try{data=await res.json()}catch{}
  return {status:res.status,ok:res.ok,data}
 }catch{return {status:0,ok:false,data:null}}
}
async function syncFetch(path:string,body:any){
 const res=await syncFetchRaw(path,body)
 return res.ok?res.data:null
}
async function deriveLabelKey(secret:string,saltB64:string):Promise<CryptoKey>{
 const raw=new TextEncoder().encode('pf-label-key:'+secret+'|'+saltB64)
 const hash=await crypto.subtle.digest('SHA-256',raw)
 return crypto.subtle.importKey('raw',hash,{name:'HMAC',hash:'SHA-256'},false,['sign'])
}
async function buildLabelCodes(rows:any[]):Promise<Record<string,string>|undefined>{
 const lk=activeVault?.labelKey
 if(!lk||!rows?.length||typeof crypto==='undefined'||!crypto.subtle?.sign)return undefined
 const out:Record<string,string>={}
 for(const r of rows){
  const key=entryIdentity(r)+'|'+(r.relation||'')
  if(Object.prototype.hasOwnProperty.call(out,key))continue
  const sig=await crypto.subtle.sign('HMAC',lk,new TextEncoder().encode(key))
  const v=new DataView(sig).getUint32(0,false)
  out[key]=String((v%900000)+100000)
 }
 return out
}
async function unlockVault(ai:string,accountLabel:string,passphrase='',existingExpiry?:number){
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
const dirtyQueue=new Map<string,{ai:string,s:Scope,chat:string}>()
let dirtyTimer:any=null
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
function lockVault(ai:string){
 clearTimeout(dirtyTimer);dirtyTimer=null;dirtyQueue.clear()
 clearTimeout(reconnectTimer);reconnectTimer=null
 stopAllStreams()
 knownRevs.clear()
 lastGlobalSig.clear()
 activeVault=null
 clearLoginMeta()
 return {unlocked:false,ai,expiresAt:0}
}
function getVaultStatus(ai:string){
 return {unlocked:!!activeVault,ai,accountHash:activeVault?.accountHash||'',accountLabel:activeVault?.accountLabel||'',offline:!!activeVault?.offline,pendingWrites:dirtyQueue.size+offlineDirtyCount,expiresAt:activeVault?.expiresAt||0,liveSync:isStreamConnected(ai)}
}
async function putWithMerge(vs:VaultSession,ai:string,scope:'global'|'session',sessionHash:string|undefined,data:any,bKey:string):Promise<boolean>{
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
    // Prefer already-committed remote entries as canonical labels, then merge local entries in
    curData=scope==='global'?mergeGlobalData(remote,curData):mergeSessionData(remote,curData)
   }catch{
    // If remote cannot be decrypted, overwrite only after updating baseRev
   }
   continue
  }
  vs.offline=true
  await markDirtyKey(bKey)
  return false
 }
 return false
}
async function flushOne(ai:string,s:Scope,chat:string){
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
async function pushVault(ai:string,s:Scope,chat:string,immediate=false){
 if(!activeVault||!s.entries.length)return
 touchVaultExpiry()
 dirtyQueue.set(ai+'|'+chat,{ai,s:structuredClone(s),chat})
 if(immediate){await flushDirty();return}
 clearTimeout(dirtyTimer)
 dirtyTimer=setTimeout(()=>{flushDirty().catch(()=>{})},DIRTY_FLUSH_MS)
}
async function pullVault(ai:string,s:Scope,chat:string,force=false):Promise<boolean>{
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
async function purgeSessionByHash(ai:string,sessionHash:string,clientIdOverride?:string){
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
async function purgeGlobalVault(ai:string,clientIdOverride?:string){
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
async function deleteVaultSession(ai:string,chat:string,wipeAll=false){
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
