const GLINER_MODEL_ID='onnx-community/gliner_multi_pii-v1'
// Silence harmless ONNX Runtime CPU-shape-op assignment warnings while keeping real errors visible
for(const fn of ['warn','error','log'] as const){
 const orig=(console as any)[fn]?.bind(console)
 if(typeof orig==='function'){
  (console as any)[fn]=(...args:any[])=>{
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

type ModelState='idle'|'downloading'|'ready'|'fallback'|'error'
let modelState:ModelState='idle'
let modelProvider:'webgpu'|'wasm'|'none'='none'
let modelError=''
let downloadPct=0
let glinerInstance:any=null
let initPromise:Promise<boolean>|null=null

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

async function detectProvider():Promise<'webgpu'|'wasm'>{
 try{
  const nav:any=typeof navigator!=='undefined'?navigator:null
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

function chunkCacheKey(url:string,total:number,i:number){
 return url+'#pfchunk='+total+':'+i
}

async function cleanupChunkKeys(cache:Cache,url:string,total:number,count:number){
 for(let i=0;i<count;i++){
  try{await cache.delete(chunkCacheKey(url,total,i))}catch{}
 }
}

async function fetchRangeChunk(url:string,start:number,end:number,onProgress:(n:number)=>void):Promise<Uint8Array>{
 const expected=end-start+1
 let lastErr:any=null
 for(let attempt=0;attempt<=MAX_CHUNK_RETRIES;attempt++){
  let chunkLoaded=0
  try{
   const r=await fetch(url,{
    headers:{Range:'bytes='+start+'-'+end},
    signal:typeof AbortSignal?.timeout==='function'?AbortSignal.timeout(120000):undefined
   })
   // Require strict 206 Partial Content; 200 means server ignored Range header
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
  }catch(err:any){
   if(chunkLoaded>0)onProgress(-chunkLoaded)
   lastErr=err
   if(attempt<MAX_CHUNK_RETRIES&&String(err?.message||'').includes('Range not honored'))throw err
   if(attempt<MAX_CHUNK_RETRIES)await new Promise(res=>setTimeout(res,400*(attempt+1)))
  }
 }
 throw lastErr||Error('Chunk download failed')
}

async function streamDownload(url:string):Promise<Uint8Array>{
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

async function parallelDownload(url:string,cache?:Cache|null):Promise<Uint8Array>{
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
  const updatePct=(delta:number)=>{
   loaded=Math.max(0,loaded+delta)
   downloadPct=Math.min(99,Math.round((loaded/total)*100))
  }
  const tasks:Promise<void>[]=[]
  for(let i=0;i<PARALLEL_CHUNKS;i++){
   const start=i*chunkSize
   const end=Math.min(total-1,start+chunkSize-1)
   if(start>end)break
   const expected=end-start+1
   const key=chunkCacheKey(url,total,i)
   tasks.push((async()=>{
    // Resume from persisted chunk on disk if a previous download stopped partway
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

async function loadModelBytes(url:string):Promise<string|Uint8Array>{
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
  // Store an independent Blob copy so ONNX Runtime cannot detach/corrupt the Cache API write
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

async function initGliner():Promise<boolean>{
 if(glinerInstance)return true
 if(initPromise)return initPromise
 initPromise=(async()=>{
  modelState='downloading'
  modelError=''
  try{
   // Dynamically loads optional bundled/installed gliner + onnxruntime-web.
   // If not installed yet, cleanly enters 'fallback' mode without crashing the extension.
   const modPath='./vendor/gliner.mjs'
   const mod:any=await import(/* @vite-ignore */ modPath)
   const GlinerCtor=mod?.Gliner||mod?.default?.Gliner||mod?.default
   if(typeof GlinerCtor!=='function'){
    throw Error('GLiNER module not bundled')
   }
   const provider=await detectProvider()
   const modelUrl=mod?.MODEL_PATH||'https://huggingface.co/onnx-community/gliner_multi_pii-v1/resolve/main/onnx/model_quantized.onnx'
   const modelPath=await loadModelBytes(modelUrl)
   const wasmPaths=typeof chrome!=='undefined'&&chrome.runtime?.getURL?chrome.runtime.getURL('vendor/'):undefined
   const createAndInit=async(ep:'webgpu'|'wasm')=>{
    const inst=new GlinerCtor({
     tokenizerPath:GLINER_MODEL_ID,
     onnxSettings:{modelPath,executionProvider:ep,wasmPaths,fetchBinary:true,multiThread:false},
     transformersSettings:{allowLocalModels:false,useBrowserCache:true},
     maxWidth:12
    })
    await inst.initialize()
    // Self-test probe: catches GPUs where quantized int8 WebGPU silently outputs empty logits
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
  }catch(err:any){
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

async function runGlinerDetect(text:string):Promise<{ok:boolean,spans:RawSpan[],status:any}>{
 const ready=await initGliner()
 if(!ready||!glinerInstance){
  return {ok:false,spans:[],status:getModelStatus()}
 }
 const chunks=splitIntoChunks(text,GLINER_LABELS_KEY)
 if(!chunks.length)return {ok:true,spans:[],status:getModelStatus()}
 const uncached:ChunkItem[]=[]
 const allSpans:RawSpan[]=[]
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
   const localSpans:RawSpan[]=[]
   for(const item of list){
    const s=Number(item?.start),e=Number(item?.end)
    if(!Number.isInteger(s)||!Number.isInteger(e)||e<=s)continue
    const span:RawSpan={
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

chrome.runtime.onMessage.addListener((m:any,_sender:any,reply:(res:any)=>void)=>{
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
