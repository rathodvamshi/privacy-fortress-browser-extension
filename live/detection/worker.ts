import {scan} from './engine.mjs'
import {review} from './review.mjs'
function hasSessionDetails(s:Scope,chat?:string){
 if(!s.entries.length||!chat)return false
 return (s.chats[chat]?.length||0)>0
}
function config(s:Scope,ai?:string,chat?:string){
 const {live,enabled,global,strictLabels,hint,showUnmasked}=s
 const vs=ai?getVaultStatus(ai):null
 const showTimer=!!(vs?.unlocked&&vs.expiresAt>Date.now()&&hasSessionDetails(s,chat))
 return {live,enabled,global,strictLabels,hint,showUnmasked:showUnmasked!==false,expiresAt:showTimer?vs.expiresAt:0,liveSync:!!vs?.liveSync}
}
function detect(text:string,s:Scope,chat:string){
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
function buildMap(s:Scope,chat:string){
 return s.enabled?Object.fromEntries(s.entries.filter(e=>s.global||(s.chats[chat]||[]).includes(e.label)).map(e=>[e.label,e.value])):{}
}
const queues=new Map()
const mapVersions=new Map<string,number>()
function bumpMapVersion(key:string){
 const v=(mapVersions.get(key)||0)+1
 mapVersions.set(key,v)
 return v
}
const detectCache=new Map<string,{text:string,rows:any[]}>()
function cacheSig(key:string,chat:string,s:Scope){
 return key+'|'+chat+'|'+s.custom.length+'|'+s.ignored.length+'|'+(s.chats[chat]?.length||0)+'|'+s.entries.length
}
function detectCached(key:string,text:string,s:Scope,chat:string){
 const sig=cacheSig(key,chat,s)
 const hit=detectCache.get(sig)
 if(hit&&hit.text===text)return hit.rows
 const rows=detect(text,s,chat)
 detectCache.clear()
 detectCache.set(sig,{text,rows})
 return rows
}
async function processMessage(m:any,sender:any){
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
  let result:any={},save=true,notify=false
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
