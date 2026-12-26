import {taskGuard} from './task.mjs'
import model from './weights.mjs'
import {predict} from './predict.mjs'

// Use the same distinct word n-grams as baseline_train.py. Never include the target value.
export function classify(left,right){
 const tokens=[...(left.toLowerCase().match(/[a-z0-9]+/g)||[]),'slot',...(right.toLowerCase().match(/[a-z0-9]+/g)||[])]
 const keys=new Set(),scores=model.bias.slice()
 for(let i=0;i<tokens.length;i++)for(let n=1;n<=3&&i+n<=tokens.length;n++){
  const key=tokens.slice(i,i+n).join(' ')
  if(keys.has(key)||!Object.hasOwn(model.weights,key))continue
  keys.add(key)
  model.weights[key].forEach((weight,j)=>scores[j]+=weight)
 }
 const max=Math.max(...scores)
 return {intent:model.labels[scores.indexOf(max)],score:1/scores.reduce((s,x)=>s+Math.exp(x-max),0)}
}
export function decide(text,m){
 const left=text.slice(Math.max(0,m.start-170),m.start).split(/[.!?;\n]|\b(?:but|and then)\b/i).at(-1)
 const right=text.slice(m.end,m.end+130).split(/[.!?;\n]|\b(?:but|and then)\b/i)[0]
 const neural=predict(left,right)
 const fallback=neural.known<2||neural.score<.62
 const {intent,score}=fallback?classify(left,right):neural
 m.intent=intent
 m.model=fallback?'baseline':'attention'
 const useful=!fallback&&score>=.83
 m.action='mask'
 const keep=why=>{m.action='keep';m.why=why}
 if(m.locked)return
 if(m.recipient){
  m.why=useful&&intent==='draft'?'Writing recipient · placeholder sufficient':'Possible recipient · check the marked text'
  if(!useful||intent!=='draft')m.review='Confirm the intended recipient before copying.'
 }
 if(m.type==='USERNAME'&&intent==='status'&&useful&&!m.value.startsWith('@')){
  m.review='Possible account status or username. Verify the marked words.'
 }
 if(m.type==='PERSON'&&useful&&intent==='private'&&m.why.startsWith('Possible'))m.why='Personal reference · verify name'
 if(m.type==='CITY'){
  const personal=/(?:\b(?:live|lives|living|reside|stays?|staying|based|work|study|born|moved)\s+(?:in|at|to|near)|\b(?:i am|i['’]m|we are|i come) from|\b(?:address|residence|home ?town|home|flat|house|apartment|native place|my city)(?: is| was)?(?: in| near| at)?|nenu|main)\s*$/i.test(left)||/^\s*(?:lo\s+(?:unta|nivas)|mein\s+reht|is (?:my|our) (?:home|city)|is where i live)/i.test(right)
  const route=/\b(?:distance|route|bus|buses|routes?|trains?|flight|travel|directions?|journey)\b/i.test(left+right)||/^\s+to\s+\p{L}/iu.test(right)
  const outing=(/^\s*(?:घूमने कब|లో చూడదగ్గ|lo em chudali)/i.test(right)||/\bconcerts? (?:in|around|near)\s*$/i.test(left))&&!/\b(?:my|our|live|stay|home|naa|mera|moved)\b|मेरा|నా|మా/i.test(left+' '+right)
  const publicUse=outing||/\b(?:love|sights|landmarks|itinerar(?:y|ies)|vacation|sightseeing|trip|bookstores?|libraries|pharmacies|museums?|markets?|parks?|climate|sightseeing|colleges?|weather|temperature|population|touris[mt]|history|visit|compare|institutes?|hotels?|cafes?|places|restaurants?|map|attractions|universities|capital|famous)\b/i.test(left+' '+right)
  if(personal||/personal location|residence/i.test(m.why)){
   m.why='Personal location'
   if(route||publicUse)m.review='A location is both personal and potentially useful. Check whether sharing a city is necessary.'
  }else if(useful&&intent==='private'&&!route&&/\b(?:my|our|mine|stay|home|live|nenu|mera|naa)\b|मेरा|నా/i.test(left)){
   m.why='Possibly personal location · masked for review'
   m.review='Check whether your location is necessary for this question.'
  }else if(route||publicUse)keep(route?'Route endpoint · verify':'Place is the topic · verify')
  else if(intent==='place'&&useful&&/मौसम|इतिहास|వాతావరణం|చరిత్ర|mausam|rasta|daari|vellali|tourist|ghumne|hotels|climate|sightseeing/i.test(left+' '+right)&&!/(?:\bmy\b|मेरा|నా)/i.test(left)){
   keep('Place information requested · verify')
  }else if(intent==='place'&&score>=0.65){
   m.why='Possible place request · masked for review'
   m.review='The location may be needed. Use Keep only if intended.'
  }
 }
 if(m.type==='PERSON'){
  const about=/\b(?:meaning of|pronounce|origin of|spell|define|translate)(?: the name)?\s*$/i.test(left)||/^\s+(?:mean\b|meaning\b|pronunciation)/i.test(right)
  const languageQuery=/^\s+(?:का (?:अर्थ|मतलब)|అంటే|పేరుకు అర్థం|ka matlab|ante enti|peru artham)/i.test(right)
  if((about||languageQuery)&&intent==='meaning'&&score>=0.5&&!/\b(?:my|his|her|their)\s+(?:name|friend)\b/i.test(left))keep('Name itself is the subject · verify')
  else if(intent==='draft'&&score>=0.52)m.why='Writing task · a placeholder is sufficient'
 }
 const task=text.length<=1600?text:left+' '+right
 const forbid=/\b(?:hide|mask|don['’]?t|never|private|redact|do not|mat dikhao|chupao|vaddu)\b|छुपा|मत |వద్దు/i.test(task)
 const bankCue=/\bbank\b|बैंक|బ్యాంకు/iu.test(task)
 const domainCue=/\b(?:domain|provider|mail host|mail service|mailbox|mail company|email service)\b|डोमेन|मेल सेवा|ईमेल सेवा|డొమైన్|మెయిల్ సేవ/iu.test(task)
 const branchCue=/\bbranch\b|शाखा|ब्रांच|శాఖ|బ్రాంచ్|shakha/i.test(task)
 const onlyOneQuestion=!/[!?].*\p{L}.*[!?]/u.test(task)
 if(m.type==='IFSC'){
  if(/\bbranch\b|शाखा|ब्रांच|శాఖ|బ్రాంచ్|shakha/i.test(task)||useful&&intent==='branch'&&!/\b(?:which bank|bank name|identify the bank|what bank)\b/i.test(task)){
   m.review='A branch lookup may require the full IFSC. Verify the destination before sharing it.'
  }else if(!forbid&&!branchCue&&onlyOneQuestion&&(/\b(?:which bank|bank name|name of the bank|name the bank|identify the bank|what bank)\b/i.test(task)||useful&&intent==='bank'&&bankCue)){
   m.action='bank';m.why='Bank identification · prefix only'
  }else if(useful&&intent==='bank'&&/बैंक|బ్యాంకు|bank/i.test(task)){
   m.review='This appears to ask for a bank. Choose Bank only to share just the prefix.'
  }else if(intent==='bank'&&score>.6)m.review='For bank identification, consider sharing only the bank prefix.'
 }
 if(m.type==='EMAIL'&&m.value.includes('@')&&!/\s/.test(m.value)&&!forbid&&onlyOneQuestion&&(/\b(?:email provider|email domain|mail provider|domain of|extract the domain)\b/i.test(task)||useful&&intent==='domain'&&domainCue)){
  m.action='domain';m.why='Domain question · omit the mailbox'
 }
 if(m.type==='EMAIL'&&m.action==='mask'&&useful&&intent==='domain')m.review='This may be a domain question. You can choose Domain only.'
 if(['EMAIL','IFSC'].includes(m.type))taskGuard(text,m,left,right)
 if(m.type==='AMOUNT'&&/\b(?:calculate|savings?|budget|tax|total|subtract|compare|percentage|left)\b/i.test(task))
  m.review='The calculation may need an amount. Review it before copying.'
 if(m.type==='AGE'&&/\b(?:age|recommend|appropriate|eligible|plan)\b/i.test(task))m.review='Check whether the task requires age or an age range.'
 if(m.type==='ADDRESS')m.review='Check the address boundary and any instructions next to it.'
 if(m.type==='PERSON'&&/^(?:i am|myself|i['’]m)\s*$/i.test(left.trim()))m.review='Check that this introduction contains a name.'
}
