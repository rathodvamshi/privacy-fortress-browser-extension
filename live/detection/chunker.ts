type ChunkItem={id:string,start:number,end:number,text:string,hash:string}
type ChunkCacheEntry={spans:RawSpan[],ts:number}

const CHUNK_CACHE_MAX=256
const CHUNK_MAX_CHARS=900
const CHUNK_OVERLAP_CHARS=120
const sentenceCache=new Map<string,ChunkCacheEntry>()

function chunkHash(text:string,labelsKey:string):string{
 let h=2166136261
 const s=labelsKey+'|'+text
 for(let i=0;i<s.length;i++){
  h^=s.charCodeAt(i)
  h=Math.imul(h,16777619)
 }
 return (h>>>0).toString(36)+':'+text.length
}

function getCachedChunkSpans(hash:string):RawSpan[]|null{
 const hit=sentenceCache.get(hash)
 if(!hit)return null
 hit.ts=Date.now()
 return hit.spans.map(s=>({...s}))
}

function setCachedChunkSpans(hash:string,spans:RawSpan[]){
 if(sentenceCache.size>=CHUNK_CACHE_MAX){
  let oldestKey='',oldestTs=Infinity
  for(const [k,v] of sentenceCache.entries()){
   if(v.ts<oldestTs){oldestTs=v.ts;oldestKey=k}
  }
  if(oldestKey)sentenceCache.delete(oldestKey)
 }
 sentenceCache.set(hash,{spans:spans.map(s=>({...s})),ts:Date.now()})
}

function clearSentenceCache(){
 sentenceCache.clear()
}

// Splits text into sentence/paragraph chunks with sliding-window overlap for very long lines.
// Preserves exact original UTF-16 [start, end) offsets so highlights never shift.
function splitIntoChunks(text:string,labelsKey='default'):ChunkItem[]{
 const out:ChunkItem[]=[]
 if(!text||!text.trim())return out
 const pushWindow=(start:number,end:number)=>{
  if(end<=start)return
  const slice=text.slice(start,end)
  if(!slice.trim())return
  if(end-start<=CHUNK_MAX_CHARS){
   const hash=chunkHash(slice,labelsKey)
   out.push({id:start+'-'+end,start,end,text:slice,hash})
   return
  }
  let pos=start
  while(pos<end){
   let wEnd=Math.min(end,pos+CHUNK_MAX_CHARS)
   if(wEnd<end){
    const ws=text.lastIndexOf(' ',wEnd)
    if(ws>pos+CHUNK_MAX_CHARS*0.5)wEnd=ws
   }
   const winText=text.slice(pos,wEnd)
   if(winText.trim()){
    out.push({id:pos+'-'+wEnd,start:pos,end:wEnd,text:winText,hash:chunkHash(winText,labelsKey)})
   }
   if(wEnd>=end)break
   pos=Math.max(pos+1,wEnd-CHUNK_OVERLAP_CHARS)
  }
 }
 let segStart=0
 const boundary=/(?:[.!?]+(?:\s+|$)|\r?\n+)/g
 for(const m of text.matchAll(boundary)){
  const segEnd=(m.index??0)+m[0].length
  pushWindow(segStart,segEnd)
  segStart=segEnd
 }
 if(segStart<text.length)pushWindow(segStart,text.length)
 return out
}
