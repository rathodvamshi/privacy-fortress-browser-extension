// Local to one draft. A role is evidence for a proposed grouping, never proof.
const aliases=new Map(Object.entries({frd:'friend',frnd:'friend',freind:'friend',dost:'friend',bro:'brother',sis:'sister',dad:'father',mom:'mother',coworker:'colleague'}))
const roles='friend|freind|frnd|frd|dost|bro|sis|brother|sister|father|mother|mom|dad|aunt|uncle|cousin|mentor|coach|roommate|flatmate|colleague|coworker|manager|boss|supervisor|teacher|classmate|teammate|partner|neighbou?r|son|daughter'
const cue=new RegExp('\\b(my|our|his|her|their|mera|naa|another)\\s+('+roles+")(?:['’]s)?(?:\\s+(?:name|nm))?(?:\\s+(?:is|was|called|named|goes by|hai))?\\s*[:=-]?\\s+$",'i')
const nested=new RegExp("([\\p{Lu}][\\p{L}\\p{M}-]+)['’]s\\s+("+roles+")\\s+(?:(?:is|named|called)\\s+)?([\\p{Lu}][\\p{L}\\p{M}-]+)",'dgu')
const blocked=/^(?:my|his|her|the|our|this|that|their|name|email|phone|number|friend|brother|sister|family|account|mom|dad|team|group|manager|school|colleagues|friends|teachers|in|at|and|or|from|all|no|yes|new|late|away|here|there|busy|missing|sick|fine|okay|ready|happy|sad|angry|working|coming|online|offline|unknown|private|called|named|is|was|will|can|has|had|did|said|asked|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i
export function people(text){
 const out=[]
 function add(start,value,why,relation){
  if(blocked.test(value))return
  out.push({start,end:start+value.length,value,type:'PERSON',rank:13,why,relation,review:'Verify names and their roles in this draft.'})
 }
 for(const m of text.matchAll(nested)){
  if(blocked.test(m[1])||blocked.test(m[3]))continue
  add(m.index,m[1],'Possessive name')
  add(m.indices[3][0],m[3],'Relative of a named person',m[1].toLowerCase()+'/'+m[2])
 }
 const list=/\b(?:my|our|his|her|their)\s+(?:friends|frds|classmates|teammates|roommates|cousins|sisters|brothers|colleagues|siblings|students|children|coworkers)(?:\s+(?:are|were|include|named))?\s*[:=-]?\s+/gi
 for(const lead of text.matchAll(list)){
  const start=lead.index+lead[0].length
  const seq=/^(?:\p{Lu}[\p{L}\p{M}-]{1,39})(?:(?:,\s*(?:and\s+)?|\s+(?:and|&|aur|mariyu)\s+)\p{Lu}[\p{L}\p{M}-]{1,39}){1,24}(?![\p{L}\p{M}])/u.exec(text.slice(start,start+800))
  if(!seq){
   const lower=/^([a-z]{2,25})\s+(?:and|&|aur|mariyu)\s+([a-z]{2,25})(?=\s*(?:[.!?,]|$))/d.exec(text.slice(start,start+90))
   if(!lower||lower.slice(1).some(w=>blocked.test(w)||/^(?:nice|kind|helpful|funny|smart|friends|safe|sound|well|tired|young|old|healthy|strong|home|abroad|free|out|studying|playing|singing|dancing|students|boys|girls|good|bad|loyal|supportive|honest|fun|cool|quiet|friendly|creative|active|patient|polite|married|single|tall|short|clever|brave|fast|slow|early|late|together|close|online|offline)$/.test(w)))continue
   for(const i of [1,2])add(start+lower.indices[i][0],lower[i],'Possible lowercase name · verify')
   continue
  }
  for(const x of seq[0].matchAll(/\p{Lu}[\p{L}\p{M}-]+/gu))add(start+x.index,x[0],'Name in a group')
 }
 for(const m of text.matchAll(/\b(?:phone|mobile|cell|contact|card|account|a\/c|acct|number)(?:\s+(?:number|no\.?))?\s+(?:ends? (?:in|with)|ending (?:in|with)|last (?:four|4)(?: digits)?(?: are| is)?)\s*[:=-]?\s*(\d{3,6})(?!\d)/dgi)){
  const [start,end]=m.indices[1]
  out.push({start,end,value:m[1],type:'PRIVATE',rank:18,why:'Partial identifier',review:'These digits may identify a phone, card or account.'})
 }
 return out
}
export function normalizePeople(text,raw){
 for(const m of raw){
  if(m.type!=='PERSON'||m.manual)continue
  if(/['’]s$/i.test(m.value)&&/^\s+\p{L}/u.test(text.slice(m.end))){
   m.end-=2;m.value=m.value.slice(0,-2)
  }
 }
}
export function planRoles(text,rows){
 const groups=new Map()
 for(const m of rows){
  if(m.type!=='PERSON')continue
  const key=m.value.normalize('NFC').toLowerCase()
  const prefix=text.slice(Math.max(0,m.start-90),m.start)
  const match=cue.exec(prefix)
  if(match){
   const owner=match[1].toLowerCase(),role=match[2].toLowerCase()
   const base=aliases.get(role)||role
   m.relation=(['my','mera','naa'].includes(owner)?'':owner+'/')+base
   if(owner==='another')m.relation+='/'+m.start
  }else if(/\banother\s+$/i.test(prefix))m.relation='another/'+m.start
  else if(m.relation)m.relation=aliases.get(m.relation)||m.relation
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(m)
 }
 for(const group of groups.values()){
  const roles=new Set(group.map(m=>m.relation).filter(Boolean))
  if(roles.size<2)continue
  for(const m of group){
   if(!m.relation){
    m.relation='unresolved/'+m.start;m.unresolved=true
   }
  }
 }
}
export function linkChoices(rows,r){
 if(r.type!=='PERSON'||r.action!=='mask'||r.locked)return []
 const labels=new Map()
 for(const other of rows){
  if(other.type!=='PERSON'||other.value!==r.value||other.locked)continue
  const label=other.originalLabel||other.label
  if(other.label!==label&&!labels.has(other.label))labels.set(other.label,other.label)
  const role=other.unresolved?'unclear':other.relation?.split('/').at(-1)
  if(role||!labels.has(label))labels.set(label,role&&!/^\d+$/.test(role)&&!other.relation?.includes('/')?label+' · '+role:label)
 }
 if(rows.some(o=>o!==r&&o.type==='PERSON'&&o.value===r.value&&o.label===r.label))labels.set('new','Separate person')
 return [...labels]
}
export function linkPerson(rows,r,label,text){
 if(!linkChoices(rows,r).some(([v])=>v===label))throw Error('Choose a matching name.')
 if(label==='new'){
  if(typeof text!=='string')throw Error('Original draft required.')
  let i=0
  do{label='[PERSON_'+(++i)+']'}while(text.includes(label)||rows.some(o=>o.label===label||o.originalLabel===label))
 }
 r.label=label
}
