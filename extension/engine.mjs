import {refine,personalize} from './personalization.mjs'
import {variants,numericRepeat} from './variants.mjs'
import {indirect,annotate,ownerView} from './references.mjs'
import {people,normalizePeople,planRoles} from './people.mjs'
import {recipients} from './task.mjs'
import {extra,assess,verify} from './checks.mjs'
import {noisyCues} from './noisy-cues.mjs'
import {accessCodes,remainingCode} from './access-codes.mjs'
import {supplement} from './spans.mjs'
import {localized} from './multilingual.mjs'
import {details} from './details.mjs'
import {decide} from './decide.mjs'
import {contextual,passiveAction} from './context.mjs'
const secret=/\b(?:password|passwrod|pwd|api[ _-]?key|secret|access token|recovery code)\s*(?:(?:is|was|used to be)\b|[:=])\s*([^\n]+)/giu
const clean=x=>x.normalize('NFKC').toLowerCase().replace(/[\s.]/gu,'')
const city=/(?<!\p{L})(hyderabad|hyderbad|hyd|warangal|delhi|mumbai|bengaluru|bangalore|chennai|pune|ameerpet|kolkata|kochi|goa|mysore|mysuru|noida|visakhapatnam|vizag|karimnagar|vijayawada|patna|jaipur|lucknow|ahmedabad|surat|london|paris|new york|new delhi|tokyo|singapore|sydney|dubai|హైదరాబాద్|हैदराबाद)(?!\p{L})/giu
function detect(text){
 const list=contextual(text).concat(details(text),localized(text))
 function find(re,type,why,rank){
  for(const m of text.matchAll(re)){
   const value=m[1]??m[0],start=m.index+m[0].lastIndexOf(value)
   if(type==='CITY'&&/^(?:simple|plain|other|short|a|an|the|my|that|this|some|his|her|their|our|your|private|here|there)$/i.test(value))continue
   if(type==='PERSON'&&/^(is|my|frd|frnd|friend|brother|sister|name|nm|peru|the|a|not|from|in|looking|going|living)$/i.test(value))continue
   list.push({start,end:start+value.length,type,why,rank,value,locked:rank>=90})
  }
 }
 find(secret,'SECRET','Secret field · hidden to end of line',100)
 find(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)/g,'SECRET','Private key block',110)
 find(/\b(?:sk-|ghp_|AKIA|Bearer\s+)[\w./+=-]{8,}/gi,'SECRET','Credential pattern',90)
 find(/(?<![\w.+%-])[\w.+%-]+(?:@|\s*\[at\]\s*)[\w-]+(?:\.[\w-]+|\s*\[dot\]\s*[\w-]+)+/gi,'EMAIL','Contact detail',40)
 find(/\b[A-Z]{4}0[A-Z0-9]{6}\b/gi,'IFSC','Bank branch identifier',35)
 find(/\b[A-Z]{5}\d{4}[A-Z]\b/gi,'PAN','Tax identifier pattern',35)
 find(/(?:account|a\/c|acc)(?:\s*(?:number|no\.?))?\s*(?:is|was|[:=])?\s*(\d(?:[ -]?\d){5,19})(?!\d)/gi,'ACCOUNT','Account context',33)
 find(/(?<!\d)(?:\+?91[ -]?)?[6-9](?:[ -]?\d){9}(?![ -]?\d)/g,'PHONE','Indian phone pattern',25)
 find(/\b(?:phone|mobile|cell|contact|tel|whatsapp)(?:\s*(?:number|num|no\.?))?\s*(?:is|was|[:=])\s*(\+?\d(?:[ \t.-]*\d){6,15})(?!\d)/gi,'PHONE','Phone number context',28)
 find(/(?<!\d)\+?\d(?:[ -]?\d){9,18}(?!\d)/g,'ID','Long identifier',20)
 find(/(?:dob|date of birth|born on)\s*(?:is|was|[:=])?\s*(\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4})/gi,'DOB','Birth date',25)
 find(/(?:my address|my addr|i live at)\s*(?:is|was|[:=])?\s*([^\n;.!?]+)/gi,'ADDRESS','Private address',45)
 find(/(?<![\w.-])[\w.-]+@[\w-]+/g,'UPI','Payment or contact handle',18)
 find(city,'CITY','Location · check necessity',12)
 find(/\b(?:live|stay|reside|lives|stays|based)\s+in\s+([\p{L}\p{M}]+)/giu,'CITY','Residence context',7)
 return list.filter(m=>{
  if(!m.locked||! /^(?:strong|weak|safe|secure|long enough|good|bad)[?!.]?\s*$/i.test(m.value))return true
  return !/\b(?:a|any)\s+password is\s*$/i.test(text.slice(Math.max(0,m.start-36),m.start))
 })
}
function merge(text,list){
 const out=[]
 for(const m of list.sort((a,b)=>a.start-b.start||b.rank-a.rank)){
  const p=out.at(-1)
  if(!p||p.end<=m.start){out.push({...m});continue}
  const end=Math.max(p.end,m.end),start=p.start
  // A postal-address cue can match just the first part of an email.
  const completeEmail=m.type==='EMAIL'&&p.type==='ADDRESS'&&m.start===p.start&&m.end>=p.end
  const emailAlready=p.type==='EMAIL'&&m.type==='ADDRESS'&&m.start===p.start&&p.end>=m.end
  if(completeEmail||(!emailAlready&&m.rank>p.rank))Object.assign(p,m)
  Object.assign(p,{start,end,value:text.slice(start,end)})
 }
 return out
}
export function scan(text,manual=[],remembered=[],previous=[]){
 if(text.length>50000)throw Error('Over 50,000 characters. Split this draft.')
 const raw=detect(text).concat(variants(text,detect,accessCodes),people(text),recipients(text),extra(text),accessCodes(text),noisyCues(text))
 for(const candidate of indirect(text)){
  if(!raw.some(x=>x.start<=candidate.start&&x.end>=candidate.end))raw.push(candidate)
 }
 raw.push(...supplement(text,raw))
 for(const h of remembered)if(!raw.some(m=>m.start<h.end&&m.end>h.start))raw.push(h)
 for(let i=raw.length-1;i>=0;i--){
  const m=raw[i]
  if(m.type==='CITY'&&/^(?:school|college|university|work|home)$/i.test(m.value)&&/\b(?:study|studies|studying|work|works) at\s+$/i.test(text.slice(Math.max(0,m.start-22),m.start))){raw.splice(i,1);continue}
  if(m.type==='PERSON'&&(/^(?:called|replied|phoned|arrived|texted|emailed|visited|left)$/.test(m.value)&&/\b(?:neighbou?r|friend|mother|teacher|coach|manager|coworker|brother|sister|mentor|colleague|cousin|roommate)\s+$/i.test(text.slice(Math.max(0,m.start-24),m.start))||/^(?:too|again|yesterday|today|recently)$/.test(m.value)&&/called\s+$/i.test(text.slice(Math.max(0,m.start-14),m.start)))){raw.splice(i,1);continue}
  if(m.type==='PERSON'&&/^(?:former|latter)$/i.test(m.value)&&/\bthe\s+$/i.test(text.slice(Math.max(0,m.start-10),m.start))){raw.splice(i,1);continue}
  if(m.type==='PERSON'&&/^(?:email|phone|username|address|handle|account|number)$/i.test(m.value)&&/['’]s\s+$/i.test(text.slice(Math.max(0,m.start-10),m.start))&&/^\s*(?:is|was|=|:)/i.test(text.slice(m.end))){raw.splice(i,1);continue}
  if(m.type==='CITY'&&/^simple$/i.test(m.value)&&/^\s+words\b/i.test(text.slice(m.end))){raw.splice(i,1);continue}
  if(m.type==='PERSON'&&/\bbank\s+peru\s*$/i.test(text.slice(Math.max(0,m.start-24),m.start))&&/^(?:enti|eti|entii|ennti|entiq|ent|enti[a-z])(?:\s+(?:thanks|pls|please|ok|cheppu|ippudu|ivala|cheppava|fast|today))?$/i.test(m.value)){raw.splice(i,1);continue}
  if(m.type==='PERSON'&&/^(?:cousin|friend|brother|sister|aunt|uncle|roommate|teammate)['’]s$/i.test(m.value)&&/^\s+name\b/i.test(text.slice(m.end))){raw.splice(i,1);continue}
  if(m.type==='PERSON'&&((m.value==='moved'&&/^\s+(?:in|to|away)\b/i.test(text.slice(m.end)))||(m.value==='ka'&&/^\s+(?:matlab|meaning)\b/i.test(text.slice(m.end))))){raw.splice(i,1);continue}
  if(m.type==='PERSON'&&/^(?:named|called|away|late|busy|asleep|absent|unavailable|offline|online|missing|sick|studying|working|travelling|traveling)$/.test(m.value)&&/\b(?:is|was|are|were)\s*$/i.test(text.slice(Math.max(0,m.start-16),m.start)))raw.splice(i,1)
 }
 for(const {start,end,type='PRIVATE'} of manual){
  if(!['PERSON','USERNAME','CITY','ORG','AREA','PRIVATE'].includes(type))throw Error('Invalid manual type')
  if(!(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end<=text.length&&end>start))throw Error('Invalid selection')
  raw.push({start,end,type,manual:true,rank:80,value:text.slice(start,end),why:'Selected by you'})
 }
 normalizePeople(text,raw)
 refine(text,raw)
 const first=merge(text,raw),seen=new Set()
 if(first.length>400)throw Error('More than 400 details. Split the draft before review.')
 for(const m of first){
  if(!['PERSON','USERNAME'].includes(m.type)||seen.has(m.value.toLowerCase()))continue
  seen.add(m.value.toLowerCase())
  if(seen.size>150)throw Error('Too many names. Split this draft.')
  const literal=m.value.replace(/^@/,'').replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')
  for(const r of text.matchAll(new RegExp('(?<!\\p{L})'+literal+'(?!\\p{L})','giu'))){
   if(passiveAction(text,r.index,r.index+r[0].length))continue
   if(!first.some(p=>p.start<r.index+r[0].length&&p.end>r.index))
    raw.push({...m,relation:undefined,start:r.index,end:r.index+r[0].length,value:r[0],why:'Repeated spelling · verify identity'})
  }
 }
 // Give shortened forms their own reversible label. A shared first name is not proof of identity.
 const protectedRanges=merge(text,raw)
 const parts=new Set(first.filter(x=>x.type==='PERSON'&&/\s/.test(x.value))
  .flatMap(x=>x.value.toLowerCase().split(/\s+/)).filter(x=>x.length>=3))
 if(parts.size){
  for(const hit of text.matchAll(/[\p{L}\p{M}'’-]+/gu)){
   if(!parts.has(hit[0].toLowerCase()))continue
   const start=hit.index,end=start+hit[0].length
   if(!protectedRanges.some(p=>p.start<end&&p.end>start))raw.push({start,end,value:hit[0],type:'PERSON',rank:6,why:'Short name · verify identity',review:'Check whether the shortened name refers to the same person.'})
  }
 }
 const rows=merge(text,raw),counts={},labels=new Map()
 if(rows.length>400)throw Error('More than 400 details. Split the draft before review.')
 planRoles(text,rows)
 for(const m of rows){
  const key=m.type+':'+(m.type==='PERSON'?clean(m.value):m.type==='USERNAME'?m.value.replace(/^@/,'').toLowerCase():m.value.normalize('NFC'))
  const prefix=text.slice(Math.max(0,m.start-240),m.start).split(/[.!?\n]/).pop()
  if(m.type==='PERSON'&&m.relation&&labels.has(key)&&!labels.has(key+':'+m.relation)&&[...labels.keys()].some(k=>k.startsWith(key+':')))labels.delete(key)
  if(m.relation&&labels.has(key+':'+m.relation))labels.set(key,labels.get(key+':'+m.relation))
  if(!labels.has(key)||/another\s+$/i.test(prefix)){
   let label
   do{counts[m.type]=(counts[m.type]||0)+1;label='['+m.type+'_'+counts[m.type]+']'}while(text.includes(label))
   labels.set(key,label)
  }
  m.label=labels.get(key)
  if(m.type==='PERSON')m.originalLabel=m.label
  if(m.relation)labels.set(key+':'+m.relation,m.label)
  if(m.manual){m.action='mask';m.why='Selected by you'}else decide(text,m)
  if(!m.manual&&!m.locked)assess(text,m)
  personalize(m)
  if(m.variant&&['bank','domain'].includes(m.action)){
   m.action='mask';m.why='Formatted value · review before disclosing any part'
  }
  if(m.unresolved){
   m.action='mask'
   m.why='Same name · unclear person'
   m.review='Choose the correct person in Outgoing or keep the separate label if unsure.'
  }
  if(m.type==='USERNAME'&&/account name (?:was|is)\s*$/i.test(prefix)&&/^\s+[A-Z][a-z]+\b/.test(text.slice(m.end)))m.review='Possible multi-word account name. Select the complete value to mask it.'
 }
 for(const type of ['EMAIL','IFSC']){
  const items=rows.filter(r=>r.type===type)
  if(items.length>1)for(const r of items)if(['domain','bank'].includes(r.action)){
   r.action='mask';r.why='Multiple values · select the relevant one'
   r.review='Multiple identifiers found. Choose the relevant one before sharing a component.'
  }
 }
 annotate(text,rows,previous)
 return rows
}
export function render(text,rows){
 let last=0,output='',parts=[],map=new Map()
 for(const r of rows){
  if(r.start<last||text.slice(r.start,r.end)!==r.value)throw Error('Draft changed. Scan again.')
  if(!['mask','keep'].includes(r.action)&&!(r.type==='IFSC'&&r.action==='bank')&&!(r.type==='EMAIL'&&r.action==='domain'&&r.value.includes('@')))throw Error('Unsupported disclosure')
  if(r.locked&&r.action!=='mask')throw Error('Secret cannot be shared.')
  if(r.action==='domain'&&!/^[^@\s]+@[\w.-]+$/.test(r.value))throw Error('Use Mask for a spaced email.')
  const value=r.action==='keep'?r.value:r.action==='bank'?r.value.slice(0,4):r.action==='domain'?r.value.split('@').at(-1):r.label
  const plain=text.slice(last,r.start)
  parts.push({plain,value,action:r.action})
  output+=plain+value;last=r.end
  if(r.action==='mask'&&['PERSON','CITY','USERNAME'].includes(r.type)&&!map.has(r.label))map.set(r.label,r.value)
 }
 output+=text.slice(last)
 const issues=[],warnings=[...new Set(rows.filter(r=>r.review&&r.action==='mask').map(r=>r.review))]
 if(rows.some(r=>['bank','domain'].includes(r.action)))warnings.push('Only the highlighted component will be shared. Check its relevance.')
 const masked=rows.filter(r=>r.action==='mask'),exposed=rows.filter(r=>r.action==='keep')
 const same=(a,b)=>a.value.replace(/^@/,'').toLowerCase()===b.value.replace(/^@/,'').toLowerCase()
 if(exposed.some(r=>r.type!=='CITY'&&r.type!=='PERSON'))warnings.push('You chose to share an original identifier. Review the outgoing text.')
 if(rows.some(r=>r.locked&&/[.!?]\s+\p{L}/u.test(r.value)))warnings.push('A protected secret field may include the rest of your question. Put the request on a separate line.')
 if(masked.some(a=>exposed.some(b=>same(a,b))))warnings.push('A hidden value is visible elsewhere in this draft.')
 if(masked.some(a=>a.type==='PERSON'&&masked.some(b=>a.type===b.type&&a.label!==b.label&&same(a,b))))warnings.push('Same name, different roles. Verify each label before copying.')
 if(masked.some(a=>a.type==='USERNAME')&&/\b(?:look up|search|find|visit|check availability)\b/i.test(text))warnings.push('A profile lookup may require the actual username. Review before sharing.')
 const actionOnly=/\b(?:was|is|were|been|being|got|gets|are)\s+([a-z]+)\s+by\b/dgi
 const hasAction=!/[.!?\n].*\b(?:username|insta|account|instagram)\b/i.test(text)&&[...text.matchAll(actionOnly)].some(m=>passiveAction(text,...m.indices[1]))
 if(!hasAction&&/(?:\b(?:insta(?:gram)?|ig|social|twitter|snapchat|discord|github)\s+(?:account|acc|id|profile|handle)|\busername)\b/i.test(text)&&!rows.some(r=>r.type==='USERNAME'))warnings.push('Account context detected without a recognized username. Check for missed details.')
 if(masked.some(a=>a.type==='USERNAME'&&/^(?:is|was|were|has|used|be|called)$/i.test(a.value)))issues.push('Uncertain username boundary. Select the actual value manually.')
 if(masked.some(r=>text.includes(r.label)))issues.push('A label collides with the original text.')
 if(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(output))warnings.push('Invisible characters detected. Verify spelling and boundaries.')
 if(rows.some(r=>r.locked&&output.toLowerCase().includes(r.value.toLowerCase())))issues.push('Repeated secret. Remove the value throughout the draft.')
 if(rows.some(r=>r.locked&&r.value.length>=4&&r.value.length<=16&&/^\p{Nd}([ .\-\u200b]?\p{Nd})+$/u.test(r.value)&&output.replace(/\[[A-Z_]+_\d+\]/g,'').normalize('NFKC').replace(/[ .\-\u200b]/g,'').includes(r.value.normalize('NFKC').replace(/[ .\-\u200b]/g,''))))issues.push('A reformatted code remains. Mask every occurrence.')
 if(numericRepeat(output,rows))issues.push('A hidden numeric secret appears in another format. Mask it before copying.')
 if(remainingCode(output))issues.push('An unverified number remains near a credential cue. Mask it before copying.')
 // Second check for partial secret matches and disguised numeric identifiers.
 if(/(?:\b(?:otp|cvv|password|passcode|api[_ -]?key)\b["']?\s*(?:is|was|[:=])\s*["']?)(?!\[SECRET_\d+\]|(?:invalid|expired|incorrect|wrong|missing|late|delayed|blocked|unavailable|not working)\b)(?:[\w+./-]{3,})/i.test(output.replace(/\b(?:a|any)\s+password is\s+(?:strong|weak|safe|secure|long enough|good|bad)(?=\s*[?.!]|$)/gi,'')))issues.push('A possible access code remains. Remove it before copying.')
 if(/(?:\d[\u200b\u200c\u200d\u2060·•]){3,}\d/u.test(output))issues.push('Obscured digits remain. Select the entire number and mask it.')
 if(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine)(?:[ -]+(?:zero|one|two|three|four|five|six|seven|eight|nine)){5,}\b/i.test(output))warnings.push('Possible number written in words. Select and mask it if private.')
 if(detect(output).some(r=>r.locked&&!/^\[SECRET_\d+\]/.test(r.value)))issues.push('Secret check failed. Remove the secret line.')
 if(rows.some(r=>ownerView(r)?.unclear))warnings.push('A reference could point to more than one person. Check the owner in Reason before copying.')
 const mismatch=verify(text,rows,output);if(mismatch)issues.push(mismatch)
 if(rows.some(r=>r.action==='keep'&&['MASK','REVIEW'].includes(r.policyHint)))warnings.push('The local privacy model flags a visible detail. Confirm it is needed.')
 return {output,parts,tail:text.slice(last),issues,warnings,restore:reply=>reply.replace(/\[[A-Z_]+_\d+\]/g,t=>map.get(t)??t)}
}
