const CHUNK_CACHE_MAX=256
const CHUNK_MAX_CHARS=900
const CHUNK_OVERLAP_CHARS=120
const sentenceCache=new Map                        ()
function chunkHash(text       ,labelsKey       )       {
 let h=2166136261
 const s=labelsKey+'|'+text
 for(let i=0;i<s.length;i++){
  h^=s.charCodeAt(i)
  h=Math.imul(h,16777619)
 }
 return (h>>>0).toString(36)+':'+text.length
}
function getCachedChunkSpans(hash       )               {
 const hit=sentenceCache.get(hash)
 if(!hit)return null
 hit.ts=Date.now()
 return hit.spans.map(s=>({...s}))
}
function setCachedChunkSpans(hash       ,spans          ){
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
function splitIntoChunks(text       ,labelsKey='default')            {
 const out            =[]
 if(!text||!text.trim())return out
 const pushWindow=(start       ,end       )=>{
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
const GLINER_LABEL_MAP                      ={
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
function normalizeSpanType(label       )       {
 const raw=(label||'').trim().toLowerCase()
 return GLINER_LABEL_MAP[raw]||raw.toUpperCase().replace(/[^A-Z0-9_]+/g,'_')||'PRIVATE'
}
function mergeAndDedupeSpans(text       ,candidates          )          {
 const valid          =[]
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
 const priority=(s        )=>s.source==='custom'?4:s.locked?3:s.source==='remembered'?1:2
 valid.sort((a,b)=>{
  if(a.start!==b.start)return a.start-b.start
  const pa=priority(a),pb=priority(b)
  if(pa!==pb)return pb-pa
  if(Math.abs(a.score-b.score)>0.05)return b.score-a.score
  return (b.end-b.start)-(a.end-a.start)
 })
 const merged          =[]
 for(const cur of valid){
  const prev=merged.at(-1)
  if(!prev||cur.start>=prev.end){
   merged.push(cur)
   continue
  }
  const pa=priority(prev),pb=priority(cur)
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
 const joined          =[]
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
const GLINER_MODEL_ID='onnx-community/gliner_multi_pii-v1'
for(const fn of ['warn','error','log']         ){
 const orig=(console       )[fn]?.bind(console)
 if(typeof orig==='function'){
  (console       )[fn]=(...args      )=>{
   const first=typeof args[0]==='string'?args[0]:''
   if(first.includes('VerifyEachNodeIsAssignedToAnEp')||first.includes('[W:onnxruntime:'))return
   orig(...args)
  }
 }
}
const GLINER_LABELS=[
 'person','city','address','email','phone number',
 'password','api key','bank account','credit card',
 'national id','tax id','date of birth','username','organization'
]
const GLINER_LABELS_KEY=GLINER_LABELS.join(',')
let modelState           ='idle'
let modelProvider                       ='none'
let modelError=''
let downloadPct=0
let glinerInstance    =null
let initPromise                      =null
function getModelStatus(){
 return {
  state:modelState,
  modelId:GLINER_MODEL_ID,
  provider:modelProvider,
  error:modelError,
  progress:downloadPct,
  labels:GLINER_LABELS.length
 }
}
async function detectProvider()                         {
 try{
  const nav    =typeof navigator!=='undefined'?navigator:null
  if(nav?.gpu?.requestAdapter){
   const adapter=await nav.gpu.requestAdapter()
   if(adapter)return 'webgpu'
  }
 }catch{}
 return 'wasm'
}
const GLINER_CACHE_NAME='pf-gliner-model-v1'
const PARALLEL_CHUNKS=4
const MIN_RANGE_BYTES=8*1024*1024
const MAX_CHUNK_RETRIES=2
function chunkCacheKey(url       ,total       ,i       ){
 return url+'#pfchunk='+total+':'+i
}
async function cleanupChunkKeys(cache      ,url       ,total       ,count       ){
 for(let i=0;i<count;i++){
  try{await cache.delete(chunkCacheKey(url,total,i))}catch{}
 }
}
async function fetchRangeChunk(url       ,start       ,end       ,onProgress                 )                    {
 const expected=end-start+1
 let lastErr    =null
 for(let attempt=0;attempt<=MAX_CHUNK_RETRIES;attempt++){
  let chunkLoaded=0
  try{
   const r=await fetch(url,{
    headers:{Range:'bytes='+start+'-'+end},
    signal:typeof AbortSignal?.timeout==='function'?AbortSignal.timeout(120000):undefined
   })
   if(r.status!==206)throw Error('Range not honored ('+r.status+')')
   if(!r.body){
    const b=new Uint8Array(await r.arrayBuffer())
    if(b.length!==expected)throw Error('Range size mismatch')
    onProgress(b.length)
    return b
   }
   const chunkBuf=new Uint8Array(expected)
   const reader=r.body.getReader()
   while(true){
    const {value,done}=await reader.read()
    if(done)break
    if(value){
     if(chunkLoaded+value.length>expected)throw Error('Range overflow')
     chunkBuf.set(value,chunkLoaded)
     chunkLoaded+=value.length
     onProgress(value.length)
    }
   }
   if(chunkLoaded!==expected)throw Error('Incomplete range chunk')
   return chunkBuf
  }catch(err    ){
   if(chunkLoaded>0)onProgress(-chunkLoaded)
   lastErr=err
   if(attempt<MAX_CHUNK_RETRIES&&String(err?.message||'').includes('Range not honored'))throw err
   if(attempt<MAX_CHUNK_RETRIES)await new Promise(res=>setTimeout(res,400*(attempt+1)))
  }
 }
 throw lastErr||Error('Chunk download failed')
}
async function streamDownload(url       )                    {
 const res=await fetch(url,{signal:typeof AbortSignal?.timeout==='function'?AbortSignal.timeout(180000):undefined})
 if(!res.ok)throw Error('Model download failed ('+res.status+')')
 const total=Number(res.headers.get('content-length')||0)
 if(!res.body||!total){
  const buf=await res.arrayBuffer()
  downloadPct=100
  return new Uint8Array(buf)
 }
 const out=new Uint8Array(total)
 const reader=res.body.getReader()
 let loaded=0
 while(true){
  const {value,done}=await reader.read()
  if(done)break
  if(value){
   if(loaded+value.length>out.length)throw Error('Model stream exceeded expected size')
   out.set(value,loaded)
   loaded+=value.length
   downloadPct=Math.min(99,Math.round((loaded/total)*100))
  }
 }
 if(loaded!==total)throw Error('Incomplete model download ('+loaded+'/'+total+')')
 downloadPct=100
 return out
}
async function parallelDownload(url       ,cache            )                    {
 try{
  const head=await fetch(url,{method:'HEAD',signal:typeof AbortSignal?.timeout==='function'?AbortSignal.timeout(15000):undefined})
  const total=Number(head.headers.get('content-length')||0)
  const accept=(head.headers.get('accept-ranges')||'').toLowerCase()
  if(!head.ok||!accept.includes('bytes')||total<MIN_RANGE_BYTES){
   return await streamDownload(url)
  }
  const out=new Uint8Array(total)
  const chunkSize=Math.ceil(total/PARALLEL_CHUNKS)
  let loaded=0
  const updatePct=(delta       )=>{
   loaded=Math.max(0,loaded+delta)
   downloadPct=Math.min(99,Math.round((loaded/total)*100))
  }
  const tasks                =[]
  for(let i=0;i<PARALLEL_CHUNKS;i++){
   const start=i*chunkSize
   const end=Math.min(total-1,start+chunkSize-1)
   if(start>end)break
   const expected=end-start+1
   const key=chunkCacheKey(url,total,i)
   tasks.push((async()=>{
    if(cache){
     try{
      const saved=await cache.match(key)
      if(saved){
       const b=new Uint8Array(await saved.arrayBuffer())
       if(b.length===expected){
        out.set(b,start)
        updatePct(b.length)
        return
       }
      }
     }catch{}
    }
    const chunkBuf=await fetchRangeChunk(url,start,end,updatePct)
    out.set(chunkBuf,start)
    if(cache){
     try{
      await cache.put(key,new Response(new Blob([chunkBuf],{type:'application/octet-stream'})))
     }catch{}
    }
   })())
  }
  await Promise.all(tasks)
  if(loaded!==total)throw Error('Incomplete parallel download')
  if(cache)cleanupChunkKeys(cache,url,total,PARALLEL_CHUNKS).catch(()=>{})
  downloadPct=100
  return out
 }catch{
  downloadPct=1
  return await streamDownload(url)
 }
}
async function loadModelBytes(url       )                           {
 try{
  if(typeof caches==='undefined'||typeof fetch!=='function')return url
  const cache=await caches.open(GLINER_CACHE_NAME)
  const hit=await cache.match(url)
  if(hit){
   downloadPct=100
   return new Uint8Array(await hit.arrayBuffer())
  }
  downloadPct=1
  const bytes=await parallelDownload(url,cache)
  const cachedRes=new Response(new Blob([bytes],{type:'application/octet-stream'}),{
   headers:{'content-type':'application/octet-stream','content-length':String(bytes.byteLength)}
  })
  cache.put(url,cachedRes).catch(()=>{})
  return bytes
 }catch{
  downloadPct=0
  return url
 }
}
async function initGliner()                 {
 if(glinerInstance)return true
 if(initPromise)return initPromise
 initPromise=(async()=>{
  modelState='downloading'
  modelError=''
  try{
   const modPath='./vendor/gliner.mjs'
   const mod    =await import(/* @vite-ignore */ modPath)
   const GlinerCtor=mod?.Gliner||mod?.default?.Gliner||mod?.default
   if(typeof GlinerCtor!=='function'){
    throw Error('GLiNER module not bundled')
   }
   const provider=await detectProvider()
   const modelUrl=mod?.MODEL_PATH||'https://huggingface.co/onnx-community/gliner_multi_pii-v1/resolve/main/onnx/model_quantized.onnx'
   const modelPath=await loadModelBytes(modelUrl)
   const wasmPaths=typeof chrome!=='undefined'&&chrome.runtime?.getURL?chrome.runtime.getURL('vendor/'):undefined
   const createAndInit=async(ep                )=>{
    const inst=new GlinerCtor({
     tokenizerPath:GLINER_MODEL_ID,
     onnxSettings:{modelPath,executionProvider:ep,wasmPaths,fetchBinary:true,multiThread:false},
     transformersSettings:{allowLocalModels:false,useBrowserCache:true},
     maxWidth:12
    })
    await inst.initialize()
    const probe=await inst.inference({
     texts:['My name is Ramesh and my email is ramesh@gmail.com'],
     entities:['person','email'],
     threshold:0.3
    })
    const probeHits=Array.isArray(probe?.[0])?probe[0].length:0
    console.info('[PF-GLiNER] init probe',ep,'hits=',probeHits,probe?.[0])
    if(ep==='webgpu'&&probeHits===0){
     throw Error('WebGPU probe returned 0 hits; falling back to WASM')
    }
    return inst
   }
   try{
    glinerInstance=await createAndInit(provider)
    modelProvider=provider
   }catch(e){
    console.warn('[PF-GLiNER] provider failed:',provider,e)
    if(provider==='webgpu'){
     glinerInstance=await createAndInit('wasm')
     modelProvider='wasm'
    }else{
     throw Error('WASM initialization failed')
    }
   }
   modelState='ready'
   return true
  }catch(err    ){
   const msg=err instanceof Error?err.message:'Unavailable'
   modelError=msg
   modelProvider='none'
   modelState=msg.includes('not bundled')||msg.includes('Failed to fetch dynamically imported module')?'fallback':'error'
   initPromise=null
   return false
  }
 })()
 return initPromise
}
async function runGlinerDetect(text       )                                                 {
 const ready=await initGliner()
 if(!ready||!glinerInstance){
  return {ok:false,spans:[],status:getModelStatus()}
 }
 const chunks=splitIntoChunks(text,GLINER_LABELS_KEY)
 if(!chunks.length)return {ok:true,spans:[],status:getModelStatus()}
 const uncached            =[]
 const allSpans          =[]
 for(const c of chunks){
  const hit=getCachedChunkSpans(c.hash)
  if(hit){
   for(const s of hit)allSpans.push({...s,start:c.start+s.start,end:c.start+s.end})
  }else{
   uncached.push(c)
  }
 }
 if(uncached.length){
  const t0=Date.now()
  const results=await glinerInstance.inference({
   texts:uncached.map(c=>c.text),
   entities:GLINER_LABELS,
   threshold:0.35
  })
  console.info('[PF-GLiNER] detect',modelProvider,Date.now()-t0+'ms','chunks=',uncached.length,'results=',results)
  for(let i=0;i<uncached.length;i++){
   const c=uncached[i]
   const list=Array.isArray(results?.[i])?results[i]:[]
   const localSpans          =[]
   for(const item of list){
    const s=Number(item?.start),e=Number(item?.end)
    if(!Number.isInteger(s)||!Number.isInteger(e)||e<=s)continue
    const span        ={
     start:s,
     end:e,
     value:c.text.slice(s,e),
     type:normalizeSpanType(item?.label||item?.entity||'PRIVATE'),
     score:typeof item?.score==='number'?item.score:0.8,
     source:'gliner'
    }
    localSpans.push(span)
    allSpans.push({...span,start:c.start+s,end:c.start+e})
   }
   setCachedChunkSpans(c.hash,localSpans)
  }
 }
 return {ok:true,spans:mergeAndDedupeSpans(text,allSpans),status:getModelStatus()}
}
chrome.runtime.onMessage.addListener((m    ,_sender    ,reply                )=>{
 if(m?.target!=='pf-offscreen')return false
 if(m.op==='ping'){
  reply({ok:true,status:getModelStatus()})
  return false
 }
 if(m.op==='warmup'){
  initGliner().then(()=>reply({ok:true,status:getModelStatus()}),()=>reply({ok:false,status:getModelStatus()}))
  return true
 }
 if(m.op==='detect'){
  if(typeof m.text!=='string'){reply({ok:false,spans:[],status:getModelStatus()});return false}
  runGlinerDetect(m.text).then(reply,err=>reply({ok:false,spans:[],error:err instanceof Error?err.message:'Detect error',status:getModelStatus()}))
  return true
 }
 return false
})