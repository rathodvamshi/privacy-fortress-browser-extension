// Build an analysis-only view. UTF-16 offsets must match textarea selections.
const ignored=/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/u
const decimal=/\p{Nd}/u
const digits=new Map()
function digit(s){
 if(digits.has(s))return digits.get(s)
 const code=s.codePointAt(0)
 let start=code
 while(start>0&&decimal.test(String.fromCodePoint(start-1)))start--
 const d=String((code-start)%10)
 digits.set(s,d)
 return d
}
export function project(text){
 const starts=[],ends=[],chars=[]
 for(const m of text.matchAll(/[0-9]\ufe0f?\u20e3|./gsu)){
  const s=m[0]
  if(ignored.test(s))continue
  let unit=s
  if(s.endsWith('\u20e3')&&s.length>1)unit=s[0]
  else if(s.length===1&&s<'\u0080')unit=s
  else if(decimal.test(s))unit=digit(s)
  else if(/[\uff01-\uff5e\u3000\u00a0\u202f]/u.test(s))unit=s.normalize('NFKC')
  else if(/[\u2010-\u2014\u2212]/u.test(s))unit='-'
  for(let i=0;i<unit.length;i++){
   starts.push(m.index);ends.push(m.index+s.length);chars.push(unit[i])
  }
 }
 return {text:chars.join(''),starts,ends}
}
export function variants(source,detect,accessCodes){
 const rows=[]
 const view=/[^\x00-\x7f]/.test(source)?project(source):{text:source}
 const changed=view.text!==source
 function add(m){
  const start=changed?view.starts[m.start]:m.start
  const end=changed?view.ends[m.end-1]:m.end
  if(start==null||end==null||start>=end)return
  const value=source.slice(start,end)
  const transformed=value!==view.text.slice(m.start,m.end)
  rows.push({...m,start,end,value,variant:transformed||m.variant,review:'Verify the full boundary of this formatted detail.'})
 }
 if(changed){
  for(const m of detect(view.text).concat(accessCodes(view.text))){
   const a=view.starts[m.start],b=view.ends[m.end-1]
   if(source.slice(a,b)===view.text.slice(m.start,m.end)&&a===m.start&&source.slice(Math.max(0,a-40),a)===view.text.slice(Math.max(0,m.start-40),m.start))continue
   if(!m.locked&&!['PERSON','USERNAME','PHONE','EMAIL','UPI','ACCOUNT','CARD','ID','IFSC','PAN','AADHAAR','PINCODE','DOB','EMP_ID','STUDENT_ID','PASSPORT','REFERENCE','TXN_ID'].includes(m.type))continue
   add({...m,rank:m.rank+1})
  }
 }
 function matches(re,type,why,rank,filter=()=>true){
  for(const x of view.text.matchAll(re)){
   if(!filter(x[1]))continue
   const [start,end]=x.indices[1]
   add({start,end,type,why,rank,variant:true})
  }
 }
 const local='[a-z0-9_+%-]+(?:\\.[a-z0-9_+%-]+)*'
 const at='(?:[ \\t]{0,5}(?:\\( *at *\\)|\\[ *at *\\]|\\{at\\})[ \\t]{0,5}|[ \\t]{1,5}(?:at|@)[ \\t]{1,5}|@)'
 const dot='(?:\\.|[ \\t]{0,5}(?:\\( *dot *\\)|\\[ *dot *\\]|\\{dot\\})[ \\t]{0,5}|[ \\t]{1,5}dot[ \\t]{1,5})'
 const email=new RegExp('(?<![\\w.+%-])('+local+at+'(?:[a-z0-9-]+'+dot+'){1,10}[a-z]{2,24})(?![\\w-]|\\.[a-z])','dgi')
 matches(email,'EMAIL','Disguised email address',49,v=>/[(\[{]|\s/.test(v)&&(!/\s+at\s+/i.test(v)||/\bdot\b/i.test(v)||!(/^(?:me|him|her|us|them|you|work|arrived|met|meet|study|look|start|stay|staying|live|living|working|studying|arrive|is|be|starts|was|sale|price|held|ends|available)\s/i.test(v))))
 matches(/(?<![\d(])((?:\+?\d{1,3}[ .-]?)?\(\d{3,4}\)[ .-]?\d{3,4}[ .-]?\d{3,4})(?!\d)/dg,'PHONE','Phone with area code',49)
 matches(/(?:\b(?:whats ?app|mobile|phone|call me|contact|cell)|ఫోన్|మొబైల్|फोन|मोबाइल)(?:\s+(?:నంబర్|नंबर))?(?: me)?(?:\s+(?:on|at|is|no|number|no\.)){0,3}\s*[:=-]?\s*(\+?\d(?:[ /.-]?\d){8,14})(?!\d)/dgi,'PHONE','Phone number field',48)
 matches(/\b(?:bank\s+)?(?:account|acct|a\/c)(?:\s+(?:no\.?|number|is|was)){0,3}\s*[:=#-]?\s*(\d(?:[ /.-]?\d){5,19})(?!\d)/dgi,'ACCOUNT','Account number field',48)
 return rows
}
export function numericRepeat(output,rows){
 const locked=rows.filter(r=>r.locked&&/\p{Nd}/u.test(r.value))
 if(!locked.length)return false
 const compact=s=>project(s).text.replace(/[\s.\-/]/g,'')
 const visible=compact(output.replace(/\[[A-Z_]+_\d+\]/g,'|'))
 return locked.some(r=>{const x=compact(r.value);return /^\d{4,19}$/.test(x)&&visible.includes(x)})
}
