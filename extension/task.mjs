import {close} from './noisy-cues.mjs'
import model from './task-weights.mjs'
export function inferTask(context){
 const f=new Set()
 for(const w of context.toLowerCase().match(/[a-z0-9\u0900-\u097f\u0c00-\u0c7f]+/g)||[]){
  f.add('='+w)
  for(const n of [2,3,4])for(let i=0;i<=w.length-n;i++)f.add(w.slice(i,i+n))
 }
 const s=model.bias.slice()
 for(const k of f)if(Object.hasOwn(model.w,k))model.w[k].forEach((v,i)=>s[i]+=v)
 const best=Math.max(...s)
 return {name:model.labels[s.indexOf(best)],score:1/s.reduce((a,x)=>a+Math.exp(x-best),0)}
}
export function taskGuard(text,m,left,right){
 const ctx=(left+' '+right).toLowerCase().replace(/[a-z]{3,9}/g,w=>{
  if(['back','band','rank','ban','book','bang','bark','many','main','man','officer'].includes(w))return w
  return ['bank','office','branch','mailbox','provider','domain','company','identify'].find(key=>close(w,key))||w
 }),all=text.slice(0,m.start)+' '+text.slice(m.end)
 const result=inferTask(ctx)
 m.taskHint=result.name
 const bank=m.type==='IFSC'
 const restricted=/\b(?:hide|remove|conceal|mask|redact|private|never|without|no|not|don['’]?t|avoid|exclude|omit|mat|nahi|vaddu|chupao|daachu|secret|confidential)\b|छुपा|मत |नहीं|వద్దు|దాచ/i.test(all)
 const office=bank&&(/\b(?:branch|shakha|office|location|address|where|pata|ekkada)\b|शाखा|ब्रांच|శాఖ|బ్రాంచ్/i.test(ctx)||result.name==='branch'&&result.score>.85)
 const statement=/\b(?:rejected|rejection|failed|missing|wrong|error|invalid|bounce[ds]?|blocked|suspended|forgot|login|reset|password|trouble|issue|complaint|changing|update|problem|registered)\b/i.test(all)||/\b(?:my|our|his|her|their|the)\s+(?:bank name|email domain|mail provider|email provider|mail company)\s+(?:is|was|has|had)\b/i.test(all)
 const question=/\b(?:who|what|which|identify|find|show|extract|tell|give|check|lookup|look up|name the|name this|kaun|kaunsa|kiska|batao|dikhao|enti|edi|peru|ye|evaru|only|for)\b|कौन|नाम|पहचान|बताओ|बताना|डोमेन|బ్యాంకు|పేరు|డొమైన్|ఏది|ఏ ఈమెయిల్|\?/iu.test(ctx+' '+all)
 if(!office&&m.action==='mask'&&(restricted||statement||!question))return
 if(restricted||office||statement||!question){
  m.action='mask'
  m.why=!office?'Possible restriction · masked':'Branch lookup · review required'
  m.review=!office?'Check that hidden details remain private.':'A branch lookup may need the full IFSC. Verify the destination before sharing.'
  return
 }
 if(m.action!=='mask'||text.length>400||/[;!\n?].*\p{L}/u.test(text)||result.score<.92)return
 if(bank&&result.name==='bank'&&/\b(?:ba+n+k+|bnk|bak|bannk|banku)\b|बैंक|బ్యాంకు/i.test(ctx)&&/\b(?:name|identify|which|what|peru|kaun|kiska|only|kaunsa|naam|edi)\b|पहचान|कौन|नाम|పేరు|ఏది/i.test(ctx)){
  m.action='bank';m.why='Bank request · prefix only';delete m.review
 }
 if(!bank&&result.name==='domain'&&/^[^@\s]+@[\w.-]+$/.test(m.value)&&/\b(?:domain|do+main|provider|prvider|mailbox|ma+il|email)\b|डोमेन|డొమైన్|ఈమెయిల్ సేవ/i.test(ctx)&&/\b(?:provider|prvider|domain|host|hosts|company|provides|service|services|kaun|which)\b|डोमेन|డొమైన్|ఈమెయిల్ సేవ/i.test(ctx)){
  m.action='domain';m.why='Mail service request · domain only';delete m.review
 }
}
export function recipients(text){
 const out=[]
 for(const re of [/\b(?:apology|birthday|greeting|thank you|farewell|sorry)\s+(?:mess\w{1,5}|msesage|mesage|note|letter|email|wish)\s+(?:for|to)\s+(\p{Lu}[\p{L}'-]{1,35})/gu,/\b(\p{Lu}[\p{L}'-]{1,35})\s+(?:ke liye|kosam)\s+(?:ek\s+)?(?:gree\w{2,6}|wish|mess\w+|letter|apology)\b/gu]){
  for(const m of text.matchAll(re)){
   const start=m.index+m[0].lastIndexOf(m[1])
   if(/^(?:The|My|All|Team|Everyone|Someone|Friends|Staff|Support|Customers|Students|Parents|Teachers|Dad|Mom|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i.test(m[1]))continue
   out.push({start,end:start+m[1].length,value:m[1],type:'PERSON',rank:8,recipient:true,why:'Possible message recipient'})
  }
 }
 return out
}
