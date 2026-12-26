import {Conversation} from './session.mjs'
const memory=new Conversation()
import {ownerView} from './references.mjs'
import {linkChoices,linkPerson} from './people.mjs'
import {review} from './review.mjs'
let strict=false
const $=id=>document.getElementById(id), draft=$('draft'), answer=$('answer')
const samples=['',"My name is Vamshi. My friend Rahul lives in Hyderabad. Write a short birthday wish for Rahul in Telugu. My email is demo@example.com.","My account number is 123456789012. My IFSC is SBIN0001234. Which bank is this?","my frd name is rahul. he stays in hyd. write him a msg.","My name is Kiran. Calculate the distance from Hyderabad to Warangal.","my insta account was rathod. my insta account name was rathod.","My name is Priya Sharma. I live in Hyderabad. Find colleges in Hyderabad.","My student ID is CS-2026-17. Write a request to my teacher Ravi.","My email is demo@example.com. Which email provider is this?","My account was managed by Rahul, my friend. My handle is @demo_27.","मेरे भाई का नाम अर्जुन है। मेरा घर जयपुर में है।","నా స్నేహితుడి పేరు రవి. నా ఊరు విజయవాడ.","Ravi ko birthday message likho. My email is demo@example.com.","The name on my library card reads Zareen Ali. Draft a renewal request.","My insta account was looked after by my cousin Devika.","My flat is in Pune, but I need a two-day itinerary for Kochi.","Naa classmate peru Charan, vaadi insta id chiru_47.","The OTP I just received is 000321. Write a support message without the code."]
samples.push("My friend Rahul met my brother Rahul. Rahul sent the message. My brother Rahul replied.")
samples.push("My friend Riya met my cousin Mira. Her email is demo@example.org. The latter lives in Pune.")
let rows=[],manual=[],show=false,plan,version=0
function node(tag,value){let el=document.createElement(tag);el.textContent=value;return el}
const extension=location.protocol==='chrome-extension:'
let watch=0, idleUntil=0
$('bridge').hidden=!extension
function stopWatching(){
 watch++
 $('stop').hidden=true
 $('insert').disabled=!plan
 $('watch').textContent='Optional · ChatGPT, Claude or Gemini. Use an empty chat editor.'
}
$('stop').onclick=stopWatching
$('insert').onclick=async()=>{
 if(!extension||expired()||!plan)return
 const current=++watch,v=version
 const valid=()=>current===watch&&v===version&&!expired()
 $('insert').disabled=true
 $('stop').hidden=false
 const status=(message,done=false)=>{
  if(current!==watch)return
  $('watch').textContent=message
  if(done){$('stop').hidden=true;$('insert').disabled=!plan}
 }
 try{
  const {connect}=await import('./chat.mjs')
  if(!valid())return
  const warning=$('notice').textContent
  if(warning&&!confirm(warning+' Continue with this preview?')){stopWatching();return}
  if(!valid())return
  const watching=await connect(plan.release(draft.value,strict),valid,value=>{
   answer.value=value
   answer.oninput()
   status('Matching reply found. Open Restore to read it locally.')
  },status)
  if(valid()&&!watching)stopWatching()
 }catch(e){status(e.message||'Chat unavailable. Use manual copy.',true)}
}
function reset(){
 stopWatching()
 $('insert').disabled=true
 $('turn').textContent=memory.turns?'Turn '+(memory.turns+1)+' · '+memory.saved.size+' saved labels':'Single draft'
 $('end').disabled=!memory.turns&&!draft.value
 $('advance').disabled=true
 version++;plan=null;$('copyLabel').textContent='Copy protected';$('copy').disabled=true;$('result').replaceChildren();$('rows').replaceChildren()
 for(const id of ['summary','notice','count','restored'])$(id).textContent=''
 answer.value='';$('empty').hidden=true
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
  if(p.eligible){plan=p;$('insert').disabled=false;$('advance').disabled=false;$('copy').disabled=false}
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
 if($('notice').textContent&&!window.confirm($('notice').textContent+' Copy this reviewed draft?'))return
 if(expired()||version!==v||!plan)return
 try{
  const output=plan.release(draft.value,strict)
  await navigator.clipboard.writeText(output);if(v===version)$('copyLabel').textContent='Copied!'}
 catch(e){if(v===version){analyze();$('notice').textContent+=' Copy failed. Check the current preview and browser permissions.'}}
}
function page(reply){
 expired()
 $('reply').hidden=!reply
 $('workspace').hidden=reply
 $('protectTab').setAttribute('aria-pressed',String(!reply))
 $('restoreTab').setAttribute('aria-pressed',String(reply))
 $('title').textContent=reply?'Restore a reply':'Protect your prompt'
 $('subtitle').textContent=reply?'Replace known labels locally in the AI response.':'Review sensitive details before sharing with AI.'
 if(reply)answer.focus()
}
$('restoreTab').onclick=()=>page(true)
$('protectTab').onclick=$('back').onclick=()=>page(false)
$('wipe').onclick=()=>{stopWatching();answer.value='';$('restored').textContent='';answer.focus()}
function setMode(next){
 if(expired()||strict===next)return
 strict=next
 $('smart').setAttribute('aria-pressed',String(!next))
 $('strict').setAttribute('aria-pressed',String(next))
 $('modeHint').textContent=next?'Mask every detected detail':'Keep useful context'
 analyze()
}
$('strict').onclick=()=>setMode(true)
$('smart').onclick=()=>setMode(false)
function endSession(){
 memory.clear();rows=[];draft.value='';change()
}
function expired(){
 if(!memory.expire()&&(!idleUntil||Date.now()<idleUntil))return false
 endSession();$('notice').textContent='Session expired. Local labels and draft cleared.'
 return true
}
$('advance').onclick=()=>{
 if(expired()||!plan)return
 try{plan.release(draft.value,strict);memory.commit(draft.value,rows);draft.value='';change();draft.focus()}
 catch(e){$('notice').textContent=e.message}
}
$('end').onclick=endSession
setInterval(expired,10000)
window.addEventListener('pagehide',endSession)
document.addEventListener('visibilitychange',expired)
answer.addEventListener('input',()=>{stopWatching();idleUntil=Date.now()+1800000})
answer.oninput=()=>{
 if(expired())return
 $('restored').textContent=plan||memory.turns?memory.restore(answer.value,plan?rows:[]):'Review a draft first.'
}
draft.value=extension?'':'My name is Asha. I live in Hyderabad. Write a short cover letter for a design internship. My email is asha@example.org.'
change()
