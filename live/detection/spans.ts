type RawSpan={
 start:number,
 end:number,
 value:string,
 type:string,
 score:number,
 source:'gliner'|'engine'|'custom'|'remembered',
 why?:string,
 locked?:boolean,
 action?:string,
 relation?:string,
 manual?:boolean,
 review?:string
}

const GLINER_LABEL_MAP:Record<string,string>={
 'person':'PERSON',
 'name':'PERSON',
 'first name':'PERSON',
 'last name':'PERSON',
 'full name':'PERSON',
 'city':'CITY',
 'location':'CITY',
 'place':'CITY',
 'address':'ADDRESS',
 'street address':'ADDRESS',
 'email':'EMAIL',
 'email address':'EMAIL',
 'phone':'PHONE',
 'phone number':'PHONE',
 'mobile number':'PHONE',
 'password':'SECRET',
 'passcode':'SECRET',
 'api key':'SECRET',
 'secret':'SECRET',
 'access token':'SECRET',
 'private key':'SECRET',
 'otp':'SECRET',
 'bank account':'ACCOUNT',
 'account number':'ACCOUNT',
 'credit card':'CARD',
 'card number':'CARD',
 'ifsc':'IFSC',
 'pan':'PAN',
 'upi':'UPI',
 'national id':'ID',
 'tax id':'ID',
 'ssn':'ID',
 'date of birth':'DOB',
 'dob':'DOB',
 'username':'USERNAME',
 'user name':'USERNAME',
 'organization':'ORG',
 'company':'ORG'
}

const GLINER_MIN_SCORE=0.40

function normalizeSpanType(label:string):string{
 const raw=(label||'').trim().toLowerCase()
 return GLINER_LABEL_MAP[raw]||raw.toUpperCase().replace(/[^A-Z0-9_]+/g,'_')||'PRIVATE'
}

function mergeAndDedupeSpans(text:string,candidates:RawSpan[]):RawSpan[]{
 const valid:RawSpan[]=[]
 for(const c of candidates){
  if(!c||!Number.isInteger(c.start)||!Number.isInteger(c.end))continue
  if(c.start<0||c.end>text.length||c.end<=c.start)continue
  const value=text.slice(c.start,c.end)
  if(!value.trim())continue
  const score=typeof c.score==='number'&&Number.isFinite(c.score)?c.score:0.8
  if(c.source==='gliner'&&score<GLINER_MIN_SCORE)continue
  valid.push({...c,value,type:normalizeSpanType(c.type),score})
 }
 if(!valid.length)return []
 // Sort by start ascending, then priority (custom/locked > higher score > wider span)
 const priority=(s:RawSpan)=>s.source==='custom'?4:s.locked?3:s.source==='remembered'?1:2
 valid.sort((a,b)=>{
  if(a.start!==b.start)return a.start-b.start
  const pa=priority(a),pb=priority(b)
  if(pa!==pb)return pb-pa
  if(Math.abs(a.score-b.score)>0.05)return b.score-a.score
  return (b.end-b.start)-(a.end-a.start)
 })
 const merged:RawSpan[]=[]
 for(const cur of valid){
  const prev=merged.at(-1)
  if(!prev||cur.start>=prev.end){
   merged.push(cur)
   continue
  }
  const pa=priority(prev),pb=priority(cur)
  // Same entity type (e.g. PERSON "vamshi" inside PERSON "vamshi nayak"):
  // always prefer the full wider span unless the shorter one is custom or locked.
  const sameType=prev.type===cur.type
  const prevContainsCur=prev.start<=cur.start&&prev.end>=cur.end
  const curContainsPrev=cur.start<=prev.start&&cur.end>=prev.end
  const neitherPinned=pa<3&&pb<3
  if(sameType&&neitherPinned&&(prevContainsCur||curContainsPrev)&&((prev.end-prev.start)!==(cur.end-cur.start))){
   if(curContainsPrev)merged[merged.length-1]=cur
   continue
  }
  const prevWins=pa>pb||(pa===pb&&(prev.score>cur.score+0.05||(Math.abs(prev.score-cur.score)<=0.05&&(prev.end-prev.start)>=(cur.end-cur.start))))
  if(!prevWins){
   merged[merged.length-1]=cur
  }
 }
 // Join adjacent same-type PERSON tokens separated by a single space (e.g. "vamshi" + "nayak")
 const joined:RawSpan[]=[]
 for(const cur of merged){
  const prev=joined.at(-1)
  if(prev&&prev.type==='PERSON'&&cur.type==='PERSON'&&prev.source!=='custom'&&cur.source!=='custom'&&cur.start>prev.end){
   const gap=text.slice(prev.end,cur.start)
   if(/^[ \t]+$/.test(gap)){
    joined[joined.length-1]={
     ...prev,
     end:cur.end,
     value:text.slice(prev.start,cur.end),
     score:Math.max(prev.score,cur.score),
     source:prev.source==='gliner'||cur.source==='gliner'?'gliner':prev.source
    }
    continue
   }
  }
  joined.push(cur)
 }
 return joined
}
