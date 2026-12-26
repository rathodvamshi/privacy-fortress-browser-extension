import weights from './reference-attention.mjs'
import {predict} from './predict.mjs'

// Only local hints. Never put a predicted owner into text sent to a model.
const cues=[
 ['former',/\b(?:the former|the first person|pehle wale ka|modati vyakti)\b|पहले व्यक्ति का|మొదటి వ్యక్తి/giu],
 ['latter',/\b(?:the latter|the second person|dusre wale ka|rendo vyakti)\b|दूसरे व्यक्ति का|రెండో వ్యక్తి/giu],
 ['third',/\b(?:he|him|his|her|hers|she|uska|uski|uske|woh|ame|aame|athani|atani|vaadi)\b|(?:^|\s)(?:उसकी|उसका|उसके|वह|ఆమె|అతని|అతను|ఆమెకు)(?=\s)/giu],
 ['plural',/\b(?:they|their|theirs|them|unka|unki|unke|vaalla|valla|vaari)\b|(?:^|\s)(?:उनकी|उनका|उनके|వారి|వాళ్ళ|వారు)(?=\s)/giu],
 ['self',/\b(?:my|mine|i|mera|meri|mere|naa|nenu)\b|(?:^|\s)(?:मेरा|मेरी|मेरे|నా|నేను)(?=\s)/giu]
]
function nearest(left){
 let hit
 for(const [kind,re] of cues)for(const x of left.matchAll(re)){
  if(!hit||x.index>hit.i)hit={kind,i:x.index}
 }
 return hit
}
export function annotate(text,rows,prior=[]){
 const previous=[]
 for(const r of rows){
  if(r.type==='PERSON'){previous.push(r);continue}
  if(r.locked||r.manual||(!previous.length&&!prior.length))continue
  const before=text.slice(Math.max(0,r.start-360),r.start).split(/\n\s*\n/).pop()
  const clause=before.split(/[.!?;।\n]/).pop()
  const hit=nearest(clause)
  if(!hit||clause.slice(hit.i).split(/\s+/).length>9)continue
  let candidates=previous.filter(p=>p.start>=r.start-before.length&&p.end<=r.start-clause.length+hit.i&&p.relation!=='self')
  const carried=!previous.length&&before.length===r.start&&prior.length>0
  if(carried)candidates=prior
  if(!candidates.length)continue
  const intervening=carried?before:before.slice(Math.max(0,candidates.at(-1).end-(r.start-before.length)))
  const unnamed=/\b(?:my|her|his|their|another)\s+(?:friend|colleague|neighbou?r|teacher|cousin|brother|sister|roommate|manager|coach)\b/i.test(intervening)
  const model=predict(clause.slice(hit.i),text.slice(r.end,r.end+65).split(/[.!?;।\n]/)[0],weights)
  const kind=hit.kind
  if(kind==='self')continue
  const possessive=kind==='third'&&!carried&&candidates.length===1&&
   /^\s*(?:उसका|उसकी|उसके|అతని|ఆమె)\s+(?:[\p{L}\p{M}]+\s+){0,2}(?:ईमेल|मेल|फोन|नंबर|సంప్రదింపు|మెయిల్|ఫోన్)\s*[:=-]?\s*$/u.test(clause)
  r.reference={kind,candidates,carried,agreement:!unnamed&&(possessive||model.intent===kind&&model.score>=.7)}
 }
}
export function ownerView(r){
 const ref=r.reference
 if(!ref)return null
 const options=[...new Set(ref.candidates.map(c=>c.label))]
 const pair=ref.candidates.length===2&&options.length===2
 let chosen=null
 if(ref.kind==='former'&&pair)chosen=options[0]
 if(ref.kind==='latter'&&pair)chosen=options[1]
 if(ref.kind==='third'&&options.length===1&&ref.agreement)chosen=options[0]
 if(r.chosenOwner&&options.includes(r.chosenOwner))chosen=r.chosenOwner
 return {options,chosen,unclear:!chosen,description:chosen?(r.chosenOwner===chosen?'Selected owner ':(ref.carried?'Previous turn · possible owner ':'Possible owner '))+chosen:'Owner unclear · verify the reference'}
}
export function indirect(text){
 const out=[]
 function add(re,type,why){
  for(const x of text.matchAll(re)){
   const [start,end]=x.indices[1]
   out.push({start,end,value:x[1],type,why,rank:26,review:'Check the boundary of this personal detail.'})
  }
 }
 add(/\b(?:my|his|her|their|our|the|uske|uski|mere|naa|ame|vaadi)\s+(?:last|final|ending|aakhri|chivari)\s+(?:four|4|char|chaar|nalugu)(?:\s+(?:digits|numbers|ank))?(?:\s+(?:are|is|were|hai|hain))?\s*[:=-]?\s*(\p{Nd}(?:[ .-]?\p{Nd}){3,18})(?!\p{Nd})/dgiu,'PRIVATE','Last four digits')
 add(/(?:आखिरी चार अंक|अंतिम चार अंक|చివరి నాలుగు అంకెలు|చివరి నాలుగు సంఖ్యలు)\s*(?:हैं|है)?\s*[:=-]?\s*(\p{Nd}(?:[ .-]?\p{Nd}){3,18})(?!\p{Nd})/dgu,'PRIVATE','Last four digits')
 add(/\b(?:my|his|her|their|our)\s+(?:employee|student|membership|patient|library|staff|admission|enrollment|registration)\s+(?:id|number|no\.?|code)(?:\s+(?:is|was|reads))?\s*[:=#-]?\s*((?=[a-z0-9/-]*\d)[a-z0-9][a-z0-9/-]{2,35})(?![\w/-])/dgi,'ID','Personal reference number')
 add(/\b(?:my|her|his|their|our)\s+(?:apartment|flat|unit|room|house|locker|dorm)\s*(?:number|no\.?|#)?\s*(?:is|was|:|=)?\s*((?:[a-z]{1,3}[-/]?)?\d{1,5}(?:[-/][a-z0-9]{1,5}|[a-z])?)(?![\w/-])/dgi,'ADDRESS','Unit or room number')
 add(/\b(?:my|his|her|their|our)\s+(?:birthday|birth date|dob)(?:\s+(?:is|was|on))?\s*[:=-]?\s*((?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+\d{1,2}(?:st|nd|rd|th)?)?(?:,?\s+\d{4})?)\b/dgi,'DOB','Birth date')
 for(const first of [...out]){
  if(!['ADDRESS','PRIVATE','ID'].includes(first.type))continue
  const tail=text.slice(first.end,first.end+100)
  const continuation=/^\s*(?:(?:,|and|but|while)\s+)(?:hers|his|mine|theirs|ours)\s+(?:is|was|ends in|are)\s+([a-z0-9][a-z0-9/-]{0,24})(?=$|[\s.,!?;])/di.exec(tail)
  if(!continuation||!/\d/.test(continuation[1]))continue
  const [a,b]=continuation.indices[1]
  out.push({...first,start:first.end+a,end:first.end+b,value:continuation[1],why:'Second value of a shared field'})
 }
 return out
}
