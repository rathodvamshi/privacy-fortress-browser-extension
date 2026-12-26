export function validCard(value){
 const digits=value.replace(/[ -]/g,'')
 if(!/^\d{13,19}$/.test(digits)||/^(\d)\1+$/.test(digits))return false
 let sum=0
 for(let i=digits.length-1,j=0;i>=0;i--,j++){
  let d=Number(digits[i])
  if(j%2&&((d*=2)>9))d-=9
  sum+=d
 }
 return sum%10===0
}
// Field detection is separate from the decision about what can be shared.
export function details(text){
 const result=[]
 function add(re,type,why,rank=37,filter=()=>true){
  for(const m of text.matchAll(re)){
   const [start,end]=m.indices[1],value=text.slice(start,end)
   if(filter(value,m))result.push({start,end,value,type,why,rank,locked:rank>=90})
  }
 }
 const field=(cue,token)=>new RegExp('(?:^|[^\\p{L}\\p{N}_])(?:'+cue+')[\\x22\\x27]?\\s*(?:(?:is|was|hai|=|:|#)\\s*)?[\\x22\\x27]?('+token+')','dgiu')
 const token=String.raw`[a-z0-9]+(?:[-/.][a-z0-9]+)*`
 add(/(?<!\d)(\d(?:[ -]?\d){12,18})(?!\d)/dg,'CARD','Payment card checksum',52,validCard)
 add(/(?<!\d)((?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4})(?!\d)/dg,'SSN','US identifier',60)
 add(/\b(AIza[\w-]{30,45}|github_pat_[\w-]{12,}|sk-proj-[\w-]{10,})\b/dg,'SECRET','Credential pattern',103)
 add(/\b(https?:\/\/[^\s<>"']+[^\s<>.,;!?)"'])/dgi,'URL','Private link or sensitive query',57,x=>/\/\/[^/?#]+@|[?&](?:token|code|auth|key|email|user_?id|access_token|session|signature)=|\/(?:invite|reset|profile|users)\//i.test(x))
 add(/(?<![\w:])([a-f\d:]{3,39})(?![\w:])/dgi,'IP','IPv6 address',45,x=>{
  if(!x.includes(':')||!x.includes('::')&&x.split(':').length!==8)return false
  try{new URL('https://['+x+']/');return true}catch{return false}
 })
 const id=(cue,type,reason)=>add(field(cue,token),type,reason,46,x=>x.length>=3&&/\d/.test(x))
 id('(?:student|university|college|school|exam) (?:id|number|no)|roll ?(?:number|no\\.?)|hall ticket(?: no)?','STUDENT_ID','Academic identifier')
 id('(?:employee|staff|emp) ?(?:id|number|no)|badge id','EMP_ID','Work identifier')
 id('(?:medical record|patient|hospital) (?:id|number|no)|mrn','MED_ID','Medical record reference')
 id('passport(?: number| no)?','PASSPORT','Passport field')
 id('(?:order|booking|customer|ticket|case|reference|application|member) (?:id|number|no|ref)|pnr','REFERENCE','Personal reference')
 id('(?:transaction|txn) (?:id|number|ref)|utr','TXN_ID','Transaction reference')
 id('(?:driving licen[cs]e|voter id|tax id|licen[cs]e no)','GOV_ID','Government ID field')
 add(field('aadhaa?r(?: card)?(?: number| no)?|uidai',String.raw`\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)`),'AADHAAR','Government identifier',50)
 add(field('(?:postal|zip|pin) ?code|postcode',String.raw`\d{5,6}(?!\d)`),'PINCODE','Postal area',40)
 add(field('(?:credit |debit )?card(?: number| no)?',String.raw`\d(?:[ -]?\d){12,18}(?!\d)`),'CARD','Payment card field',51)
 add(field('(?:my |our )?(?:salary|income|monthly rent|bank balance|paycheck|monthly expenses|expenses|savings)(?: of| are)?|i earn|i spend',String.raw`(?:₹|\$|rs\.?|inr|usd)?\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:lakhs?|crores?|k|lpa))?`),'AMOUNT','Personal financial detail',38)
 add(field('date of birth|dob|born on|my birthday(?: is on)?',String.raw`(?:\d{1,2}(?:st|nd|rd|th)?[ -]+[a-z]{3,9}|[a-z]{3,9}\s+\d{1,2})(?:,?\s+\d{4})`),'DOB','Birth date',43)
 add(field('i am|i.m|my age(?: is)?|age:',String.raw`\d{1,3}(?=\s*(?:years? old|yrs?\b|yo\b|[,.;]|$))`),'AGE','Personal age · check whether needed',20)
 add(/(?<![\w])((?:[a-z]{2}[ -]?\d{1,2}[ -]?[a-z]{1,3}[ -]?\d{4}))(?!\w)/dgi,'VEHICLE_ID','Possible registration number',31)
 add(/(?<![\d.])((?:\d{1,3}\.){3}\d{1,3})(?!\.\d)/dg,'IP','IP address',45,x=>x.split('.').every(n=>+n<256))
 add(/\b((?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2})\b/dgi,'MAC','Device address',46)
 add(/(?:coordinates?|gps|location)\s*(?:is|:|=)?\s*(-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,})/dgi,'GPS','Precise coordinates',47)
 add(/(?<![\w+])(\+\d{1,3}[ .-]?(?:\(\d{2,4}\)|\d{2,4})[ .-]?\d{3,4}[ .-]?\d{3,5})(?!\d)/dg,'PHONE','International number',36)
 add(/(?<!\w)([6-9]\d{2}[ .-]\d{3}[ .-]\d{4})(?!\d)/dg,'PHONE','Grouped phone number',34)
 add(/(?<![\w.+%-])([\w.+%-]+\s+(?:@|at)\s+[\w-]+(?:\s+(?:dot|\.)\s+[\w-]+|\.[\w-]+)+)/dgi,'EMAIL','Spaced email address',44,v=>/[a-z]{2,24}$/i.test(v)&&!(/^(?:me|him|her|us|them|you|work|arrived|met|meet|study|look|start|stay|staying|live|living|working|studying|arrive|is|be|starts|was|sale|price|held|ends|available)\s+at\s+/i.test(v)&&!(/\bdot\b/i.test(v))))
 add(/\b(?:my (?:insta(?:gram)? |facebook )?account name|display name)\s+(?:is|was)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\b/dgu,'USERNAME','Multi-word display name · verify',39)
 add(/(?:\b(?:my|his|her|your) (?:phone|mobile|number|contact)(?: number| no)?|call me (?:at|on))\s*(?:is|:|=)?\s*((?:zero|one|two|three|four|five|six|seven|eight|nine)(?:[ -]+(?:zero|one|two|three|four|five|six|seven|eight|nine)){5,14})\b/dgi,'PHONE','Spoken number',43)
 add(/(?<!\d)(\d(?:[\u200b\u200c\u200d\u2060·• -]?\d){9,18})(?!\d)/dg,'ID','Obscured identifier',39,v=>/[\u200b\u200c\u200d\u2060·•]/u.test(v))
 add(/(?:\b(?:passwd|password|passcode|pwd|api[_ -]?key|auth[_ -]?token|access[_ -]?token|client[_ -]?secret|recovery[_ -]?code|secret)\b["']?\s*(?:is|was|[:=])\s*["']?)([^\s"',;}\n]+)/dgi,'SECRET','Credential field',101)
 add(/\b((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s'"]+)/dgi,'SECRET','Database URL',105)
 add(/\b(?:otp|cvv|passcode|pin)\s+(\d{3,8})\b/dgi,'SECRET','Private access code',101)
 add(/\b(\d{4,8})\s+is (?:my|your) (?:otp|pin|passcode)\b/dgi,'SECRET','Private access code',101)
 add(/\b((?:sk-|ghp_|AKIA)[\w./+=-]{8,})/dg,'SECRET','Credential pattern',98)
 const skip=/^(?:goes|went|private|sms|post|courier|messenger|going|making|doing|planning|waiting|looking|leaving|trying|nm|peru|naam|lives|stays|works|person|very|really|currently|here|there|also|still|just|from|happy|sad|upset|fine|studying|working|living|based|who|which|that|a|an|my|your|this|the|his|her|in|not|at|to|me|you|us|someone|our|him|them|another|what|is|was|and|for|with|name|using|please|friend|frd|brother|sister|wife|husband|manager|account|support|email|phone|call|team|teacher|bank|train|bus|car|default|tomorrow|next|example|mistake|accident|hand|profession|choice|myself|others|friends|somebody|people|unknown)$/i
 const proper=String.raw`[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*`
 add(new RegExp(String.raw`(?:\b(?:my|his|her|our|their)\s+(?:college |school |childhood |best |close |younger |older )?(?:wife|husband|son|daughter|partner|uncle|aunt|neighbour|neighbor|sibling|teammate|doctor|sister|brother|friend|frd|colleague)|\b(?:mera naam|naa? peru|mynameis|my nme|this is|myself|i go by|i'm called|my initials are|my full name|my legal name|my first name|my last name|recipient|contact person|patient name|employee name|student name|signed by|regards,|dear))\s*(?:is\b|was\b|[:=,])?\s+(`+proper+')','dgiu'),'PERSON','Personal introduction or relationship',9,v=>!skip.test(v))
 add(/\bmynameis([a-z]{2,30})\b/dgi,'PERSON','Joined introduction · verify',13)
 add(/\b(?:looked after|taken care of|taken over|set up|handed over|handled|hand+d?l+ed|managed|controlled|operated|maintained|accessed|administered|run|owned|moderated|created|written|sent)\s+by\s+([\p{L}\p{M}'’-]+)/dgiu,'PERSON','Possible named actor · verify',13,x=>!skip.test(x))
 add(new RegExp(String.raw`\b(?:friend|frd|brother|sister|classmate|teammate|roommate|teacher|colleague|student|person|patient|boy|girl)\s+(?:named|called)\s+(`+proper+')','dgiu'),'PERSON','Named person',12,x=>!skip.test(x))
 add(/\b(?:works with|spoke to|talked to|met with|called by|reports to|introduced to)\s+([A-Z][a-z'’-]+)/dgu,'PERSON','Possible conversation participant',11,x=>!skip.test(x))
 add(/\b(?:wish|greet|thank|call|congratulate|birthday (?:wish|message) for|email to|letter to|message to|send to|invite|contact)\s+([\p{L}\p{M}'’-]+)/dgiu,'PERSON','Possible recipient · verify',12,x=>!skip.test(x)&&!/^(?:it|all|each|someone|say|action|order|mind|back|now|off|number|details|customer|service|center|again|everyone|today|attention)$/i.test(x))
 // Multi-word introductions stop at context boundaries. Preserve the user's spelling.
 const multi=/\b(?:my (?:full |legal )?name (?:is|was)|myself|(?:full )?name:|naam(?: hai)?|peru|my (?:frd|friend|brother|sister)(?:['’]s)? name (?:is|was))\s+([\p{L}\p{M}'’-]{2,}(?:[ \t]+[\p{L}\p{M}'’-]{2,}){1,3})/dgiu
 const stop=/^(?:is|was|hai|hu|hoon|and|or|my|i|am|he|she|it|this|can|could|will|would|do|please|write|send|but|with|for|here|based|stays?|lives?|works?|from|living|in|of|who|not|meaning|means?|has|had|the|a|an|help|tell|so|need|how|what|why|age|studying|working|just|then|now|born|email|phone|currently|called|met|went|give|make|went|only|also|private|user|username|account|very|on|to|went|use|which|sir|bro|if|gmail|pls|plz|at|its|ke|ko|ka|ki|se|lo|ni|ani|nenu|na|mera|aur|హై|है)$/iu
 for(const m of text.matchAll(multi)){
   const start=m.indices[1][0]
   let end=start,n=0
   for(const part of m[1].matchAll(/\S+/g)){
    if(stop.test(part[0]))break
    n++;end=start+part.index+part[0].length
   }
   if(n>=2)result.push({start,end,type:'PERSON',value:text.slice(start,end),rank:15,why:'Multi-part name · verify',review:'Verify the full name boundary and any shortened references.'})
 }
 add(/\b(?:I am|This is|i am|this is)\s+([A-Z][a-z'’-]+(?:[ \t]+[A-Z][a-z'’-]+){1,3})\b/dgu,'PERSON','Multi-part introduction · verify',15)
 add(/\b(?:[Mm]y (?:company|employer|college|school|university)|[Ii] (?:work|study) at|(?:works|studies) at)\s*(?:is\b|was\b|[:=])?\s+([A-Z][\w&-]*(?:[ \t]+[A-Z][\w&-]*){0,4})/dgu,'ORG','Work or education affiliation',19)
 add(/\b(?:my (?:home town|hometown|city|native place)|i (?:was born|reside|work|study) in|i am from|i['’]m from|i moved to)\s*(?:is\b|was\b|[:=])?\s+([\p{L}\p{M}]+)/dgiu,'CITY','Personal location',14,x=>!skip.test(x))
 add(/\b(?:nenu|main|mai)\s+([\p{L}\p{M}]+)\s+(?:lo|mein|me)\b/dgiu,'CITY','Personal location',14)
 add(/(?:నేను|मैं)\s+([\p{L}\p{M}]+\u200c?)\s*(?:లో|में)/dgu,'CITY','Personal location',14)
 add(/(?:నా స్నేహితుడు|నా అన్న|मेरे दोस्त का नाम|मेरी बहन का नाम)\s+([\p{L}\p{M}]+)/dgu,'PERSON','Personal relationship',14)
 add(/\b(?:flat|apartment|house no\.?|door no\.?)\s+(\d[\w/-]*(?:,\s*[\p{L}\p{M}\d -]+){1,4})/dgiu,'ADDRESS','Detailed street address · review boundary',42)
 add(/\b(?:my|our|his|her|their) (?:neighbou?rhood|locality|suburb|district|village|area)\s*(?:is\b|was\b|[:=])?\s+([\p{L}\p{M}]+(?:[ -][A-Z][a-z]+)?)/dgu,'AREA','Private locality',22)
 add(/\b(?:My|Our|His|Her|Their) (?:neighbou?rhood|locality|suburb|district|village|area)\s*(?:is\b|was\b|[:=])?\s+([\p{L}\p{M}]+(?:[ -][A-Z][a-z]+)?)/dgu,'AREA','Private locality',22)
 add(/\b(?:name (?:printed |listed |shown )?on (?:my |the )?(?:[\w-]+ ){0,3}(?:card|badge|certificate|license|licence|passport|application|id|document|file|form|record|ticket)|(?:my |the )?(?:library card|work badge|membership badge|membership card|staff badge|name tag|identity card|certificate|passport|student card|employee badge|id card))\s+(?:reads|shows|says|lists|is|was|bears|has the name)\s*[:=]?\s*["“]?([\p{L}\p{M}'’-]+(?:[ \t]+(?!(?:and|but|on|as|which|for|from|in|with|is|was|to|please|can|my)\b)[\p{L}\p{M}'’-]+){0,3})/dgiu,'PERSON','Name on a document · check spelling',24,x=>!skip.test(x))
 add(/\b(?:his|her|their|vaadi|vadi|aame|ame|tana|uska|uski|unke|mere dost ka)\s+(?:insta(?:gram)?|ig|facebook|telegram|github|snap(?:chat)?)\s+(?:id|username|handle|user name)\s*(?:is\b|was\b|[:=])?\s*(@?[\p{L}\p{M}\d_]+(?:[.-][\p{L}\p{M}\d_]+)*)/dgiu,'USERNAME','Third-party social account',34,x=>!skip.test(x)&&!/^(?:locked|lost|hacked|blocked|deleted|suspended|disabled)$/i.test(x))
 add(/\b(?:my|our|his|her|their)\s+(?:project\s+|team\s+|academic\s+)?(?:advisor|adviser|mentor|roommate|supervisor|tutor|teammate|coordinator|landlord|project lead|leader|lead|professor|coach|principal|neighbour|neighbor|assistant|representative)(?:['’]s name)?\s+(?:(?:is|was|named|called)\s+)?([\p{L}\p{M}'’-]+)/dgiu,'PERSON','Named relationship · verify',14,v=>!skip.test(v)&&!/^(?:emailed|called|taught|replied|asked|wants|said|told|will|needs|has|lives|gave|sent|called|wrote|helps|speaks|teaches|was|left|met|visited|arrived|unavailable|available|unknown)$/i.test(v))
 add(/\b(?:address it to|registered (?:under|as)|listed as|known to (?:everyone|my friends) as|goes by(?: the name(?: of)?)?|the name is|people call (?:him|her|me)|(?:his|her|my) nickname is|name on file(?: is|:))\s+([\p{L}\p{M}'’-]+)/dgiu,'PERSON','Name or alias',17,v=>!skip.test(v)&&!/^(?:bus|car|train|the|an|private|invalid|incorrect|wrong|public)$/i.test(v))
 add(/\b(?:my|her|his|their|our)\s+(?:preferred |previous |old |current )?(?:login|profile name|social handle|account id|screen name)\s+(?:is|was|:)\s*(@?[\w]+(?:[.-]\w+)*)/dgi,'USERNAME','Login or profile name',34,v=>!/^(?:compromised|locked|lost|private|unavailable|invalid|broken|disabled|incorrect|not|new)$/i.test(v))
 add(/\b(?:[Ii] work for|[Ss]he works for|[Hh]e works for|[Ee]mployed by)\s+([A-Z][\w&-]*(?:[ \t]+[A-Z][\w&-]*){0,3})/dgu,'ORG','Employer',19)
 return result
}
