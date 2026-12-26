const SYNC_API='http://localhost:8787'
const SESSION_KEY='pf_active_login'
const VAULT_TTL_MS=30*60*1000
type VaultSession={userId:string,accountHash:string,accountLabel:string,salt:string,key:CryptoKey,offline:boolean,expiresAt:number}
let activeVault:VaultSession|null=null
async function saveLoginMeta(accountLabel:string,expiresAt:number){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.set({[SESSION_KEY]:{accountLabel,expiresAt}})}catch{}
}
async function clearLoginMeta(){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.remove(SESSION_KEY)}catch{}
}
async function ensureVaultLoaded(ai:string){
 if(activeVault)return activeVault
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const r=await chrome.storage.local.get(SESSION_KEY)
   const saved=r?.[SESSION_KEY]
   if(saved?.accountLabel){
    const expiresAt=typeof saved.expiresAt==='number'?saved.expiresAt:(Date.now()+VAULT_TTL_MS)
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
async function syncFetch(path:string,body:any){
 if(typeof fetch!=='function')return null
 try{
  const res=await fetch(SYNC_API+path,{
   method:'POST',
   headers:{'content-type':'application/json'},
   body:JSON.stringify(body)
  })
  if(!res.ok)return null
  return await res.json()
 }catch{return null}
}
async function unlockVault(ai:string,accountLabel:string,passphrase='',existingExpiry?:number){
 const clean=(accountLabel||'').trim().toLowerCase()
 if(!clean||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean))throw Error('Enter a valid email address')
 const userId='u_'+(await sha256Hex('pf-user:'+clean)).slice(0,24)
 const accountHash='a_'+(await sha256Hex('pf-acc:'+clean)).slice(0,24)
 const saltBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('pf-salt:'+clean))
 const salt=toB64(new Uint8Array(saltBytes).slice(0,16))
 const secret=passphrase&&passphrase.length>=4?passphrase:'pf-email-key:'+clean
 const key=await deriveVaultKey(secret,salt)
 let serverOk=false
 try{
  const h=await fetch(SYNC_API+'/health')
  serverOk=h.ok
 }catch{}
 const expiresAt=existingExpiry&&existingExpiry>Date.now()?existingExpiry:(Date.now()+VAULT_TTL_MS)
 activeVault={userId,accountHash,accountLabel:clean,salt,key,offline:!serverOk,expiresAt}
 await saveLoginMeta(clean,expiresAt)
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
function lockVault(ai:string){
 clearTimeout(dirtyTimer);dirtyTimer=null;dirtyQueue.clear()
 activeVault=null
 clearLoginMeta()
 return {unlocked:false,ai,expiresAt:0}
}
function getVaultStatus(ai:string){
 return {unlocked:!!activeVault,ai,accountHash:activeVault?.accountHash||'',accountLabel:activeVault?.accountLabel||'',offline:!!activeVault?.offline,pendingWrites:dirtyQueue.size,expiresAt:activeVault?.expiresAt||0}
}
async function flushOne(ai:string,s:Scope,chat:string){
 const vs=activeVault
 if(!vs||!s.entries.length)return
 const globalData={entries:s.entries,next:s.next,custom:s.custom}
 const gEnc=await encryptPayload(vs.key,globalData)
 const nowIso=new Date().toISOString()
 await bakPut(bakKey(vs.accountHash,ai,'global'),{...gEnc,salt:vs.salt,updatedAt:nowIso})
 const gRes=await syncFetch('/vault/put',{userId:vs.userId,ai,accountHash:vs.accountHash,scope:'global',salt:vs.salt,...gEnc})
 if(gRes?.ok)vs.offline=false
 const linked=s.chats[chat]||[]
 if(chat.startsWith('chat:')&&linked.length){
  const sessionHash='s_'+(await sha256Hex(vs.accountHash+':'+ai+':'+chat)).slice(0,24)
  const sessEntries=s.entries.filter(e=>linked.includes(e.label))
  const sEnc=await encryptPayload(vs.key,{entries:sessEntries,labels:linked,ignored:s.ignored.filter(i=>i.chat===chat)})
  await bakPut(bakKey(vs.accountHash,ai,'session',sessionHash),{...sEnc,salt:vs.salt,updatedAt:nowIso})
  const sRes=await syncFetch('/vault/put',{userId:vs.userId,ai,accountHash:vs.accountHash,scope:'session',sessionHash,salt:vs.salt,...sEnc})
  if(sRes?.ok)vs.offline=false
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
 if(!activeVault)return
 touchVaultExpiry()
 dirtyQueue.set(ai+'|'+chat,{ai,s:structuredClone(s),chat})
 if(immediate){await flushDirty();return}
 clearTimeout(dirtyTimer)
 dirtyTimer=setTimeout(()=>{flushDirty().catch(()=>{})},DIRTY_FLUSH_MS)
}
async function pullVault(ai:string,s:Scope,chat:string):Promise<boolean>{
 const vs=activeVault
 if(!vs)return false
 const sessionHash=chat.startsWith('chat:')?'s_'+(await sha256Hex(vs.accountHash+':'+ai+':'+chat)).slice(0,24):undefined
 const res=await syncFetch('/vault/get',{userId:vs.userId,ai,accountHash:vs.accountHash,sessionHash})
 vs.offline=!res?.ok
 const gBlob=res?.global||(await bakGet(bakKey(vs.accountHash,ai,'global')))
 const sBlob=res?.session||(sessionHash?await bakGet(bakKey(vs.accountHash,ai,'session',sessionHash)):null)
 let changed=false
 const mergeEntries=(list:Entry[])=>{
  const byLabel=new Map(s.entries.map(e=>[e.label,e]))
  for(const e of list||[]){
   if(e?.label&&!byLabel.has(e.label)){s.entries.push(e);byLabel.set(e.label,e);changed=true}
  }
 }
 if(gBlob?.ciphertext&&gBlob?.iv){
  try{
   const g=await decryptPayload(vs.key,gBlob.iv,gBlob.ciphertext)
   mergeEntries(g.entries)
   if(g.next&&typeof g.next==='object'){
    for(const [k,v] of Object.entries(g.next)){
     if(typeof v==='number'&&v>(s.next[k]||0)){s.next[k]=v;changed=true}
    }
   }
  }catch{}
 }
 if(sBlob?.ciphertext&&sBlob?.iv){
  try{
   const sd=await decryptPayload(vs.key,sBlob.iv,sBlob.ciphertext)
   mergeEntries(sd.entries)
   if(Array.isArray(sd.labels)&&sd.labels.length){
    s.chats[chat]=[...new Set([...(s.chats[chat]||[]),...sd.labels])]
    changed=true
   }
  }catch{}
 }
 return changed
}
async function deleteVaultSession(ai:string,chat:string,wipeAll=false){
 const vs=activeVault
 if(!vs)return
 if(wipeAll){
  for(const k of [...dirtyQueue.keys()])if(k.startsWith(ai+'|'))dirtyQueue.delete(k)
  await bakWipePrefix('pf_bak:'+vs.accountHash+':'+ai+':')
  await syncFetch('/vault/delete',{userId:vs.userId,ai,accountHash:vs.accountHash,wipeAll:true})
  return
 }
 if(!chat.startsWith('chat:'))return
 dirtyQueue.delete(ai+'|'+chat)
 const sessionHash='s_'+(await sha256Hex(vs.accountHash+':'+ai+':'+chat)).slice(0,24)
 await bakDel(bakKey(vs.accountHash,ai,'session',sessionHash))
 await syncFetch('/vault/delete',{userId:vs.userId,ai,accountHash:vs.accountHash,sessionHash})
}
async function deleteVaultAccount(){
 const vs=activeVault
 if(!vs)return {deleted:false,reason:'No active account'}
 clearTimeout(dirtyTimer);dirtyTimer=null;dirtyQueue.clear()
 await bakWipePrefix('pf_bak:'+vs.accountHash+':')
 const res=await syncFetch('/vault/delete-account',{userId:vs.userId,accountHash:vs.accountHash})
 activeVault=null
 clearLoginMeta()
 return {deleted:true,deletedCount:res?.deletedCount??0,offline:!res?.ok}
}