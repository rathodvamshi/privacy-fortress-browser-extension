type RiskTier='CRITICAL'|'HIGH'|'CONTEXTUAL'
type DecisionAction='mask'|'partial'|'keep'|'review'
type Decision={
 start:number,
 end:number,
 value:string,
 type:string,
 tier:RiskTier,
 action:DecisionAction,
 partialValue?:string,
 riskScore:number,
 utilityScore:number,
 confidence:number,
 reason:string,
 locked:boolean,
 source:string,
 relation?:string,
 manual?:boolean,
 review?:string
}

const CRITICAL_TYPES=new Set(['SECRET','PASSWORD','CARD','ACCOUNT','PAN','ID','PRIVATE'])
const HIGH_TYPES=new Set(['EMAIL','PHONE','ADDRESS','DOB','IFSC','UPI'])

function riskTierOf(type:string,locked=false):RiskTier{
 if(locked||CRITICAL_TYPES.has(type))return 'CRITICAL'
 if(HIGH_TYPES.has(type))return 'HIGH'
 return 'CONTEXTUAL'
}

const OWNERSHIP_RE=/(?:\b(?:my|our|mine|his|her|their|i live|i stay|i reside|i am from|i'm from|i work|i study|born in|moved to|home ?town|native place|my city|my friend|my brother|my sister|my boss|my manager|my dad|my mom|my wife|my husband|naa|nenu|mera|meri|mere|hamara)\b|मेरा|मेरी|मेरे|నా|మా)/i
const PUBLIC_CITY_RE=/\b(?:weather|temperature|climate|forecast|population|history|capital|tourist|tourism|sightseeing|hotels?|restaurants?|cafes?|museums?|parks?|landmarks?|colleges?|universities|famous|places to visit|itinerar(?:y|ies)|map|distance|route|bus|buses|train|trains|flight|flights|travel|directions?|journey|concerts?|attractions)\b|मौसम|इतिहास|వాతావరణం|చరిత్ర|mausam|ghumne/i
const PUBLIC_NAME_RE=/\b(?:meaning of|pronounce|origin of|spell|define|translate)(?: the name)?\s*$/i
const RESTRICT_RE=/\b(?:hide|mask|redact|private|never|don['’]?t|do not|avoid|exclude|omit|secret|confidential|mat dikhao|chupao|vaddu|daachu)\b|छुपा|मत |వద్దు|దాచ/i
const EMAIL_DOMAIN_CUE_RE=/\b(?:email provider|email domain|mail provider|mail host|mail service|domain of|extract the domain|which provider|which domain)\b|डोमेन|मेल सेवा|డొమైన్/i
const IFSC_BANK_CUE_RE=/\b(?:which bank|bank name|name of the bank|name the bank|identify the bank|what bank)\b/i
const IFSC_BRANCH_CUE_RE=/\b(?:branch|shakha|office|address|location)\b|शाखा|బ్రాంచ్|శాఖ/i
const DOB_YEAR_CUE_RE=/\b(?:how old|what age|age group|eligible|eligibility|generation|birth year|zodiac|which year)\b/i
const PHONE_COUNTRY_CUE_RE=/\b(?:country code|which country|what country|dial(?:ing)? code|area code|from which nation)\b/i

function scoreContextIntent(left:string,right:string,predictFn?:((l:string,r:string)=>any)):{intent:string,score:number,known:number}{
 if(typeof predictFn==='function'){
  try{
   const res=predictFn(left,right)
   if(res&&typeof res.intent==='string'&&typeof res.score==='number')return res
  }catch{}
 }
 return {intent:'unknown',score:0,known:0}
}

// 5-Gate Privacy vs. Utility Decision Engine:
//   Gate 0: User overrides (custom words -> MASK, ignored non-critical -> KEEP)
//   Gate 1: Risk tiering (CRITICAL -> LOCKED MASK, HIGH -> Gate 2, CONTEXTUAL -> Gate 3)
//   Gate 2: Minimal disclosure (PARTIAL for safe email domain / IFSC bank prefix)
//   Gate 3: Privacy Risk (R) vs. Task Utility (U) using local intent model
//   Gate 4: Cross-document consistency guard (never leak a value masked elsewhere)
function evaluateDecisions(
 text:string,
 spans:RawSpan[],
 opts?:{
  chat?:string,
  ignored?:{value:string,chat:string}[],
  rememberedValues?:Set<string>,
  predictFn?:(left:string,right:string)=>any
 }
):Decision[]{
 const chat=opts?.chat||''
 const ignoredList=opts?.ignored||[]
 const skipValues=new Set<string>()
 for(const ig of ignoredList){
  if(!ig.chat||ig.chat===chat)skipValues.add(ig.value)
 }
 const remembered=opts?.rememberedValues||new Set<string>()
 const restrictAll=RESTRICT_RE.test(text.length<=1600?text:'')
 const decisions:Decision[]=[]

 for(const sp of spans){
  const tier=riskTierOf(sp.type,!!sp.locked)
  const locked=tier==='CRITICAL'||!!sp.locked
  const conf=typeof sp.score==='number'&&Number.isFinite(sp.score)?sp.score:0.85
  const left=text.slice(Math.max(0,sp.start-170),sp.start).split(/[.!?;\n]|\b(?:but|and then)\b/i).at(-1)||''
  const right=text.slice(sp.end,sp.end+130).split(/[.!?;\n]|\b(?:but|and then)\b/i)[0]||''
  const ctx=left+' '+right

  // Gate 0: User Overrides
  if(sp.source==='custom'||sp.manual){
   decisions.push({
    start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier,
    action:'mask',riskScore:1,utilityScore:0,confidence:1,
    reason:'Selected by you',locked:false,source:sp.source,relation:sp.relation,manual:true
   })
   continue
  }
  if(!locked&&skipValues.has(sp.value)){
   decisions.push({
    start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier,
    action:'keep',riskScore:0.2,utilityScore:0.8,confidence:1,
    reason:'Allowed by you',locked:false,source:sp.source,relation:sp.relation
   })
   continue
  }

  // Gate 1: Risk Tiering — CRITICAL secrets are ALWAYS locked mask
  if(locked){
   decisions.push({
    start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'CRITICAL',
    action:'mask',riskScore:1,utilityScore:0,confidence:Math.max(conf,0.9),
    reason:sp.why||'Critical secret · locked',locked:true,source:sp.source,relation:sp.relation
   })
   continue
  }

  // Gate 2: Minimal-Disclosure Check (PARTIAL) for HIGH tier
  if(tier==='HIGH'){
   if(sp.type==='EMAIL'&&sp.value.includes('@')&&!/\s/.test(sp.value)&&!restrictAll&&EMAIL_DOMAIN_CUE_RE.test(ctx)){
    const domain=sp.value.split('@').at(-1)||''
    if(domain){
     decisions.push({
      start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'HIGH',
      action:'partial',partialValue:domain,riskScore:0.75,utilityScore:0.9,confidence:conf,
      reason:'Domain only · mailbox hidden',locked:false,source:sp.source,relation:sp.relation
     })
     continue
    }
   }
   if(sp.type==='IFSC'&&/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(sp.value)&&!restrictAll&&IFSC_BANK_CUE_RE.test(ctx)&&!IFSC_BRANCH_CUE_RE.test(ctx)){
    decisions.push({
     start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'HIGH',
     action:'partial',partialValue:sp.value.slice(0,4).toUpperCase(),riskScore:0.7,utilityScore:0.9,confidence:conf,
     reason:'Bank prefix only · branch hidden',locked:false,source:sp.source,relation:sp.relation
    })
    continue
   }
   if(sp.type==='DOB'&&!restrictAll&&DOB_YEAR_CUE_RE.test(ctx)){
    const yr=sp.value.match(/\b(19|20)\d{2}\b/)?.[0]
    if(yr){
     decisions.push({
      start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'HIGH',
      action:'partial',partialValue:yr,riskScore:0.65,utilityScore:0.88,confidence:conf,
      reason:'Year only · exact date hidden',locked:false,source:sp.source,relation:sp.relation
     })
     continue
    }
   }
   if(sp.type==='PHONE'&&!restrictAll&&PHONE_COUNTRY_CUE_RE.test(ctx)){
    const cc=sp.value.match(/^\+\d{1,3}/)?.[0]
    if(cc){
     decisions.push({
      start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'HIGH',
      action:'partial',partialValue:cc,riskScore:0.65,utilityScore:0.9,confidence:conf,
      reason:'Country code only · number hidden',locked:false,source:sp.source,relation:sp.relation
     })
     continue
    }
   }
   decisions.push({
    start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'HIGH',
    action:'mask',riskScore:0.9,utilityScore:0.1,confidence:conf,
    reason:sp.why||'Personal identifier · masked',locked:false,source:sp.source,relation:sp.relation,review:sp.review
   })
   continue
  }

  // Gate 3: Privacy Risk (R) vs. Task Utility (U) for CONTEXTUAL types
  const {intent,score:intentScore,known}=scoreContextIntent(left,right,opts?.predictFn)
  const hasOwnership=OWNERSHIP_RE.test(left)||/^\s*(?:is (?:my|our) (?:home|city)|is where i live|mein\s+reht|lo\s+unta)/i.test(right)
  const isRemembered=remembered.has(norm(sp.value))
  let riskScore=0.35
  let utilityScore=0.15

  if(hasOwnership||isRemembered)riskScore=Math.max(riskScore,0.85)
  if(intent==='private'&&intentScore>=0.65)riskScore=Math.max(riskScore,0.82)
  if(intent==='draft'&&intentScore>=0.6)riskScore=Math.max(riskScore,0.75)

  if(sp.type==='CITY'){
   const isRoute=/\b(?:distance|route|bus|buses|trains?|flight|flights|travel|directions?|journey)\b/i.test(ctx)||/^\s+to\s+\p{L}/iu.test(right)
   const isPublic=PUBLIC_CITY_RE.test(ctx)
   if(isPublic||isRoute)utilityScore=Math.max(utilityScore,0.92)
   else if(intent==='place'&&known>=2&&intentScore>=0.80)utilityScore=Math.max(utilityScore,0.86)
  }else if(sp.type==='PERSON'){
   const isNameTopic=PUBLIC_NAME_RE.test(left)||/^\s+(?:mean\b|meaning\b|pronunciation|ka matlab|ante enti)/i.test(right)
   if(isNameTopic&&!OWNERSHIP_RE.test(left))utilityScore=Math.max(utilityScore,0.90)
   else if(intent==='meaning'&&known>=2&&intentScore>=0.75)utilityScore=Math.max(utilityScore,0.85)
  }

  // Decision Matrix (fail-safe: uncertain always defaults to mask/review)
  let action:DecisionAction='mask'
  let reason=sp.why||'Personal detail · masked'
  if(riskScore<0.5&&utilityScore>=0.8){
   action='keep'
   reason=sp.type==='CITY'?'Public place topic · kept visible':'Name is the topic · kept visible'
  }else if(riskScore>=0.7&&utilityScore>=0.8){
   action='review'
   reason='Both personal and useful · masked for safety'
  }else if(conf<0.65&&!sp.locked){
   action='review'
   reason='Low confidence · masked for review'
  }

  decisions.push({
   start:sp.start,end:sp.end,value:sp.value,type:sp.type,tier:'CONTEXTUAL',
   action,riskScore,utilityScore,confidence:conf,
   reason,locked:false,source:sp.source,relation:sp.relation,
   review:action==='review'?reason:sp.review
  })
 }

 // Gate 4: Cross-Document Consistency Guard
 // If a value is masked/reviewed anywhere in the draft, it CANNOT stay 'keep' elsewhere.
 const maskedKeys=new Set<string>()
 for(const d of decisions){
  if(d.action==='mask'||d.action==='review'||d.locked){
   maskedKeys.add(norm(d.value))
  }
 }
 for(const d of decisions){
  if(d.action==='keep'&&maskedKeys.has(norm(d.value))){
   d.action='mask'
   d.riskScore=Math.max(d.riskScore,0.9)
   d.reason='Consistent mask · hidden elsewhere in draft'
  }
 }

 return decisions
}

// Final leak verification: asserts no CRITICAL raw secret survives in the outgoing text.
function verifyNoCriticalLeak(output:string,decisions:Decision[]):string[]{
 const issues:string[]=[]
 for(const d of decisions){
  if(!d.locked)continue
  if(d.value.length>=4&&output.toLowerCase().includes(d.value.toLowerCase())){
   issues.push('Critical secret leak detected')
  }
 }
 return issues
}
