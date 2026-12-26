import {scan,render} from './engine.mjs'
const allowed=new Set(['PERSON','CITY','USERNAME'])
const now=()=>Date.now()
export class Conversation{
 constructor(clock=now){this.clock=clock;this.clear()}
 clear(){this.saved=new Map();this.counts={};this.last=[];this.turns=0;this.until=0}
 expire(){if(this.turns&&this.clock()>=this.until){this.clear();return true}return false}
 preview(text,manual=[]){
  if(this.expire())throw Error('Conversation expired. Review the draft again.')
  const hits=[],seen=new Set()
  if(!this.turns)return scan(text,manual)
  for(const {value,type} of this.saved.values()){
   if(seen.has(value)||value.length<2)continue
   seen.add(value)
   const pattern=value.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')
   for(const m of text.matchAll(new RegExp('(?<![\\p{L}\\p{M}\\p{N}_])'+pattern+'(?![\\p{L}\\p{M}\\p{N}_])','giu'))){
    hits.push({type,start:m.index,end:m.index+m[0].length,value:m[0],rank:3,why:'Previous turn · verify match',review:'Check matches carried over from earlier messages.'})
    if(hits.length>400)throw Error('Too many matches. Split the draft.')
   }
  }
  const rows=scan(text,manual,hits,this.last)
  const used=new Set(),mapping=new Map(),counts={...this.counts}
  for(const r of rows){
   const local=r.label
   if(!mapping.has(local)){
    let label
    const matches=[...this.saved.values()].filter(x=>x.type===r.type&&x.value===r.value)
    const exact=matches.filter(x=>x.relation===r.relation)
    if(!r.unresolved&&!r.relation?.startsWith('another/')&&!/\banother\s+$/i.test(text.slice(Math.max(0,r.start-15),r.start))){
     if(exact.length===1&&matches.length===1)label=exact[0].label
     else if(exact.length===1&&r.relation)label=exact[0].label
     else if(matches.length===1&&(!r.relation||!matches[0].relation))label=matches[0].label
    }
    if(label&&(used.has(label)||text.includes(label)))label=null
    if(!label){
     do{counts[r.type]=(counts[r.type]||0)+1;label='['+r.type+'_'+counts[r.type]+']'}while(text.includes(label)||used.has(label))
     if(matches.length)r.review='Identity is ambiguous across turns. Verify the separate label.'
    }
    used.add(label);mapping.set(local,label)
   }
   r.label=mapping.get(local)
   if(r.type==='PERSON')r.originalLabel=r.label
  }
  return rows
 }
 commit(text,rows){
  if(this.expire())throw Error('Session expired. Review again.')
  const p=render(text,rows)
  if(p.issues.length||!p.output.trim())throw Error('Review the draft before continuing.')
  const next=new Map(this.saved),counts={...this.counts},last=new Map()
  for(const r of rows){
   if(r.action!=='mask')continue
   counts[r.type]=Math.max(counts[r.type]||0,Number(r.label.match(/_(\d+)\]$/)[1]))
   if(!allowed.has(r.type)||r.locked)continue
   const old=next.get(r.label)
   if(old&&old.value!==r.value)throw Error('Conflicting label. Check the name or start a new conversation.')
   const entry={label:r.label,value:r.value,type:r.type,relation:old?.relation||r.relation}
   next.set(r.label,entry)
   if(r.type==='PERSON'&&entry.relation!=='self')last.set(r.label,entry)
  }
  if(next.size>100)throw Error('100 labels reached. Start a new conversation.')
  this.saved=next;this.counts=counts;this.last=last.size?[...last.values()]:[];this.turns++;this.until=this.clock()+1800000
 }
 restore(reply,rows=[]){
  if(this.expire())throw Error('Conversation expired.')
  const map=new Map(this.saved)
  for(const r of rows)if(r.action==='mask'&&allowed.has(r.type)&&!r.locked)map.set(r.label,r)
  return reply.replace(/\[[A-Z_]+_\d+\]/g,k=>map.get(k)?.value??k)
 }
}
