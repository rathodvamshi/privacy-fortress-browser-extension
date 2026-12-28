import {Conversation} from './session.mjs'
const memory=new Conversation()
import {ownerView} from './references.mjs'
import {linkChoices,linkPerson} from './people.mjs'
import {review} from './review.mjs'
let strict=false
const $=id=>document.getElementById(id), draft=$('draft')
const samples=['',"My name is Vamshi. My friend Rahul lives in Hyderabad. Write a short birthday wish for Rahul in Telugu. My email is demo@example.com.","My account number is 123456789012. My IFSC is SBIN0001234. Which bank is this?","my frd name is rahul. he stays in hyd. write him a msg.","My name is Kiran. Calculate the distance from Hyderabad to Warangal.","my insta account was rathod. my insta account name was rathod.","My name is Priya Sharma. I live in Hyderabad. Find colleges in Hyderabad.","My student ID is CS-2026-17. Write a request to my teacher Ravi.","My email is demo@example.com. Which email provider is this?","My account was managed by Rahul, my friend. My handle is @demo_27.","मेरे भाई का नाम अर्जुन है। मेरा घर जयपुर में है।","నా స్నేహితుడి పేరు రవి. నా ఊరు విజయవాడ.","Ravi ko birthday message likho. My email is demo@example.com.","The name on my library card reads Zareen Ali. Draft a renewal request.","My insta account was looked after by my cousin Devika.","My flat is in Pune, but I need a two-day itinerary for Kochi.","Naa classmate peru Charan, vaadi insta id chiru_47.","The OTP I just received is 000321. Write a support message without the code."]
samples.push("My friend Rahul met my brother Rahul. Rahul sent the message. My brother Rahul replied.")
samples.push("My friend Riya met my cousin Mira. Her email is demo@example.org. The latter lives in Pune.")
let rows=[],manual=[],show=false,plan,version=0
function node(tag,value){let el=document.createElement(tag);el.textContent=value;return el}
const extension=location.protocol==='chrome-extension:'
let idleUntil=0
function reset(){
 version++;plan=null;$('copyLabel').textContent='Copy protected';$('copy').disabled=true;$('result').replaceChildren();$('rows').replaceChildren()
 for(const id of ['summary','notice','count'])$(id).textContent=''
 $('empty').hidden=true
}
function display(){
 reset()
 try{
  const p=review(draft.value,rows,strict)
  rows.forEach((r,i)=>{
   const {plain,value,action}=p.parts[i],mark=node('mark',value)
   mark.className=action;$('result').append(plain,mark)
   const tr=node('tr','')
   function cell(label,el){let td=node('td','');td.dataset.label=label;td.append(el);tr.append(td)}
   const focus=node('button',r.locked?'Hidden':show?r.value:'••••••')
   focus.title='Select in original'
   focus.onclick=()=>{draft.focus();draft.setSelectionRange(r.start,r.end);mark.scrollIntoView({block:'nearest'})}
   cell('Original',focus)
   const types=['PERSON','USERNAME','CITY','ORG','AREA','PRIVATE']
   if(!r.locked&&types.includes(r.type)){
    const type=node('select','')
    type.ariaLabel='Type for detail '+(i+1)
    for(const t of types)type.add(new Option(t,t))
    type.value=r.type
    type.onchange=()=>{
     manual=manual.filter(x=>x.start!==r.start||x.end!==r.end)
     manual.push({start:r.start,end:r.end,type:type.value})
     analyze()
    }
    cell('Type',type)
   }else cell('Type',r.type)
   const links=linkChoices(rows,r)
   if(links.length>1){
    const select=node('select','')
    select.ariaLabel='Person label for detail '+(i+1)
    for(const [id,title] of links)select.add(new Option(title,id))
    select.value=r.label
    select.onchange=()=>{linkPerson(rows,r,select.value,draft.value+[...memory.saved.keys()].join(""));display();$('rows').children[i]?.querySelector('[aria-label^="Person label"]')?.focus()}
    cell('Outgoing',select)
   }else{
    const out=node('code',value)
    out.className=action==='mask'||action==='keep'?action:'partial'
    cell('Outgoing',out)
   }
   const reason=r.why+' · '+r.certainty,ref=ownerView(r)
   if(ref){
    const info=node('div',reason+' · '+ref.description)
    const pick=node('select','')
    pick.ariaLabel='Local owner for detail '+(i+1)
    pick.add(new Option('Review only · auto',''))
    for(const label of ref.options)pick.add(new Option(label,label))
    pick.value=ref.options.includes(r.chosenOwner)?r.chosenOwner:''
    pick.onchange=()=>{r.chosenOwner=pick.value;display();$('rows').children[i]?.querySelector('[aria-label^="Local owner"]')?.focus()}
    info.append(document.createElement('br'),pick)
    cell('Reason',info)
   }else cell('Reason',reason)
   const choice=node('select','');choice.className='action';choice.ariaLabel='Action for detail '+(i+1)
   const options=r.locked?{mask:'Locked'}:{mask:'Mask',keep:'Keep'}
   if(!r.variant&&r.type==='IFSC')options.bank='Bank only'
   if(!r.variant&&r.type==='EMAIL'&&r.value.includes('@')&&!/\s/.test(r.value))options.domain='Domain only'
   for(const [v,label] of Object.entries(options))choice.add(new Option(label,v))
   choice.value=action;choice.disabled=strict||!!r.locked
   choice.onchange=()=>{r.action=choice.value;display();$('rows').querySelectorAll('.action')[i]?.focus()}
   cell('Action',choice);$('rows').append(tr)
  })
  $('result').append(p.tail)
  $('summary').textContent=[p.counts.mask+' masked',p.counts.keep&&p.counts.keep+' kept',p.counts.partial&&p.counts.partial+' partial'].filter(Boolean).join(' · ')
  $('notice').classList.toggle('blocked',!!p.issues.length)
  $('reveal').disabled=!rows.some(r=>!r.locked)
  $('count').textContent=rows.length;$('empty').hidden=!!rows.length
  const warnings=[...p.issues,...p.warnings]

  if(rows.some(r=>r.type==='IFSC'&&r.action==='mask'))warnings.push('For bank lookup choose Bank only. Branch lookup needs the complete IFSC.')
  $('notice').textContent=warnings.join(' ')
  if(p.issues.length){
   $('result').textContent='Copy blocked. Review the original text and mask any remaining sensitive details.'
   $('copyLabel').textContent='Blocked'
  }
  if(p.eligible){plan=p;$('copy').disabled=false}
 }catch(e){reset();$('notice').textContent=e.message}
}
function analyze(){
 reset();$('chars').textContent=draft.value.length+' characters'
 rows=[];try{rows=memory.preview(draft.value,manual);display()}catch(e){$('notice').textContent=e.message}
}
function change(){idleUntil=draft.value?Date.now()+1800000:0;manual=[];show=false;$('reveal').textContent='Show values';analyze()}
draft.oninput=()=>{if(!expired())change()}
draft.addEventListener('drop',event=>{
 if(event.dataTransfer?.files.length){event.preventDefault();$('notice').textContent='This editor accepts plain text only.'}
})
$('clear').onclick=()=>{draft.value='';change();draft.focus()}
$('examples').onchange=e=>{if(e.target.selectedIndex){draft.value=samples[e.target.selectedIndex];change();e.target.selectedIndex=0}}
$('mask').onclick=()=>{
 const start=draft.selectionStart,end=draft.selectionEnd
 if(start===end){$('notice').textContent='Select text in the original prompt first.';return}
 manual.push({start,end});analyze()
}
$('reveal').onclick=()=>{show=!show;$('reveal').textContent=show?'Hide values':'Show values'
 document.querySelectorAll('td button').forEach((el,i)=>{if(!rows[i].locked)el.textContent=show?rows[i].value:'••••••'})}
