const site=adapter(location.hostname)
function match(url:string){
 try{const u=new URL(url,location.href);return u.origin===location.origin&&site.endpoint.test(u.pathname)}catch{return false}
}
let paused=false,port:MessagePort|null=null,nonce='',acknowledged=false
function connect(){
 if(acknowledged&&port)return
 const channel=new MessageChannel()
 port=channel.port1
 nonce=crypto.randomUUID()
 port.onmessage=e=>{
  if(e.data?.pf==='mode'&&e.data.nonce===nonce){
   acknowledged=true
   paused=e.data.paused===true
  }
 }
 window.postMessage({pf:'ready',nonce},location.origin,[channel.port2])
}
connect()
window.addEventListener?.('message',e=>{
 if(e.source===window&&e.origin===location.origin&&e.data?.pf==='ping'&&!acknowledged)connect()
})
const PF_DEBUG=false
function pfDiag(stage:string,info:any){
 if(!PF_DEBUG)return
 try{if(typeof console!=='undefined'&&console.info)console.info('[PF]',stage,info)}catch{}
}
async function rewrite(body:any){
 const t0=Date.now()
 const bodyType=body===null?'null':body===undefined?'undefined':typeof body==='string'?'string':body?.constructor?.name||typeof body
 const parsed=parseBody(body,site.key)
 if(parsed?.retry){pfDiag('retry_pass',{bodyType});return body}
 if(!parsed){pfDiag('parse_failed',{bodyType,len:typeof body==='string'?body.length:0});return body}
 if(!port){pfDiag('no_bridge',{});return body}
 const id=crypto.randomUUID(),activePort=port,activeNonce=nonce
 return new Promise(resolve=>{
  const listener=(e:MessageEvent)=>{
   if(e.data?.nonce!==activeNonce||e.data?.id!==id||e.data.pf!=='result')return
   clearTimeout(timer);activePort.removeEventListener('message',listener)
   if(e.data.paused){pfDiag('paused_pass',{ms:Date.now()-t0});return resolve(body)}
   if(typeof e.data.output!=='string'||!parsed?.write)return pass(e.data.reason||'scan_skipped')
   pfDiag('rewrite_ok',{ms:Date.now()-t0,changed:e.data.output!==parsed.text})
   resolve(parsed.write(e.data.output))
  }
  function pass(reason='scan_skipped'){
   activePort.removeEventListener('message',listener)
   pfDiag('pass_through',{reason,ms:Date.now()-t0,bodyType})
   try{activePort.postMessage({pf:'blocked',reason})}catch{}
   // Fail-open: never block the AI platform from sending or responding
   resolve(body)
  }
  const timer=setTimeout(()=>pass('timeout'),4000)
  activePort.addEventListener('message',listener)
  try{activePort.postMessage({pf:'request',id,text:parsed.text})}catch{pass('bridge_error')}
 })
}
function safeBuffered(res:Response){
 try{return buffered(res)}catch{return res}
}
function isBinaryUpload(req:Request|null,init:RequestInit|undefined){
 const raw=init?.body
 if(typeof FormData!=='undefined'&&raw instanceof FormData)return true
 if(typeof Blob!=='undefined'&&raw instanceof Blob)return true
 if(typeof ReadableStream!=='undefined'&&raw instanceof ReadableStream)return true
 const ct=(new Headers(init?.headers||req?.headers).get('content-type')||'').toLowerCase()
 return ct.includes('multipart/form-data')||ct.includes('application/octet-stream')
}
const nativeFetch=window.fetch
window.fetch=async function(input,init){
 const req=input instanceof Request?input:null
 const url=req?.url||String(input)
 const method=(init?.method||req?.method||'GET').toUpperCase()
 if(paused||method!=='POST'||!match(url))return nativeFetch.call(this,input,init)
 if(isBinaryUpload(req,init))return safeBuffered(await nativeFetch.call(this,input,init))
 let path=''
 try{path=new URL(url,location.href).pathname}catch{}
 pfDiag('fetch_intercept',{method,path,hasInit:!!init,hasReqBody:!!req?.body})
 let source:any,body:any
 try{
  source=init?.body??await req?.clone().text()
  body=await rewrite(source)
 }catch{
  return safeBuffered(await nativeFetch.call(this,input,init))
 }
 // Untouched payload: forward original Request/init directly with zero overhead
 if(body===source){
  return safeBuffered(await nativeFetch.call(this,input,init))
 }
 try{
  if(req&&!init){
   const h=new Headers(req.headers)
   h.delete('content-length')
   const nextReq=new Request(req.url,{
    method:req.method,
    headers:h,
    body,
    credentials:req.credentials,
    mode:req.mode,
    cache:req.cache,
    redirect:req.redirect,
    referrer:req.referrer,
    referrerPolicy:req.referrerPolicy,
    integrity:req.integrity,
    signal:req.signal
   })
   const res=await nativeFetch.call(this,nextReq)
   pfDiag('fetch_response',{path,status:res.status,ct:res.headers.get('content-type')||''})
   return safeBuffered(res)
  }
  const nextInit:any=init?{...init,body}:{body}
  if(init?.headers||req?.headers){
   const h=new Headers(init?.headers||req?.headers)
   h.delete('content-length')
   nextInit.headers=h
  }
  const res=await nativeFetch.call(this,input,nextInit)
  pfDiag('fetch_response',{path,status:res.status,ct:res.headers.get('content-type')||''})
  return safeBuffered(res)
 }catch{
  return safeBuffered(await nativeFetch.call(this,input,init))
 }
}
const proto=XMLHttpRequest.prototype,open=proto.open,send=proto.send,abort=proto.abort
const pending=new WeakMap()
proto.open=function(method,url,...rest){
 pending.delete(this)
 if(String(method).toUpperCase()==='POST'&&match(String(url)))pending.set(this,{sync:rest[0]===false})
 return open.call(this,method,url,...rest)
}
proto.abort=function(){pending.delete(this);return abort.call(this)}
proto.send=function(body){
 const token=pending.get(this)
 if(paused||!token||token.sync||token.sent)return send.call(this,body)
 token.sent=true
 rewrite(body).then(value=>{
  if(pending.get(this)===token&&this.readyState===1)send.call(this,value)
 }).catch(()=>{if(pending.get(this)===token&&this.readyState===1)send.call(this,body)})
}
