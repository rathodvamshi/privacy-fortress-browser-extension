type Entry={label:string,value:string,type:string,id:string,role:string}
type Scope={entries:Entry[],chats:Record<string,string[]>,ignored:{value:string,chat:string}[],custom:string[],next:Record<string,number>,live:boolean,enabled:boolean,global:boolean,strictLabels:boolean,hint:boolean,showUnmasked:boolean}
function fresh():Scope{return {entries:[],chats:{},ignored:[],custom:[],next:{},live:true,enabled:true,global:true,strictLabels:false,hint:false,showUnmasked:true}}
function norm(s:string){return s.normalize('NFKC').trim().toLowerCase()}
function promote(s:Scope,from:string,to:string){
 if((!from.startsWith('pending:')&&!from.startsWith('chat:local-'))||!to.startsWith('chat:'))return
 if(s.chats[from]){s.chats[to]=[...new Set([...(s.chats[to]||[]),...s.chats[from]])];delete s.chats[from]}
 for(const i of s.ignored)if(i.chat===from)i.chat=to
}
function forget(s:Scope,chat:string){
 delete s.chats[chat]
 s.ignored=s.ignored.filter(i=>i.chat!==chat)
 const used=new Set(Object.values(s.chats).flat())
 s.entries=s.entries.filter(e=>used.has(e.label))
}
function active(s:Scope,chat:string,rows:any[]){
 if(!s.ignored.length)return rows.filter(r=>r.action!=='keep'||r.manual)
 const skip=new Set()
 for(const i of s.ignored)if(!i.chat||i.chat===chat)skip.add(i.value)
 return rows.filter(r=>(r.action!=='keep'||r.manual)&&!skip.has(r.value))
}
function entryTag(type:string){return type.toLowerCase().replace(/_/g,'')}
function entryIdentity(r:any){
 const tag=entryTag(r.type)
 return tag+'|'+(['PERSON','CITY','AREA','ORG','USERNAME'].includes(r.type)?norm(r.value):String(r.value).trim())
}
function protect(s:Scope,chat:string,text:string,rows:any[],labelCodes?:Record<string,string>){
 let output='',last=0
 const used=new Map(),links=s.chats[chat]??=[],first=!links.length
 for(const r of rows){
  if(r.start<last||text.slice(r.start,r.end)!==r.value)throw Error('Stale span')
  const tag=entryTag(r.type)
  const id=entryIdentity(r)
  const role=r.relation||''
  let e=s.entries.find(x=>x.id===id&&x.role===role&&!text.includes(x.label)&&(!used.has(x.label)||used.get(x.label)===r.label))
  if(!e){
   const candidates=s.entries.filter(x=>x.id===id&&(!role||!x.role)&&!text.includes(x.label)&&!used.has(x.label))
   if(candidates.length===1)e=candidates[0]
  }
  if(!e){
   if(s.entries.length>=1500)throw Error('Clear model memory')
   const preset=labelCodes?.[id+'|'+role]
   let label
   if(preset){
    const base=Number(preset)
    const taken=new Set(s.entries.map(x=>x.label))
    let step=0
    do{
     const n=((base-100000+step)%900000)+100000
     label=s.strictLabels?'[[PII:'+tag+'_'+n+']]':'['+tag+n+']'
     step++
    }while((text.includes(label)||taken.has(label))&&step<900000)
   }else{
    do{
     const n=s.next[tag]=(s.next[tag]||0)+1
     label=s.strictLabels?'[[PII:'+tag+'_'+n+']]':'['+tag+n+']'
    }while(text.includes(label))
   }
   e={id,label,value:r.value,type:r.type,role}
   s.entries.push(e)
  }
  used.set(e.label,r.label)
  if(!links.includes(e.label))links.push(e.label)
  output+=text.slice(last,r.start)+e.label
  last=r.end
 }
 output+=text.slice(last)
 if(links.length)s.chats[chat]=links
 return first&&s.hint&&rows.length?'Keep bracketed placeholders verbatim in your reply.\n'+output:output
}
function restore(s:Scope,chat:string,text:string){
 const linked=s.chats[chat]||[]
 const map=new Map(s.entries.filter(e=>s.global||linked.includes(e.label)).map(e=>[e.label,e.value]))
 return text.replace(/`{3}[\s\S]*?(?:`{3}|$)|`[^`\n]*(?:`|$)|\[\[PII:[a-z]+_\d+\]\]|\[[a-z]+\d+\]/g,t=>map.get(t)??t)
}
