// Resolve boundaries before repeated-mention matching. Never expand a keep
// decision to a larger merged span.
const areas=/^(?:Indiranagar|Koramangala|Whitefield|Jayanagar|HSR Layout|Malleshwaram|Marathahalli|Madhapur|Gachibowli|Banjara Hills|Jubilee Hills|Kondapur|Ameerpet|Bandra|Andheri|Powai|Adyar|Velachery|Baner|Hauz Khas)$/i
const local=/\b(?:near\s+(?:me|my home|my place)|nearby|in my (?:area|neighbou?rhood)|walking distance|around me)\b/i
import weights from './continuation.mjs'
import {features} from './boundary.mjs'
const name=/^\p{L}[\p{L}\p{M}’'-]+/u
const stop=/^(?:I|My|From|In|At|And|The|For|Is|Was|To|Will|Please|Dr|Mr|Ms|Mrs|Today|Yesterday|Here|Can|Suggest|Help|Tell|Write|India|This|Who|With|What|How|Which|Doctor|Sir|Madam)$/i
export function refine(text,raw){
 function add(start,value,type,why,rank,props={}){
  raw.push({start,end:start+value.length,value,type,why,rank,...props})
 }
 for(const m of text.matchAll(/\b(\d{1,3})(?=[ -]+(?:years?|yrs?)[ -]+old\b|\s*yo\b)/gi)){
  if(+m[1]<=125)add(m.index,m[1],'AGE','Age in years',20)
 }
 for(const m of text.matchAll(/\b(?:dr|mr|mrs|ms|prof)\.?[ \t]+([\p{L}][\p{L}\p{M}'’-]*)/dgiu)){
  const start=m.indices[1][0]
  if(stop.test(m[1])||/^(?:is|was|has|said|called|told|name|and|appointment)$/i.test(m[1]))continue
  for(let i=raw.length-1;i>=0;i--){
   const r=raw[i]
   if(r.type==='PERSON'&&!r.manual&&r.start===m.index&&r.end<=start)raw.splice(i,1)
  }
  add(start,m[1],'PERSON','Name following title',35,{titled:true})
 }
 for(const r of raw){
  if(r.type!=='PERSON'||r.manual)continue
  const cue=text.slice(Math.max(0,r.start-70),r.start)
  const introduced=r.titled||/(?:\b(?:i['’]m|i am|my name is|my name['’]s|friend|frnd|frd|freind|roommate|uncle|aunt|coach|mother|father|teacher|doctor|cousin|brother|sister|mentor|classmate|colleague|partner|teammate|manager|name|naam|peru|named|called)|नाम|పేరు)(?:\s+(?:is|was|hai))?\s*[:=-]?\s+$/iu.test(cue)
  if(!introduced&&!r.relation)continue
  for(let i=0;i<3;i++){
   const gap=text.slice(r.end).match(/^[ \t]+/)?.[0]
   if(!gap)break
   const next=r.end+gap.length,part=text.slice(next).match(name)?.[0]
   if(!part||stop.test(part)||raw.some(x=>x.type!=='PERSON'&&x.start<=next&&x.end>next))break
   const after=text.slice(next+part.length,next+part.length+80)
   const keys=features(r.value,part,after)
   if(keys.includes('stop=true')||keys.includes('same=false')||/^[@_0-9]/.test(after))break
   const score=1/(1+Math.exp(-keys.reduce((s,k)=>s+(weights[k]||0),0)))
   const uncertain=score<.8
   if(uncertain&&(i||/\s/.test(r.value)||score<.2||/(?:ed|ing|s)$/i.test(part)||/^(?:left|lost|won|paid|owes|lent|bought|ate|ran|gave|got|back|today|just|only|recently)$/i.test(part)||keys.includes('tail=word')))break
   r.boundaryScore=score
   if(uncertain)r.review='Possible lowercase surname. Verify the name boundary.'
   r.end=next+part.length
   r.value=text.slice(r.start,r.end)
  }
 }
 if(!local.test(text))return
 for(const r of [...raw]){
  if(r.type!=='ADDRESS'||r.manual||r.locked)continue
  const m=/,\s*([^,\d]+?),\s*([^,\d]+?)(?:\s*,?\s+|\s*-\s*)([1-9]\d{5})\s*$/d.exec(r.value)
  if(!m||!areas.test(m[1]))continue
  const at=i=>r.start+m.indices[i][0]
  const city=raw.find(x=>x.type==='CITY'&&x.start===at(2)&&x.end===at(2)+m[2].length)
  if(!city)continue
  r.end=r.start+m.index
  r.value=text.slice(r.start,r.end)
  city.coarse=city.value
  add(at(1),m[1],'AREA','Nearby search',46,{coarse:m[1]})
  add(at(3),m[3],'PINCODE','Residential postal code',48)
 }
}
export function personalize(r){
 if(r.locked||r.manual)return
 if(r.type==='AGE'&&/^\d{1,3}$/.test(r.value)&&+r.value<=125){
  r.action='keep';r.why='Age in years · visible in Smart mode'
 }
 if(['CITY','AREA'].includes(r.type)&&r.coarse===r.value){
  r.action='keep';r.why='Nearby search · approximate location visible'
 }
 if(r.type==='PERSON'&&r.titled){r.action='mask';r.why='Name following title'}
}