$('copy').onclick=async()=>{
 if(expired()||!plan)return
 const v=version
 if($('notice').textContent&&!await askConfirm('Confirm copy',$('notice').textContent+' Copy this reviewed draft?'))return
 if(expired()||version!==v||!plan)return
 try{
  const output=plan.release(draft.value,strict)
  await navigator.clipboard.writeText(output);if(v===version)$('copyLabel').textContent='Copied!'}
 catch(e){if(v===version){analyze();$('notice').textContent+=' Copy failed. Check the current preview and browser permissions.'}}
}
function endSession(){
 memory.clear();rows=[];draft.value='';change()
}
function expired(){
 if(!memory.expire()&&(!idleUntil||Date.now()<idleUntil))return false
 endSession();$('notice').textContent='Session expired. Local labels and draft cleared.'
 return true
}
setInterval(expired,10000)
window.addEventListener('pagehide',endSession)
document.addEventListener('visibilitychange',expired)
draft.value=extension?'':'My name is Asha. I live in Hyderabad. Write a short cover letter for a design internship. My email is asha@example.org.'
change()
const AI_NAMES={chatgpt:'ChatGPT',claude:'Claude',gemini:'Gemini',perplexity:'Perplexity',copilot:'Copilot'}
const AI_ICONS={
 test:'<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M9 3h6m-5 0v5.5L5.2 17a2.4 2.4 0 0 0 2.1 3.6h9.4a2.4 2.4 0 0 0 2.1-3.6L14 8.5V3"/>',
 chatgpt:'<path fill="currentColor" d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 4.98 4.18a5.98 5.98 0 0 0-4 2.9 6.05 6.05 0 0 0 .74 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.52 2.9A5.98 5.98 0 0 0 13.26 24a6.06 6.06 0 0 0 5.77-4.21 5.99 5.99 0 0 0 4-2.9 6.06 6.06 0 0 0-.75-7.07zm-9.02 12.61a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.8.8 0 0 0 .39-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.05v5.58a4.5 4.5 0 0 1-4.49 4.5zm-9.66-4.13a4.47 4.47 0 0 1-.54-3.01l.14.08 4.78 2.76a.77.77 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.06L9.74 19.95a4.5 4.5 0 0 1-6.14-1.65zM2.34 7.9a4.48 4.48 0 0 1 2.37-1.97V11.6a.77.77 0 0 0 .39.68l5.81 3.35-2.02 1.17a.08.08 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.34 7.9zm16.6 3.86L13.1 8.36l2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.49 4.49 0 0 1-.68 8.1v-5.68a.79.79 0 0 0-.4-.67zm2.01-3.02l-.14-.09-4.77-2.78a.78.78 0 0 0-.79 0L9.41 9.23V6.9a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.68 4.66zM8.31 12.86l-2.02-1.16a.08.08 0 0 1-.04-.06V6.07a4.5 4.5 0 0 1 7.38-3.45l-.14.08L8.7 5.46a.8.8 0 0 0-.39.68zm1.1-2.36l2.6-1.5 2.6 1.5v3l-2.6 1.5-2.6-1.5z"/>',
 claude:'<path fill="currentColor" d="M13.6 2.2l-.6 6.7 5.4-4-2.1 6.4 6.5.2-5.8 3.4 4.5 4.9-6.6-1.5.8 6.7-3.9-5.5-3.9 5.5.8-6.7-6.6 1.5 4.5-4.9-5.8-3.4 6.5-.2L5.6 4.9l5.4 4-.6-6.7h3.2z"/>',
 gemini:'<path fill="currentColor" d="M12 2c.5 5.4 4.6 9.5 10 10-5.4.5-9.5 4.6-10 10-.5-5.4-4.6-9.5-10-10 5.4-.5 9.5-4.6 10-10z"/>',
 perplexity:'<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 2.5v19M5.5 7.5L12 12l6.5-4.5M5.5 16.5L12 12l6.5 4.5M7 4l5 3.5L17 4M5.5 7.5v9M18.5 7.5v9"/>',
 copilot:'<path fill="currentColor" d="M17.8 5.2c-1.5-1.1-3.6-1.2-5.8-1.2S7.7 4.1 6.2 5.2C4.5 6.4 3.4 8.5 2.9 11.4c-.3 1.7-.1 3.3.8 4.4.8 1 2.1 1.6 3.7 1.8.6.1 1.2.1 1.7-.1.9-.3 1.4-1.1 1.7-2l1.2-3.5h0l1.2 3.5c.3.9.8 1.7 1.7 2 .5.2 1.1.2 1.7.1 1.6-.2 2.9-.8 3.7-1.8.9-1.1 1.1-2.7.8-4.4-.5-2.9-1.6-5-3.3-6.2zM8.3 14.3c-.7.1-1.3-.3-1.4-1-.1-.7.3-1.3 1-1.4.7-.1 1.3.3 1.4 1 .1.7-.3 1.3-1 1.4zm7.4 0c-.7-.1-1.1-.7-1-1.4.1-.7.7-1.1 1.4-1 .7.1 1.1.7 1 1.4-.1.7-.7 1.1-1.4 1z"/>'
}
function makeAiIcon(key){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','ai-ico')
 svg.setAttribute('aria-hidden','true')
 svg.innerHTML=AI_ICONS[key]||AI_ICONS.test
 return svg
}
async function sha256HexLocal(text){
 const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
 return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('')
}
let selectedAi='test',aiItems=[]
try{const savedTab=sessionStorage.getItem('pf_dash_tab');if(savedTab)selectedAi=savedTab}catch{}
function moveAiSlider(el,chip){
 const slider=$('aiSlider')
 if(!slider||!chip)return
 slider.style.opacity='1'
 slider.style.width=chip.offsetWidth+'px'
 slider.style.transform=`translateX(${chip.offsetLeft}px)`
 // Only scroll if the selected pill is actually clipped outside the strip
 const left=chip.offsetLeft,right=left+chip.offsetWidth
 if(left<el.scrollLeft||right>el.scrollLeft+el.clientWidth){
  chip.scrollIntoView?.({behavior:'smooth',inline:'center',block:'nearest'})
 }
}
function b64ToBytes(b64){
 const bin=atob(b64),out=new Uint8Array(bin.length)
 for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i)
 return out
}
function bytesToB64(bytes){
 let bin=''
 for(let i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i])
 return btoa(bin)
}
async function encryptDashBlob(key,data){
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const raw=new TextEncoder().encode(JSON.stringify(data))
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,raw)
 return {iv:bytesToB64(iv),ciphertext:bytesToB64(new Uint8Array(ct))}
}
async function deriveDashKey(email){
 const clean=(email||'').trim().toLowerCase()
 const saltBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('pf-salt:'+clean))
 const salt=bytesToB64(new Uint8Array(saltBytes).slice(0,16))
 const base=await crypto.subtle.importKey('raw',new TextEncoder().encode('pf-email-key:'+clean),'PBKDF2',false,['deriveKey'])
 return crypto.subtle.deriveKey(
  {name:'PBKDF2',salt:b64ToBytes(salt),iterations:150000,hash:'SHA-256'},
  base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']
 )
}
async function decryptDashBlob(key,blob){
 if(!blob?.iv||!blob?.ciphertext)return null
 const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64ToBytes(blob.iv)},key,b64ToBytes(blob.ciphertext))
 return JSON.parse(new TextDecoder().decode(pt))
}
function ttlLabel(expiresAt){
 if(!expiresAt)return 'Active'
 const ms=Date.parse(expiresAt)-Date.now()
 if(ms<=0)return 'Expiring'
 const s=Math.ceil(ms/1000),m=Math.floor(s/60),r=s%60
 return `${m}m ${String(r).padStart(2,'0')}s left`
}
function askConfirm(title,message){
 return new Promise(resolve=>{
  const back=document.createElement('div');back.className='pf-modal-backdrop'
  const card=document.createElement('div');card.className='pf-modal';card.setAttribute('role','dialog');card.setAttribute('aria-modal','true')
  const h=document.createElement('h4');h.textContent=title
  const p=document.createElement('p');p.textContent=message
  const acts=document.createElement('div');acts.className='pf-modal-actions'
  const no=document.createElement('button');no.type='button';no.className='pf-modal-cancel';no.textContent='Cancel'
  const yes=document.createElement('button');yes.type='button';yes.className='pf-modal-yes';yes.textContent='Confirm'
  const done=val=>{
   document.removeEventListener('keydown',onKey)
   back.remove()
   resolve(val)
  }
  const onKey=e=>{if(e.key==='Escape')done(false)}
  no.onclick=()=>done(false)
  yes.onclick=()=>done(true)
  back.onclick=e=>{if(e.target===back)done(false)}
  document.addEventListener('keydown',onKey)
  acts.append(no,yes);card.append(h,p,acts);back.append(card);document.body.append(back)
  yes.focus()
 })
}
function makeInlineConfirm(label,onConfirm,btnClass='vm-del',title='Confirm delete?',message='This action cannot be undone.'){
 const btn=document.createElement('button');btn.type='button';btn.className=btnClass;btn.textContent=label
 btn.onclick=async()=>{if(await askConfirm(title,message))onConfirm()}
 return btn
}
function makeRefreshIcon(){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none')
 svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','2.1')
 svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round')
 svg.setAttribute('aria-hidden','true')
 svg.innerHTML='<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>'
 return svg
}
function makeSkel(w,h=12,r=6){
 const el=document.createElement('div');el.className='skel'
 el.style.width=w;el.style.height=h+'px';el.style.borderRadius=r+'px'
 return el
}
function makeDetailSkeleton(rowCount=4){
 const wrap=document.createElement('div');wrap.className='skel-rows'
 for(let i=0;i<rowCount;i++){
  const tr=document.createElement('div');tr.className='skel-tr'
  tr.append(makeSkel(i%2?'58%':'72%',13),makeSkel('62%',12),makeSkel('74%',20,6),makeSkel('58px',26,999))
  wrap.append(tr)
 }
 return wrap
}
function makeVaultSkeleton(){
 const split=document.createElement('div');split.className='vm-split'
 const sb=document.createElement('aside');sb.className='vm-sidebar'
 for(let i=0;i<4;i++){
  const r=document.createElement('div');r.className='skel-side-row'
  r.append(makeSkel('15px',15,5),makeSkel(i===0?'46%':'62%',12))
  sb.append(r)
 }
 const det=document.createElement('div');det.className='vm-detail'
 const sec=document.createElement('div');sec.className='vm-section'
 const hd=document.createElement('div');hd.className='vm-section-head'
 hd.append(makeSkel('140px',15),makeSkel('180px',28,999))
 sec.append(hd,makeDetailSkeleton(4))
 det.append(sec);split.append(sb,det)
 return split
}
let revealVaultValues=false,vaultTicket=0,renderedVaultAi='',selectedVaultItem='global',detailTicket=0
try{const savedItem=sessionStorage.getItem('pf_dash_item');if(savedItem)selectedVaultItem=savedItem}catch{}
const VAULT_CACHE_MAX=15
const vaultItemCache=new Map() // LRU key: `${ai}:${id}:${rev}` -> decrypted RAM object
function cacheGetVaultItem(k){
 if(!vaultItemCache.has(k))return null
 const v=vaultItemCache.get(k)
 vaultItemCache.delete(k)
 vaultItemCache.set(k,v) // refresh recency
 return v
}
function cacheSetVaultItem(k,v){
 if(vaultItemCache.has(k))vaultItemCache.delete(k)
 vaultItemCache.set(k,v)
 while(vaultItemCache.size>VAULT_CACHE_MAX){
  const oldest=vaultItemCache.keys().next().value
  vaultItemCache.delete(oldest)
 }
}
function clearVaultCacheForAi(ai){
 for(const k of [...vaultItemCache.keys()])if(k.startsWith(ai+':'))vaultItemCache.delete(k)
}
const dashClientId='dash_'+Math.random().toString(36).slice(2,10)
let dashStreamCtrl=null,dashStreamAi=''
function stopDashStream(){
 if(dashStreamCtrl){try{dashStreamCtrl.abort()}catch{};dashStreamCtrl=null}
 dashStreamAi=''
}
function connectDashStream(ai,userId,accountHash,item){
 if(!ai||!userId||!accountHash||typeof fetch!=='function'||typeof AbortController!=='function')return
 if(dashStreamAi===ai&&dashStreamCtrl)return
 stopDashStream()
 dashStreamAi=ai
 const ctrl=new AbortController()
 dashStreamCtrl=ctrl
 const url=`http://localhost:8787/vault/stream?userId=${encodeURIComponent(userId)}&accountHash=${encodeURIComponent(accountHash)}&ai=${encodeURIComponent(ai)}&clientId=${encodeURIComponent(dashClientId)}`
 ;(async()=>{
  try{
   const res=await fetch(url,{method:'GET',headers:{accept:'text/event-stream'},signal:ctrl.signal})
   if(!res.ok||!res.body)return
   const reader=res.body.getReader()
   const dec=new TextDecoder()
   let buf=''
   while(!ctrl.signal.aborted){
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
       if(ev.type==='wipe'||ev.type==='delete'||ev.type==='put'){
        clearVaultCacheForAi(ai)
        if(renderedVaultAi===ai&&selectedAi===ai)loadAndRenderAiVault(ai,item,true)
       }
      }catch{}
     }
    }
   }
  }catch{}
  if(dashStreamCtrl===ctrl){dashStreamCtrl=null;dashStreamAi=''}
 })()
}
function makeGlobeIcon(){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','vm-side-ico')
 svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor')
 svg.setAttribute('stroke-width','1.9');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round')
 svg.innerHTML='<circle cx="12" cy="12" r="9"/><path d="M3.5 9h17M3.5 15h17M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'
 return svg
}
function makeChatIcon(){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','vm-side-ico')
 svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor')
 svg.setAttribute('stroke-width','1.9');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round')
 svg.innerHTML='<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'
 return svg
}
function shortTtl(expiresAt){
 if(!expiresAt)return 'RAM'
 const ms=Date.parse(expiresAt)-Date.now()
 if(ms<=0)return 'exp'
 const m=Math.ceil(ms/60000)
 return m+'m'
}
async function loadAndRenderAiVault(ai,item,isRefresh=false){
 const info=$('aiInfo')
 if(!info)return
 const ticket=++vaultTicket
 const isSameAi=renderedVaultAi===ai
 if(!isSameAi){
  let savedItem='global'
  try{if(sessionStorage.getItem('pf_dash_tab')===ai)savedItem=sessionStorage.getItem('pf_dash_item')||'global'}catch{}
  selectedVaultItem=savedItem
 }
 const keepMounted=isRefresh&&isSameAi&&info.children.length>1
 const prevFilter=keepMounted?(info.querySelector('.vm-search')?.value||''):''
 const refreshStart=Date.now()
 if(keepMounted){
  info.classList.add('refreshing')
  const rb=info.querySelector('.ai-refresh-btn')
  if(rb){
   rb.disabled=true;rb.classList.remove('done');rb.classList.add('spinning')
   const lbl=rb.querySelector('span');if(lbl)lbl.textContent='Syncing…'
  }
 }else{
  info.classList.remove('refreshing')
  info.replaceChildren()
  const head=document.createElement('div');head.className='ai-info-head'
  const title=document.createElement('div');title.className='ai-info-title'
  const dot=document.createElement('span');dot.className='ai-info-dot'
  title.append(dot,document.createTextNode(item.name))
  const actions=document.createElement('div');actions.className='ai-head-actions'
  const badge=document.createElement('span');badge.className='ai-info-badge';badge.textContent='AES-256-GCM · RAM only'
  actions.append(badge);head.append(title,actions)
  info.append(head,makeVaultSkeleton())
  info.hidden=false
 }

 const email=signedEmail||''
 let userId='',accountHash='',online=false,dashKey=null
 let hasGlobal=false,globalRev=0,sessions=[]
 if(isRefresh)clearVaultCacheForAi(ai)
 if(email){
  userId='u_'+(await sha256HexLocal('pf-user:'+email)).slice(0,24)
  accountHash='a_'+(await sha256HexLocal('pf-acc:'+email)).slice(0,24)
  try{
   const res=await fetch('http://localhost:8787/vault/index',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({userId,ai,accountHash})
   })
   if(res.ok){
    online=true
    const idx=await res.json()
    hasGlobal=!!idx.hasGlobal
    globalRev=idx.globalRev||0
    sessions=(idx.sessions||[])
     .map(s=>({id:s.sessionHash,sessionHash:s.sessionHash,expiresAt:s.expiresAt,updatedAt:s.updatedAt,rev:s.rev||1,local:false}))
     .sort((a,b)=>(Date.parse(b.updatedAt||0)||0)-(Date.parse(a.updatedAt||0)||0))
   }
  }catch{}
 }
 // Local-only fallback when offline
 let localState=null
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.session){
   const r=await chrome.storage.session.get('fortress:'+ai)
   localState=r?.['fortress:'+ai]||null
   if(localState?.entries?.length)hasGlobal=true
   if(!online&&localState?.chats){
    for(const chatId of Object.keys(localState.chats)){
     sessions.push({id:chatId,chatId,sessionHash:null,expiresAt:null,updatedAt:null,rev:1,local:true})
    }
   }
  }
 }catch{}
 if(ticket!==vaultTicket)return
 if(keepMounted){
  const wait=Math.max(0,360-(Date.now()-refreshStart))
  if(wait>0)await new Promise(r=>setTimeout(r,wait))
  if(ticket!==vaultTicket)return
 }
 info.classList.remove('refreshing')
 renderedVaultAi=ai
 if(selectedVaultItem!=='global'&&!sessions.some(s=>s.id===selectedVaultItem))selectedVaultItem='global'

 const head=document.createElement('div');head.className='ai-info-head'
 const title=document.createElement('div');title.className='ai-info-title'
 const dot=document.createElement('span');dot.className='ai-info-dot'
 title.append(dot,document.createTextNode(item.name))
 const actions=document.createElement('div');actions.className='ai-head-actions'
 const badge=document.createElement('span');badge.className='ai-info-badge';badge.textContent='AES-256-GCM · RAM only'
 const refreshBtn=document.createElement('button');refreshBtn.type='button';refreshBtn.className='ai-btn ai-refresh-btn'
 const refreshLbl=document.createElement('span');refreshLbl.textContent=keepMounted?'Updated':'Refresh'
 refreshBtn.append(makeRefreshIcon(),refreshLbl)
 if(keepMounted){
  refreshBtn.classList.add('done')
  setTimeout(()=>{if(ticket===vaultTicket){refreshBtn.classList.remove('done');refreshLbl.textContent='Refresh'}},1200)
 }
 refreshBtn.onclick=()=>loadAndRenderAiVault(ai,item,true)
 const AI_URLS={chatgpt:'https://chatgpt.com/',claude:'https://claude.ai/',gemini:'https://gemini.google.com/',perplexity:'https://www.perplexity.ai/',copilot:'https://copilot.microsoft.com/'}
 const wipeControl=makeInlineConfirm('Wipe vault',async()=>{
  info.classList.add('refreshing')
  clearVaultCacheForAi(ai)
  try{
   if(typeof chrome!=='undefined'&&chrome.runtime?.sendMessage){
    await chrome.runtime.sendMessage({op:'wipe',url:AI_URLS[ai]||'https://chatgpt.com/',chat:'pending:wipe'})
   }else if(userId&&accountHash){
    await fetch('http://localhost:8787/vault/delete',{
     method:'POST',headers:{'content-type':'application/json'},
     body:JSON.stringify({userId,ai,accountHash,wipeAll:true,clientId:dashClientId})
    })
   }
  }catch{}
  info.classList.remove('refreshing')
  renderedVaultAi=''
  await renderAiStrip()
 },'ai-btn danger','Confirm wipe vault',`Permanently wipe all sessions and mappings for ${item.name}?`)
 wipeControl.hidden=!(hasGlobal||sessions.length>0)
 actions.append(badge,refreshBtn,wipeControl)
 head.append(title,actions)

 const split=document.createElement('div');split.className='vm-split'
 const sidebar=document.createElement('aside');sidebar.className='vm-sidebar'
 const detail=document.createElement('div');detail.className='vm-detail'
 split.append(sidebar,detail)
 info.replaceChildren(head,split)

 const ensureKey=async()=>{
  if(!dashKey&&email)dashKey=await deriveDashKey(email)
  return dashKey
 }

 const sideSlider=document.createElement('div');sideSlider.className='vm-side-slider is-top';sideSlider.setAttribute('aria-hidden','true')
 const moveSideSlider=()=>{
  const active=sidebar.querySelector('.vm-side-item.active')
  if(!active){sideSlider.style.opacity='0';return}
  sideSlider.style.opacity='1'
  sideSlider.style.height=active.offsetHeight+'px'
  sideSlider.style.transform=`translateY(${active.offsetTop}px)`
  sideSlider.classList.toggle('is-top',selectedVaultItem==='global')
 }
 const renderSidebar=()=>{
  if(sideSlider.parentElement!==sidebar)sidebar.prepend(sideSlider)
  for(const old of [...sidebar.querySelectorAll('.vm-side-item,.vm-side-divider,.vm-side-label,.vm-side-empty,.vm-side-fill')])old.remove()
  const gBtn=document.createElement('button');gBtn.type='button'
  gBtn.className='vm-side-item'+(selectedVaultItem==='global'?' active':'')
  const gLeft=document.createElement('span');gLeft.className='vm-side-left'
  gLeft.append(makeGlobeIcon(),document.createTextNode('Global'))
  const gSub=document.createElement('span');gSub.className='vm-side-sub';gSub.textContent=hasGlobal?'Active':'Empty'
  gBtn.append(gLeft,gSub)
  gBtn.onclick=()=>{selectedVaultItem='global';try{sessionStorage.setItem('pf_dash_item','global')}catch{};renderSidebar();loadDetail('global')}
  sidebar.append(gBtn)

  const div=document.createElement('div');div.className='vm-side-divider'
  const lbl=document.createElement('div');lbl.className='vm-side-label';lbl.textContent=`Sessions (${sessions.length})`
  sidebar.append(div,lbl)

  if(!sessions.length){
   const emp=document.createElement('div');emp.className='vm-side-empty';emp.textContent='No active sessions'
   sidebar.append(emp)
  }else{
   sessions.forEach((sess,idx)=>{
    const num=sessions.length-idx
    const b=document.createElement('button');b.type='button'
    b.className='vm-side-item'+(selectedVaultItem===sess.id?' active':'')
    const left=document.createElement('span');left.className='vm-side-left'
    left.append(makeChatIcon(),document.createTextNode(`Session ${num}`))
    const sub=document.createElement('span');sub.className='vm-side-sub';sub.textContent=shortTtl(sess.expiresAt)
    b.append(left,sub)
    b.onclick=()=>{selectedVaultItem=sess.id;try{sessionStorage.setItem('pf_dash_item',sess.id)}catch{};renderSidebar();loadDetail(sess.id)}
    sidebar.append(b)
   })
  }
  const fill=document.createElement('div');fill.className='vm-side-fill';sidebar.append(fill)
  requestAnimationFrame(moveSideSlider)
 }

 const loadDetail=async(id,filterText='')=>{
  const dt=++detailTicket
  const isGlobal=id==='global'
  const sessIndex=isGlobal?-1:sessions.findIndex(s=>s.id===id)
  const sessNum=sessIndex>=0?(sessions.length-sessIndex):0
  const sess=sessIndex>=0?sessions[sessIndex]:null

  const sec=document.createElement('div');sec.className='vm-section'
  const sHead=document.createElement('div');sHead.className='vm-section-head'
  const sTitle=document.createElement('span')
  sTitle.append(document.createTextNode(isGlobal?'Global mappings ':(`Session ${sessNum} `)))
  const cnt=document.createElement('b');cnt.className='vm-count';cnt.textContent='…'
  sTitle.append(cnt)
  if(sess?.expiresAt){
   const ttl=document.createElement('span');ttl.className='vm-detail-meta';ttl.textContent=ttlLabel(sess.expiresAt)
   sTitle.append(ttl)
  }
  sHead.append(sTitle)
  const expectedRev=isGlobal?globalRev:(sess?.rev||0)
  const cacheKey=`${ai}:${id}:${expectedRev}`
  const cached=online?cacheGetVaultItem(cacheKey):null

  let entries=[],salt=null,rev=expectedRev,meta={next:{},custom:[]},labels=[],ignored=[]
  if(cached){
   entries=[...cached.entries]
   salt=cached.salt
   rev=cached.rev
   meta={next:{...(cached.meta?.next||{})},custom:[...(cached.meta?.custom||[])]}
   labels=[...(cached.labels||[])]
   ignored=[...(cached.ignored||[])]
  }else{
   sec.append(sHead,makeDetailSkeleton(4))
   detail.replaceChildren(sec)

   // Fetch and decrypt ONLY the clicked item (Global loads first by default)
   if(online&&userId&&accountHash){
    try{
     const res=await fetch('http://localhost:8787/vault/get-one',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({userId,ai,accountHash,scope:isGlobal?'global':'session',sessionHash:isGlobal?undefined:sess?.sessionHash})
     })
     if(res.ok){
      const body=await res.json()
      if(body?.doc){
       salt=body.doc.salt||null
       rev=typeof body.doc.rev==='number'?body.doc.rev:expectedRev
       const key=await ensureKey()
       const dec=await decryptDashBlob(key,body.doc)
       if(Array.isArray(dec?.entries))entries=dec.entries
       if(isGlobal)meta={next:dec?.next||{},custom:Array.isArray(dec?.custom)?dec.custom:[]}
       else{labels=Array.isArray(dec?.labels)?dec.labels:[];ignored=Array.isArray(dec?.ignored)?dec.ignored:[]}
       cacheSetVaultItem(`${ai}:${id}:${rev}`,{entries:[...entries],salt,rev,meta:{next:{...meta.next},custom:[...meta.custom]},labels:[...labels],ignored:[...ignored]})
      }
     }
    }catch{}
   }
  }
  // Merge / fallback from local RAM if offline
  if(!entries.length&&localState){
   if(isGlobal&&Array.isArray(localState.entries))entries=localState.entries
   else if(sess?.chatId&&localState.chats?.[sess.chatId]){
    labels=localState.chats[sess.chatId]
    entries=(localState.entries||[]).filter(e=>labels.includes(e.label))
   }
  }
  if(dt!==detailTicket||ticket!==vaultTicket)return

  cnt.textContent=String(entries.length)
  const dActions=document.createElement('span')
  const searchIn=document.createElement('input');searchIn.type='search';searchIn.className='vm-search';searchIn.placeholder='Filter mappings…';searchIn.value=filterText
  const revBtn=document.createElement('button');revBtn.type='button';revBtn.className='ai-btn'
  revBtn.textContent=revealVaultValues?'Hide values':'Show values'
  const syncActions=()=>{
   const hasData=entries.length>0
   searchIn.hidden=!hasData
   revBtn.hidden=!hasData
   if(isGlobal)clearBtn.hidden=!hasData
  }
  const tableHost=document.createElement('div')
  const renderRows=(q='')=>{
   tableHost.replaceChildren()
   const needle=q.trim().toLowerCase()
   const shown=needle?entries.filter(e=>(e.label||'').toLowerCase().includes(needle)||(e.type||'').toLowerCase().includes(needle)||(revealVaultValues&&(e.value||'').toLowerCase().includes(needle))):entries
   if(!shown.length){
    const emp=document.createElement('div');emp.className='vm-empty'
    emp.textContent=entries.length?'No matching mappings.':(isGlobal?`No saved global mappings for ${item.name}.`:'No mappings in this session.')
    tableHost.append(emp);return
   }
   const sc=document.createElement('div');sc.className='scroll'
   const tbl=document.createElement('table')
   tbl.innerHTML='<thead><tr><th>Value</th><th>Type</th><th>Masked Label</th><th>Action</th></tr></thead>'
   const tb=document.createElement('tbody')
   for(const e of shown){
    const tr=document.createElement('tr')
    const tdV=document.createElement('td');tdV.textContent=revealVaultValues?(e.value||'—'):'••••••'
    const tdT=document.createElement('td');tdT.textContent=e.type||'PRIVATE'
    const tdL=document.createElement('td');const c=document.createElement('code');c.textContent=e.label||'';tdL.append(c)
    const tdA=document.createElement('td')
    tdA.append(makeInlineConfirm('Delete',async()=>{
     tr.classList.add('vm-removing')
     await new Promise(r=>setTimeout(r,170))
     entries=entries.filter(x=>x.label!==e.label)
     cnt.textContent=String(entries.length)
     renderRows(searchIn.value);syncActions()
     clearVaultCacheForAi(ai)
     if(isGlobal){
      hasGlobal=entries.length>0
      wipeControl.hidden=!(hasGlobal||sessions.length>0)
      renderSidebar()
      try{
       if(typeof chrome!=='undefined'&&chrome.runtime?.sendMessage){
        await chrome.runtime.sendMessage({op:'vaultSyncDelete',url:AI_URLS[ai]||'https://chatgpt.com/',chat:'pending:del',scope:'global',label:e.label,clientId:dashClientId})
       }else if(online&&userId&&accountHash){
        const key=await ensureKey()
        const enc=await encryptDashBlob(key,{entries,next:meta.next,custom:meta.custom})
        const res=await fetch('http://localhost:8787/vault/put',{
         method:'POST',headers:{'content-type':'application/json'},
         body:JSON.stringify({userId,ai,accountHash,scope:'global',salt,...enc,baseRev:rev,clientId:dashClientId})
        })
        if(res.ok){const d=await res.json();if(typeof d?.rev==='number'){rev=d.rev;globalRev=d.rev}}
       }
      }catch{}
     }else{
      if(!entries.length){
       // Auto-delete empty session from RAM and MongoDB Atlas — never keep empty shells
       const target=sess
       sessions=sessions.filter(x=>x.id!==target?.id)
       selectedVaultItem='global'
       wipeControl.hidden=!(hasGlobal||sessions.length>0)
       renderSidebar()
       try{
        if(target?.sessionHash&&typeof chrome!=='undefined'&&chrome.runtime?.sendMessage){
         await chrome.runtime.sendMessage({op:'vaultSyncDelete',url:AI_URLS[ai]||'https://chatgpt.com/',chat:'pending:del',scope:'session',sessionHash:target.sessionHash,clientId:dashClientId})
        }else if(target?.sessionHash&&online&&userId&&accountHash){
         await fetch('http://localhost:8787/vault/delete',{
          method:'POST',headers:{'content-type':'application/json'},
          body:JSON.stringify({userId,ai,accountHash,sessionHash:target.sessionHash,clientId:dashClientId})
         })
        }else if(target?.chatId&&typeof chrome!=='undefined'&&chrome.storage?.session){
         const r=await chrome.storage.session.get('fortress:'+ai)
         const loc=r?.['fortress:'+ai]
         if(loc?.chats){delete loc.chats[target.chatId];await chrome.storage.session.set({['fortress:'+ai]:loc})}
        }
       }catch{}
       loadDetail('global')
       return
      }
      try{
       if(online&&userId&&accountHash){
        const key=await ensureKey()
        const enc=await encryptDashBlob(key,{entries,labels:labels.filter(l=>l!==e.label),ignored})
        const res=await fetch('http://localhost:8787/vault/put',{
         method:'POST',headers:{'content-type':'application/json'},
         body:JSON.stringify({userId,ai,accountHash,scope:'session',sessionHash:sess?.sessionHash,salt,...enc,baseRev:rev,clientId:dashClientId})
        })
        if(res.ok){const d=await res.json();if(typeof d?.rev==='number'){rev=d.rev;if(sess)sess.rev=d.rev}}
       }
      }catch{}
     }
    },'vm-del','Confirm delete',`Remove ${e.label} from ${isGlobal?item.name:`Session ${sessNum}`}?`))
    tr.append(tdV,tdT,tdL,tdA);tb.append(tr)
   }
   tbl.append(tb);sc.append(tbl);tableHost.append(sc)
  }

  let clearBtn
  if(isGlobal){
   clearBtn=makeInlineConfirm('Clear all',async()=>{
    entries=[];hasGlobal=false
    cnt.textContent='0';renderRows('');syncActions()
    wipeControl.hidden=!(hasGlobal||sessions.length>0)
    clearVaultCacheForAi(ai)
    renderSidebar()
    try{
     if(typeof chrome!=='undefined'&&chrome.runtime?.sendMessage){
      await chrome.runtime.sendMessage({op:'vaultSyncDelete',url:AI_URLS[ai]||'https://chatgpt.com/',chat:'pending:clear',scope:'global',clearAll:true,clientId:dashClientId})
     }else if(online&&userId&&accountHash){
      await fetch('http://localhost:8787/vault/delete',{
       method:'POST',headers:{'content-type':'application/json'},
       body:JSON.stringify({userId,ai,accountHash,scope:'global',clientId:dashClientId})
      })
     }
    }catch{}
   },'vm-del','Confirm clear all',`Remove all global mappings for ${item.name}?`)
  }else{
   clearBtn=makeInlineConfirm('Delete session',async()=>{
    const target=sess
    sessions=sessions.filter(x=>x.id!==target?.id)
    selectedVaultItem='global'
    wipeControl.hidden=!(hasGlobal||sessions.length>0)
    clearVaultCacheForAi(ai)
    renderSidebar()
    try{
     if(target?.sessionHash&&typeof chrome!=='undefined'&&chrome.runtime?.sendMessage){
      await chrome.runtime.sendMessage({op:'vaultSyncDelete',url:AI_URLS[ai]||'https://chatgpt.com/',chat:'pending:del',scope:'session',sessionHash:target.sessionHash,clientId:dashClientId})
     }else if(target?.sessionHash&&userId&&accountHash){
      await fetch('http://localhost:8787/vault/delete',{
       method:'POST',headers:{'content-type':'application/json'},
       body:JSON.stringify({userId,ai,accountHash,sessionHash:target.sessionHash,clientId:dashClientId})
      })
     }else if(target?.chatId&&typeof chrome!=='undefined'&&chrome.storage?.session){
      const r=await chrome.storage.session.get('fortress:'+ai)
      const loc=r?.['fortress:'+ai]
      if(loc?.chats){delete loc.chats[target.chatId];await chrome.storage.session.set({['fortress:'+ai]:loc})}
     }
    }catch{}
    loadDetail('global')
   },'vm-del','Confirm delete',`Delete Session ${sessNum} from ${item.name}?`)
  }

  revBtn.onclick=()=>{
   revealVaultValues=!revealVaultValues
   revBtn.textContent=revealVaultValues?'Hide values':'Show values'
   renderRows(searchIn.value)
  }
  searchIn.oninput=()=>renderRows(searchIn.value)
  dActions.append(searchIn,revBtn,clearBtn)
  sHead.append(dActions)
  sec.replaceChildren(sHead,tableHost)
  if(sec.parentElement!==detail)detail.replaceChildren(sec)
  renderRows(filterText)
  syncActions()
 }

 renderSidebar()
 loadDetail(selectedVaultItem,prevFilter)
 if(online&&userId&&accountHash)connectDashStream(ai,userId,accountHash,item)
}
function selectAi(key){
 selectedAi=key
 try{sessionStorage.setItem('pf_dash_tab',key)}catch{}
 const el=$('aiStrip'),info=$('aiInfo')
 if(!el)return
 let activeChip=null
 for(const b of el.querySelectorAll('.ai-chip')){
  const isSel=b.dataset.ai===key
  b.classList.toggle('selected',isSel)
  b.setAttribute('aria-pressed',isSel?'true':'false')
  if(isSel)activeChip=b
 }
 if(activeChip)moveAiSlider(el,activeChip)
 if(!info)return
 const ws=$('workspace')
 if(key==='test'){
  stopDashStream()
  vaultTicket++
  info.hidden=true
  if(ws)ws.hidden=false
  return
 }
 const item=aiItems.find(x=>x.key===key)
 if(!item){
  vaultTicket++
  info.hidden=true
  if(ws)ws.hidden=false
  return
 }
 if(ws)ws.hidden=true
 loadAndRenderAiVault(key,item)
}
async function renderAiStrip(){
 const el=$('aiStrip'),slider=$('aiSlider')
 if(!el)return
 const used=new Map()
 // 1. Active local browser session state (works offline too)
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.session){
   const keys=Object.keys(AI_NAMES).map(k=>'fortress:'+k)
   const data=await chrome.storage.session.get(keys)
   for(const k of Object.keys(AI_NAMES)){
    const s=data?.['fortress:'+k]
    const n=s?.entries?.length||0
    if(n>0||Object.keys(s?.chats||{}).length>0)used.set(k,{local:n,docs:0})
   }
  }
 }catch{}
 // 2. MongoDB Atlas vaults (shows every AI used on ANY browser for this account)
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const r=await chrome.storage.local.get('pf_active_login')
   const email=(r?.pf_active_login?.accountLabel||'').trim().toLowerCase()
   if(email){
    const userId='u_'+(await sha256HexLocal('pf-user:'+email)).slice(0,24)
    const accountHash='a_'+(await sha256HexLocal('pf-acc:'+email)).slice(0,24)
    const res=await fetch('http://localhost:8787/vault/ais',{
     method:'POST',
     headers:{'content-type':'application/json'},
     body:JSON.stringify({userId,accountHash})
    })
    if(res.ok){
     const body=await res.json()
     for(const item of body?.used||[]){
      if(!AI_NAMES[item.ai])continue
      const prev=used.get(item.ai)||{local:0,docs:0}
      used.set(item.ai,{...prev,docs:item.docs||1})
     }
    }
   }
  }
 }catch{}
 aiItems=[{key:'test',name:'Test',local:0,docs:0,isTest:true}]
 for(const [key,info] of used.entries()){
  aiItems.push({key,name:AI_NAMES[key]||key,...info,isTest:false})
 }
 if(!aiItems.some(x=>x.key===selectedAi))selectedAi='test'
 for(const old of [...el.querySelectorAll('.ai-chip')])old.remove()
 if(slider&&slider.parentElement!==el)el.prepend(slider)
 for(const item of aiItems){
  const chip=document.createElement('button')
  chip.type='button'
  chip.dataset.ai=item.key
  chip.className='ai-chip'+(item.isTest?'':' active')
  chip.title=item.isTest?'Test prompts locally':item.name
  chip.append(makeAiIcon(item.key),document.createTextNode(item.name))
  chip.onclick=()=>selectAi(item.key)
  el.append(chip)
 }
 requestAnimationFrame(()=>selectAi(selectedAi))
}
window.addEventListener('resize',()=>{
 const el=$('aiStrip'),chip=el?.querySelector(`.ai-chip[data-ai="${selectedAi}"]`)
 if(el&&chip)moveAiSlider(el,chip)
})
renderAiStrip()
function mountExampleMenu(){
 const sel=$('examples')
 if(!sel||sel.parentElement?.classList?.contains('pf-select'))return
 const wrap=document.createElement('div');wrap.className='pf-select'
 sel.parentElement.insertBefore(wrap,sel)
 wrap.append(sel)
 const btn=document.createElement('button');btn.type='button';btn.className='pf-select-btn'
 btn.setAttribute('aria-haspopup','listbox');btn.setAttribute('aria-expanded','false')
 const label=document.createElement('span');label.textContent='Examples'
 const chev=document.createElementNS('http://www.w3.org/2000/svg','svg')
 chev.setAttribute('viewBox','0 0 12 12');chev.setAttribute('fill','none');chev.setAttribute('stroke','currentColor')
 chev.setAttribute('stroke-width','1.6');chev.setAttribute('stroke-linecap','round');chev.setAttribute('stroke-linejoin','round')
 const path=document.createElementNS('http://www.w3.org/2000/svg','path')
 path.setAttribute('d','M3.2 4.6L6 1.9l2.8 2.7M3.2 7.4L6 10.1l2.8-2.7')
 chev.append(path);btn.append(label,chev)
 const menu=document.createElement('div');menu.className='pf-select-menu';menu.setAttribute('role','listbox');menu.hidden=true
 const sync=()=>{
  const cur=sel.value
  const opt=sel.selectedOptions?.[0]
  label.textContent=(cur&&opt)?opt.textContent:'Examples'
  for(const item of menu.querySelectorAll('.pf-option')){
   const active=item.dataset.value===cur&&cur!==''
   item.classList.toggle('selected',active)
   const check=item.querySelector('i')
   if(check)check.textContent=active?'✓':''
  }
 }
 for(const opt of [...sel.options]){
  if(!opt.value)continue
  const item=document.createElement('button');item.type='button';item.className='pf-option'
  item.dataset.value=opt.value;item.setAttribute('role','option')
  const txt=document.createElement('span');txt.textContent=opt.textContent
  const check=document.createElement('i')
  item.append(txt,check)
  item.onclick=()=>{
   sel.value=opt.value
   sel.dispatchEvent(new Event('change',{bubbles:true}))
   menu.hidden=true;btn.setAttribute('aria-expanded','false')
   sync()
  }
  menu.append(item)
 }
 btn.onclick=e=>{
  e.stopPropagation()
  const open=menu.hidden
  menu.hidden=!open
  btn.setAttribute('aria-expanded',open?'true':'false')
  if(open)sync()
 }
 sel.addEventListener('change',sync)
 document.addEventListener('click',e=>{if(!wrap.contains(e.target)){menu.hidden=true;btn.setAttribute('aria-expanded','false')}})
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){menu.hidden=true;btn.setAttribute('aria-expanded','false')}})
 wrap.append(btn,menu)
 sync()
}
mountExampleMenu()
let signedEmail='',emailHidden=false
function maskEmail(e){
 const i=e.indexOf('@')
 if(i<=1)return '••••••'
 return e[0]+'••••'+e.slice(i)
}
function renderProfileEmail(){
 const el=$('profileEmail'),eye=$('profileEye')
 if(el)el.textContent=emailHidden?maskEmail(signedEmail):signedEmail
 if(eye)eye.setAttribute('aria-label',emailHidden?'Show email':'Hide email')
}
function applyAuthUI(email){
 signedEmail=(email||'').trim().toLowerCase()
 const gate=$('authGate'),main=$('appMain'),pw=$('profileWrap'),pm=$('profileMenu'),rb=$('profileReset')
  if(!signedEmail){
  stopDashStream()
  vaultItemCache.clear()
  try{sessionStorage.removeItem('pf_dash_tab');sessionStorage.removeItem('pf_dash_item')}catch{}
  if(gate)gate.hidden=false
  if(main)main.hidden=true
  if(pw)pw.hidden=true
  if(pm)pm.hidden=true
  if(rb)rb.hidden=true
  return
 }
 if(gate)gate.hidden=true
 if(main)main.hidden=false
 if(pw)pw.hidden=false
 if(rb)rb.hidden=false
 renderProfileEmail()
 renderAiStrip()
}
async function checkAuth(){
 if(typeof chrome==='undefined'||!chrome.storage?.local){
  applyAuthUI('local@preview.dev')
  return
 }
 try{
  const r=await chrome.storage.local.get('pf_active_login')
  applyAuthUI(r?.pf_active_login?.accountLabel||'')
 }catch{applyAuthUI('')}
}
const KNOWN_EMAILS_KEY='pf_known_emails'
async function isExistingEmail(email){
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const r=await chrome.storage.local.get(KNOWN_EMAILS_KEY)
   const list=r?.[KNOWN_EMAILS_KEY]||[]
   if(list.includes(email))return true
  }
 }catch{}
 try{
  const userId='u_'+(await sha256HexLocal('pf-user:'+email)).slice(0,24)
  const accountHash='a_'+(await sha256HexLocal('pf-acc:'+email)).slice(0,24)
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
async function rememberEmail(email){
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const r=await chrome.storage.local.get(KNOWN_EMAILS_KEY)
   const list=r?.[KNOWN_EMAILS_KEY]||[]
   if(!list.includes(email)){list.push(email);await chrome.storage.local.set({[KNOWN_EMAILS_KEY]:list})}
  }
 }catch{}
}
let authBusy=false
$('authForm')?.addEventListener('submit',async e=>{
 e.preventDefault()
 if(authBusy)return
 const input=$('authEmail'),err=$('authErr'),btn=$('authForm')?.querySelector('.auth-submit'),card=$('authForm')
 const email=(input?.value||'').trim().toLowerCase()
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
  if(err)err.textContent='Enter a valid email address.'
  return
 }
 authBusy=true
 if(err)err.textContent=''
 if(btn){
  btn.disabled=true
  btn.classList.add('loading')
  btn.replaceChildren()
  const sp=document.createElement('span');sp.className='auth-spin'
  btn.append(sp,document.createTextNode('Authenticating…'))
 }
 const existing=await isExistingEmail(email)
 if(btn){
  btn.replaceChildren()
  const sp=document.createElement('span');sp.className='auth-spin'
  btn.append(sp,document.createTextNode(existing?'Signing you in…':'Creating your account…'))
 }
 await new Promise(r=>setTimeout(r,650))
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   await chrome.storage.local.set({pf_active_login:{accountLabel:email,expiresAt:Date.now()+30*60*1000}})
  }
 }catch{}
 await rememberEmail(email)
 if(btn){
  btn.classList.remove('loading')
  btn.classList.add('success')
  btn.replaceChildren()
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','auth-check')
  svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor')
  svg.setAttribute('stroke-width','2.6');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round')
  const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d','M5 12.5l4.2 4.2L19 7')
  svg.append(p)
  btn.append(svg,document.createTextNode(existing?'Welcome back':'Account created'))
 }
 await new Promise(r=>setTimeout(r,520))
 card?.classList.add('leaving')
 await new Promise(r=>setTimeout(r,220))
 card?.classList.remove('leaving')
 if(btn){
  btn.classList.remove('success')
  btn.disabled=false
  btn.textContent='Sign In'
 }
 authBusy=false
 applyAuthUI(email)
})
$('profileBtn')?.addEventListener('click',e=>{
 e.stopPropagation()
 const menu=$('profileMenu'),btn=$('profileBtn')
 if(!menu||!btn)return
 const open=menu.hidden
 menu.hidden=!open
 btn.setAttribute('aria-expanded',open?'true':'false')
})
$('profileEye')?.addEventListener('click',e=>{
 e.stopPropagation()
 emailHidden=!emailHidden
 renderProfileEmail()
})
$('profileReset')?.addEventListener('click',async()=>{
 const menu=$('profileMenu'),btn=$('profileBtn')
 if(menu)menu.hidden=true
 btn?.setAttribute('aria-expanded','false')
 if(!await askConfirm('Confirm reset local data','Clears all local browser storage, RAM sessions, and signs you out from all AI tabs.'))return
 try{if(typeof chrome!=='undefined'&&chrome.runtime?.sendMessage)await chrome.runtime.sendMessage({op:'vaultResetAll',url:'https://chatgpt.com/',chat:'pending:reset'})}catch{}
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.clear()}catch{}
 try{if(typeof chrome!=='undefined'&&chrome.storage?.session)await chrome.storage.session.clear()}catch{}
 renderedVaultAi=''
 applyAuthUI('')
 renderAiStrip()
})
$('profileLogout')?.addEventListener('click',async()=>{
 try{if(typeof chrome!=='undefined'&&chrome.runtime?.sendMessage)await chrome.runtime.sendMessage({op:'vaultLock',url:'https://chatgpt.com/',chat:'pending:lock'})}catch{}
 try{if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.remove('pf_active_login')}catch{}
 applyAuthUI('')
})
document.addEventListener('click',e=>{
 const pw=$('profileWrap'),pm=$('profileMenu'),btn=$('profileBtn')
 if(pw&&pm&&!pw.contains(e.target)){pm.hidden=true;btn?.setAttribute('aria-expanded','false')}
})
if(typeof chrome!=='undefined'&&chrome.storage?.onChanged){
 chrome.storage.onChanged.addListener((changes,area)=>{
  if(authBusy)return
  if(area==='local'&&changes.pf_active_login){
   applyAuthUI(changes.pf_active_login.newValue?.accountLabel||'')
  }
 })
}
checkAuth()
