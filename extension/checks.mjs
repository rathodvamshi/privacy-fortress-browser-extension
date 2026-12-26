import weights from './check-weights.mjs'
import unicode from './unicode-weights.mjs'
export function policy(left,right,type){
 const words=s=>s.toLowerCase().match(/[a-z0-9\u0900-\u097f\u0c00-\u0c7f]+/g)||[]
 const seq=[...words(left.slice(-150)).slice(-7),'#',...words(right.slice(0,120)).slice(0,5)]
 const f=Object.create(null)
 f['t'+type]=1
 seq.forEach((w,j)=>{
  f['w'+w]=f[type+'='+w]=1
  for(let i=0;i<w.length-2;i++)f['c'+w.slice(i,i+3)]=1
  if(j)f[seq[j-1]+' '+w]=1
 })
 return predict('unicode',f)
}
function predict(name,features){
 const {labels,bias,w}=name==='unicode'?unicode:weights[name],s=bias.slice()
 for(const [key,x] of Object.entries(features)){
  if(Object.hasOwn(w,key))w[key].forEach((v,i)=>s[i]+=v*x)
 }
 const best=Math.max(...s)
 return {label:labels[s.indexOf(best)],score:1/s.reduce((v,x)=>v+Math.exp(x-best),0)}
}
export function assess(text,m,legacy=false){
 const f={['type='+m.type]:1},words=x=>x.toLowerCase().match(/[a-z0-9]+/g)||[]
 const l=text.slice(Math.max(0,m.start-150),m.start).split(/[;.!?\n]/).pop()
 const r=text.slice(m.end,m.end+120).split(/[;.!?\n]/)[0]
 for(const [side,tokens] of [['l',words(l).slice(-7).reverse()],['r',words(r).slice(0,5)]]){
  tokens.forEach((x,i)=>{f[side+x]=1;f[side+i+'='+x]=1})
 }
 const owner=predict('owner',f),decision=legacy?predict('policy',f):policy(l,r,m.type)
 if(legacy){m.oldLabel=decision.label;if(/[a-z]/i.test(l+r)&&decision.score>.9)m.policyHint=decision.label;return}
 if(owner.score>.94&&owner.label!=='unknown'&&/\b(?:my|our|mera|meri|naa|na|i am|i go by)\b/i.test(l)&&['PERSON','USERNAME','EMAIL','PHONE','ACCOUNT'].includes(m.type)){
  m.ownerHint=owner.label
  m.why+=' · Possible role: '+owner.label
 }
 if(decision.score>.90){
  m.policyHint=decision.label
  if(m.action==='keep'&&['MASK','REVIEW'].includes(decision.label))m.why+=' · Privacy model requests review'
 }
}
export function verify(text,rows,output){
 let expected=text
 for(let i=rows.length-1;i>=0;i--){
  const m=rows[i]
  if(m.action==='keep')continue
  const replacement=m.action==='bank'?m.value.substring(0,4):m.action==='domain'?m.value.substring(m.value.indexOf('@')+1):m.label
  expected=expected.substring(0,m.start)+replacement+expected.substring(m.end)
 }
 if(expected===output)return null
 const words=x=>x.match(/\[[A-Z_0-9]+\]|[a-zA-Z0-9]+/g)||[]
 const a=words(expected),b=words(output),counts=new Map()
 for(const x of b)counts.set(x,(counts.get(x)||0)+1)
 const lost=a.filter(x=>{if(!counts.get(x))return true;counts.set(x,counts.get(x)-1);return false})
 const kind=predict('change',{lost:lost.length,added:b.length-a.length+lost.length,label:lost.filter(x=>x.startsWith('[')).length,digit:lost.filter(x=>/^\d+$/.test(x)).length,neg:lost.filter(x=>['not','never','no'].includes(x)).length,order:+(!lost.length&&a.length===b.length&&a.some((x,i)=>x!==b[i]))})
 return 'Unexpected output change ('+(kind.label==='same'?'format or text':kind.label)+'). Scan again.'
}
export function extra(text){
 const rows=[]
 for(const [type,pattern] of [
  ['USERNAME',/\b(?:i go by|i use|you can find me as|i am|i['’]m)\s+@?([\w][\w.-]{1,39})(?=\s+on\s+(?:ig|insta(?:gram)?|github|discord|snapchat|twitter|telegram)\b)/gi],
  ['USERNAME',/\b(?:find me on (?:ig|insta(?:gram)?|github|discord) as|on (?:insta(?:gram)?|ig) i go by|i post under the handle|my old (?:ig|insta) handle was)\s+@?([\w][\w.-]{1,39})/gi],
  ['PERSON',/\b(?:[Tt]he badge on my desk says|[Mm]y (?:id )?badge (?:says|reads)|[Gg]har pe sab|[Gg]har par mujhe)\s+(\p{Lu}[\p{L}\p{M}'-]{1,39})(?=\s*(?:bulate|kehte|[,!.?]|$))/gu],
  ['PERSON',/\b[Ii] (?:answer to|go by the name of)\s+(\p{Lu}[\p{L}\p{M}'-]{1,39})(?=\s*(?:at work|at school|[,!.?]|$))/gu],
  ['PERSON',/\b[Mm]y (?:neighbou?r|lab partner|roommate|flatmate|teammate|classmate|supervisor|coworker|frd|friend|cousin)(?:'s)?\s+(?:goes by|is named|is called|name is|is)\s+(\p{Lu}[\p{L}\p{M}'-]{1,39})(?=\s*(?:[,!.?]|$))/gu]
 ]){
  for(const m of text.matchAll(pattern)){
   const value=m[1].replace(/\.+$/,'')
   if(!value||/^(?:unknown|private|disabled|locked|away|late|missing|online|offline|here|there|unavailable|busy|not|gone|sick)$/i.test(value))continue
   const start=m.index+m[0].length-m[1].length
   rows.push({start,end:start+value.length,value,type,rank:12,why:'Introduction cue',review:'Check the spelling and boundary of this introduction.'})
  }
 }
 return rows
}
