import model from './span-weights.mjs'
const boundary='NONEBOUNDARY'
export function propose(text){
 const words=[...text.matchAll(/[\w\u0900-\u0963\u0c00-\u0c7f]+(?:[.'’-][\w\u0900-\u0963\u0c00-\u0c7f]+)*/gu)]
 const lower=words.map(m=>m[0].toLowerCase())
 const out=[]
 for(let i=0;i<words.length;i++){
  const w=words[i][0],start=words[i].index
  if(w.length<2||w.length>80||!/\p{L}/u.test(w))continue
  const [a,b,c]=[1,2,3].map(j=>lower[i-j]??boundary)
  const [d,e,f]=[1,2,3].map(j=>lower[i+j]??boundary)
  const shape=/[0-9_.]/.test(w)?'digit':/^\p{Lu}/u.test(w)?'title':'other'
  const features=['shape='+shape,'short='+Number(w.length<=2),'left='+a,'right='+d,'l2='+b,'r2='+e,'l3='+c,'r3='+f,
     'pre='+a+' '+b,'post='+d+' '+e,'both='+a+' '+d,'form='+a+' '+shape,'back='+d+' '+shape]
  const scores=model.bias.slice()
  for(const key of features){
   const weights=model.weights[key]
   if(weights)for(let j=0;j<scores.length;j++)scores[j]+=weights[j]
  }
  const max=Math.max(...scores),type=model.labels[scores.indexOf(max)]
  if(type==='NONE')continue
  const score=1/scores.reduce((s,x)=>s+Math.exp(x-max),0)
  out.push({start,end:start+w.length,value:w,score,type,rank:4,why:'Learned context · verify',review:'Check the suggested detail and its boundaries.'})
 }
 return out
}
export function supplement(text,existing){
 const taken=new Uint8Array(text.length)
 for(const m of existing)taken.fill(1,m.start,m.end)
 const result=[]
 for(const m of propose(text)){
  if(m.score<.90||taken.subarray(m.start,m.end).includes(1))continue
  if(/^(?:लोग|है|family|a|an|are|the|is|was|were|i|you|we|it|me|my|his|her|and|to|in|at|from|by|for|this|that|please|here|there|what|where|when|why|how|who|he|she|name|friend|frd|brother|sister|very|really|private|not|unknown|new|currently|tomorrow|user|account|looked|taken|going|working|managed|hacked|locked|deleted|lost|banned|disabled|changed|suspended|handled|after|over|help|support|settings|hai|hu|lo|ka|ki|ko|peru|नाम|है|నా|పేరు)$/iu.test(m.value))continue
  if(/^\s+(?:after|over|care of|by)\b/i.test(text.slice(m.end))&&m.type==='USERNAME')continue
  if(m.type==='USERNAME'){
   const before=text.slice(Math.max(0,m.start-65),m.start)
   if(!/\b(?:social|posts as|username|handle|instagram|insta|ig|snapchat|github|telegram|profile|twitter|discord|user id|account)\b/i.test(before))continue
   if(/https?:\/\/$/i.test(before)||/^[\w-]+\.(?:com|net|org|io|in)$/i.test(m.value))continue
  }
  if(m.type!=='USERNAME'&&/[\d_]/.test(m.value))continue
  if(/(?:meaning of|what does|pronounce|spell|explain)(?: the name)?\s*$/i.test(text.slice(Math.max(0,m.start-48),m.start)))continue
  result.push(m)
 }
 return result
}
