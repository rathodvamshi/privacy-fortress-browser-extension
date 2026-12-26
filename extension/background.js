                                                                                                    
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

import {scan} from './engine.mjs'
import {review} from './review.mjs'
function config(s      ){const {live,enabled,global,strictLabels,hint}=s;return {live,enabled,global,strictLabels,hint}}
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
   else if(m.op==='wipe'){await chrome.storage.session.remove(key);notify=true}
   else if(m.op==='clear'){forget(s,chat);notify=true}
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
   result=m.op==='ping'?result:(m.op==='wipe'?fresh():s)
   if(m.op==='wipe')save=false
  }else{
   switch(m.op){
    case 'ping':save=false;result={ready:true,site:site.key};break
    case 'config':save=false;result=config(s);break
    case 'promote':promote(s,m.from,chat);break
    case 'ignore':if(s.ignored.length>=500)throw Error('Limit');s.ignored.push({chat,value:m.value});break
    case 'undo':s.ignored=s.ignored.filter(i=>i.chat!==chat||i.value!==m.value);break
    case 'restore':{
     save=false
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
     result={output:protect(s,chat,m.text,rows),map:buildMap(s,chat)}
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
