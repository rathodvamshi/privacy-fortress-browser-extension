                                                                                                    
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

const SYNC_API='http://localhost:8787'
const SESSION_KEY='pf_active_login'
const VAULT_TTL_MS=30*60*1000
                                                                                                                                   
let activeVault                  =null
async function saveLoginMeta(accountLabel       ,expiresAt       ){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.set({[SESSION_KEY]:{accountLabel,expiresAt}})}catch{}
}
async function clearLoginMeta(){
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.remove(SESSION_KEY)}catch{}
}
async function ensureVaultLoaded(ai       ){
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
async function syncFetch(path       ,body    ){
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
async function unlockVault(ai       ,accountLabel       ,passphrase='',existingExpiry        ){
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
const dirtyQueue=new Map                                        ()
let dirtyTimer    =null
const DIRTY_FLUSH_MS=1500
function touchVaultExpiry(){
 if(!activeVault)return 0
 activeVault.expiresAt=Date.now()+VAULT_TTL_MS
 saveLoginMeta(activeVault.accountLabel,activeVault.expiresAt)
 return activeVault.expiresAt
}
function lockVault(ai       ){
 clearTimeout(dirtyTimer);dirtyTimer=null;dirtyQueue.clear()
 activeVault=null
 clearLoginMeta()
 return {unlocked:false,ai,expiresAt:0}
}
function getVaultStatus(ai       ){
 return {unlocked:!!activeVault,ai,accountHash:activeVault?.accountHash||'',accountLabel:activeVault?.accountLabel||'',offline:!!activeVault?.offline,pendingWrites:dirtyQueue.size,expiresAt:activeVault?.expiresAt||0}
}
async function flushOne(ai       ,s      ,chat       ){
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
async function pushVault(ai       ,s      ,chat       ,immediate=false){
 if(!activeVault)return
 touchVaultExpiry()
 dirtyQueue.set(ai+'|'+chat,{ai,s:structuredClone(s),chat})
 if(immediate){await flushDirty();return}
 clearTimeout(dirtyTimer)
 dirtyTimer=setTimeout(()=>{flushDirty().catch(()=>{})},DIRTY_FLUSH_MS)
}
async function pullVault(ai       ,s      ,chat       )                 {
 const vs=activeVault
 if(!vs)return false
 const sessionHash=chat.startsWith('chat:')?'s_'+(await sha256Hex(vs.accountHash+':'+ai+':'+chat)).slice(0,24):undefined
 const res=await syncFetch('/vault/get',{userId:vs.userId,ai,accountHash:vs.accountHash,sessionHash})
 vs.offline=!res?.ok
 const gBlob=res?.global||(await bakGet(bakKey(vs.accountHash,ai,'global')))
 const sBlob=res?.session||(sessionHash?await bakGet(bakKey(vs.accountHash,ai,'session',sessionHash)):null)
 let changed=false
 const mergeEntries=(list        )=>{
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
async function deleteVaultSession(ai       ,chat       ,wipeAll=false){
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
import {scan} from './engine.mjs'
import {review} from './review.mjs'
function config(s      ,ai        ){
 const {live,enabled,global,strictLabels,hint,showUnmasked}=s
 const vs=ai?getVaultStatus(ai):null
 return {live,enabled,global,strictLabels,hint,showUnmasked:showUnmasked!==false,expiresAt:vs?.expiresAt||0}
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
 const admin=sender.url===chrome.runtime.getURL('popup.html')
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
   else if(m.op==='vaultStatus'){save=false;await ensureVaultLoaded(site.key);result=getVaultStatus(site.key)}
   else if(m.op==='vaultUnlock'){
    save=false
    const prevAccount=getVaultStatus(site.key).accountHash||''
    result=await unlockVault(site.key,m.account||'',m.password||'')
    const switched=!!(prevAccount&&prevAccount!==result.accountHash)
    const targetState=switched?fresh():s
    if(switched){await chrome.storage.session.set({[key]:targetState});detectCache.clear();notify=true}
    const pulled=await pullVault(site.key,targetState,chat)
    if(pulled){await chrome.storage.session.set({[key]:targetState});notify=true}
    if(targetState.entries.length)await pushVault(site.key,targetState,chat,true).catch(()=>{})
    result={...result,entries:targetState.entries.length,switched}
   }
   else if(m.op==='vaultLock'){save=false;result=lockVault(site.key)}
   else if(m.op==='vaultDeleteAccount'){
    save=false
    result=await deleteVaultAccount()
    for(const st of sites)await chrome.storage.session.remove('fortress:'+st.key)
    detectCache.clear()
    notify=true
   }
   else if(m.op==='wipe'){await chrome.storage.session.remove(key);deleteVaultSession(site.key,chat,true).catch(()=>{});notify=true}
   else if(m.op==='clear'){forget(s,chat);deleteVaultSession(site.key,chat,false).catch(()=>{});notify=true}
   else if(m.op==='remove'){
    s.entries=s.entries.filter(e=>e.label!==m.label)
    for(const k of Object.keys(s.chats))s.chats[k]=s.chats[k].filter(x=>x!==m.label)
   }
   else if(m.op==='setting'&&Object.hasOwn(config(s),m.field))s[m.field]=!!m.value
   else if(m.op==='custom'&&m.value?.trim()&&m.value.length<=200&&s.custom.length<100&&!s.custom.includes(m.value))s.custom.push(m.value)
   else if(m.op==='uncustom')s.custom=s.custom.filter(v=>v!==m.value)
   else if(m.op==='allow'&&m.value?.trim()&&m.value.length<=200)s.ignored.push({chat:'',value:m.value})
   else if(m.op==='undo')s.ignored=s.ignored.filter(i=>i.chat!==m.scope||i.value!==m.value)
   else save=false
   notify=notify||save
   result=m.op==='ping'||m.op==='vaultStatus'||m.op==='vaultUnlock'||m.op==='vaultLock'||m.op==='vaultDeleteAccount'?result:(m.op==='wipe'?fresh():s)
   if(m.op==='wipe')save=false
  }else{
   switch(m.op){
    case 'ping':save=false;result={ready:true,site:site.key};break
    case 'config':save=false;await ensureVaultLoaded(site.key);result=config(s,site.key);break
    case 'promote':promote(s,m.from,chat);break
    case 'ignore':if(s.ignored.length>=500)throw Error('Limit');s.ignored.push({chat,value:m.value});break
    case 'undo':s.ignored=s.ignored.filter(i=>i.chat!==chat||i.value!==m.value);break
    case 'restore':{
     save=false
     const missingSession=chat.startsWith('chat:')&&!(s.chats[chat]?.length)
     if((!s.entries.length||missingSession)&&getVaultStatus(site.key).unlocked){
      if(await pullVault(site.key,s,chat))await chrome.storage.session.set({[key]:s})
     }
     const value=s.enabled?restore(s,chat,m.text):m.text
     result=m.withMap?{value,map:buildMap(s,chat)}:{value}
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
     const out=protect(s,chat,m.text,rows)
     const expiresAt=getVaultStatus(site.key).unlocked?touchVaultExpiry():0
     result={output:out,map:buildMap(s,chat),expiresAt}
     if(getVaultStatus(site.key).unlocked)pushVault(site.key,s,chat).catch(()=>{})
     break
    }
    default:throw Error('Invalid command')
   }
  }
  if(save){detectCache.clear();await chrome.storage.session.set({[key]:s})}
  if(m.op==='wipe'||m.op==='clear')detectCache.clear()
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
