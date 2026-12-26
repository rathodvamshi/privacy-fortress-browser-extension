import model from './attention.mjs'

const plus=(a,b)=>a.map((v,i)=>v+b[i])
function mul(x,M){
 const out=new Array(M[0].length).fill(0)
 for(let i=0;i<x.length;i++)for(let j=0;j<out.length;j++)out[j]+=x[i]*M[i][j]
 return out
}
function norm(x){
 const mu=x.reduce((s,v)=>s+v,0)/x.length
 const sd=Math.sqrt(x.reduce((s,v)=>s+(v-mu)**2,0)/x.length+1e-5)
 return x.map(v=>(v-mu)/sd)
}
function soft(x){
 const max=Math.max(...x),exp=x.map(v=>Math.exp(v-max)),sum=exp.reduce((s,v)=>s+v,0)
 return exp.map(v=>v/sum)
}
export function infer(ids,weights=model){
 const P=weights.params
 const x=[],slot=plus(P.E[ids[8]],P.pos[8])
 for(let i=0;i<17;i++)if(ids[i])x.push(plus(P.E[ids[i]],P.pos[i]))
 const q=mul(slot,P.Q)
 const scores=x.map(row=>mul(row,P.K).reduce((s,v,i)=>s+v*q[i],0)/Math.sqrt(q.length))
 const z=mul(mul(soft(scores),x),P.V)
 const h=norm(plus(slot,mul(z,P.O)))
 const g=norm(plus(h,mul(mul(h,P.A).map(v=>Math.max(0,v)),P.B)))
 return soft(plus(mul(g,P.W),P.bias))
}
function tokens(x){return x.normalize('NFC').toLowerCase().match(/[a-z0-9\u0900-\u0963\u0c00-\u0c7f]+/g)||[]}
export function predict(left,right,weights=model){
 const a=tokens(left).slice(-8),b=tokens(right).slice(0,8)
 const ids=Array(17).fill(0)
 let known=0
 ;[...a,'SLOT',...b].forEach((t,i)=>{
  const id=Object.hasOwn(weights.vocab,t)?weights.vocab[t]:1
  ids[i+8-a.length]=id
  if(id!==1&&t!=='SLOT')known++
 })
 const p=infer(ids,weights),score=Math.max(...p)
 return {intent:weights.labels[p.indexOf(score)],score,known}
}
