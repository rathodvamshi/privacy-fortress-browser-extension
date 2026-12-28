(()=>{"use strict";
const generic        ={key:'generic',hosts:[],input:'textarea,[contenteditable=true]',replies:'[data-message-author-role=assistant]',path:/^\/chat\/([^/]+)/,endpoint:/$^/}
const sites          =[
 {key:'chatgpt',hosts:['chatgpt.com','chat.openai.com'],input:'#prompt-textarea,#mobile-composer-prompt,textarea[data-mobile-composer-prompt],textarea[name="prompt"],div.ProseMirror[contenteditable="true"],[data-lexical-editor="true"][contenteditable="true"],div[contenteditable="true"][role="textbox"]',replies:'[data-message-author-role="assistant"] .markdown,article[data-turn="assistant"] .markdown,[data-message-author-role="assistant"],[data-turn="assistant"],main .markdown,main [class*="prose"]',path:/\/c\/([^/]+)/,endpoint:/\/(?:f\/)?conversation\/?$/},
 {key:'claude',hosts:['claude.ai'],input:'div.ProseMirror[contenteditable=true],div[contenteditable=true][data-testid=chat-input]',replies:'.font-claude-response,[data-testid=assistant-message]',path:/\/chat\/([^/]+)/,endpoint:/\/(?:completion|retry_completion)\/?$/},
 {key:'gemini',hosts:['gemini.google.com'],input:'rich-textarea [contenteditable=true]',replies:'model-response message-content',path:/\/app\/([^/]+)/,endpoint:/\/StreamGenerate$/},
 {key:'perplexity',hosts:['www.perplexity.ai','perplexity.ai'],input:'#ask-input,textarea[placeholder]',replies:'[data-testid=answer],.prose',path:/\/search\/([^/]+)/,endpoint:/\/(?:perplexity_ask|ask)\/?$/},
 {key:'copilot',hosts:['copilot.microsoft.com'],input:'#userInput,textarea',replies:'[data-content=ai-message],[data-testid=assistant-message]',path:/\/chats\/([^/]+)/,endpoint:/\/(?:chat|messages)\/?$/}
]
function adapter(host       ){return sites.find(a=>a.hosts.includes(host))||generic}
function conversation(a        ,path       ){
 const raw=path.match(a.path)?.[1]||''
 if(!raw)return ''
 try{return decodeURIComponent(raw).replace(/[^\w.-]/g,'_').slice(0,240)}
 catch{return raw.replace(/[^\w.-]/g,'_').slice(0,240)}
}
function decodeBody(body    )                                                  {
 if(typeof body==='string')return {text:body,kind:'string'}
 if(typeof URLSearchParams!=='undefined'&&body instanceof URLSearchParams)return {text:body.toString(),kind:'params'}
 if(typeof ArrayBuffer!=='undefined'&&(body instanceof ArrayBuffer||ArrayBuffer.isView(body))){
  try{
   const bytes=body instanceof ArrayBuffer?new Uint8Array(body):new Uint8Array(body.buffer,body.byteOffset,body.byteLength)
   return {text:new TextDecoder().decode(bytes),kind:'bytes'}
  }catch{return null}
 }
 return null
}
function encodeBody(value       ,kind                          ){
 if(kind==='bytes')return new TextEncoder().encode(value)
 if(kind==='params'&&typeof URLSearchParams!=='undefined')return new URLSearchParams(value)
 return value
}
function parseBody(body    ,site       ){
 const decoded=decodeBody(body)
 if(!decoded)return null
 const encoded=decoded.text
 if(encoded.length>8000000)return null
 try{
  if(site==='gemini'&&encoded.includes('f.req=')){
   const form=new URLSearchParams(encoded)
   const shell=JSON.parse(form.get('f.req') ),data=JSON.parse(shell[1])
   if(typeof data[0]?.[0]!=='string')return null
   return {text:data[0][0],write(value       ){data[0][0]=value;shell[1]=JSON.stringify(data);form.set('f.req',JSON.stringify(shell));return encodeBody(form.toString(),decoded.kind)}}
  }
  const data=JSON.parse(encoded)
  if(['variant','regenerate'].includes(data.action)&&!data.messages?.length&&!data.prompt&&!data.query&&!data.text&&!data.message&&!data.query_str)return {retry:true}
  const last=data.messages?.at(-1)
  const slots      =[[data,'prompt'],[data,'query_str'],[data,'query'],[data,'message'],[data,'text'],[last?.content?.parts,0],[last,'content'],[last?.content?.at?.(-1),'text']]
  if(last&&Array.isArray(last.content?.parts)&&last.content.parts.length>1){
   const textParts=last.content.parts.map((p    ,idx       )=>typeof p==='string'&&p.trim()?[last.content.parts,idx]:null).filter(Boolean)
   if(textParts.length===1)slots.push(textParts[0])
  }
  if(last&&Array.isArray(last.content)&&last.content.length>1){
   const textParts=last.content.map((p    )=>typeof p?.text==='string'&&p.text.trim()?[p,'text']:null).filter(Boolean)
   if(textParts.length===1)slots.push(textParts[0])
  }
  const found=slots.filter(([obj,k])=>typeof obj?.[k]==='string'&&obj[k].trim())
  if(found.length!==1)return null
  const [obj,k]=found[0]
  return {text:obj[k],write(value       ){obj[k]=value;return encodeBody(JSON.stringify(data),decoded.kind)}}
 }catch{return null}
}
function holdback(text       ,done=false){
 if(done)return text
 return text.replace(/\[{1,2}(?:PII:?)?[a-z_0-9]{0,32}\]?$/i,tail=>tail.endsWith(']')&&!tail.startsWith('[[')?tail:'')
}
function buffered(response         ){
 if(!response?.ok||!response?.body||response.status===204||response.status===205||response.status===304)return response
 if(!response.headers?.get?.('content-type')?.includes('text/event-stream'))return response
 if(typeof TransformStream!=='function')return response
 let pending='',tail='',batch='',timer    =null,closed=false
 const decoder=new TextDecoder(),encoder=new TextEncoder()
 try{
  const stream=new TransformStream({
   transform(chunk,controller){
    const release=()=>{
     clearTimeout(timer);timer=null
     if(closed||!batch)return
     try{controller.enqueue(encoder.encode(batch))}catch{}
     batch='';tail=''
    }
    pending+=decoder.decode(chunk,{stream:true})
    const blocks=pending.split(/(\r?\n\r?\n)/)
    pending=blocks.pop()||''
    for(let i=0;i<blocks.length;i+=2){
     const block=blocks[i];batch+=block+blocks[i+1]
     for(const line of block.split(/\r?\n/)){
      if(!line.startsWith('data:'))continue
      const data=line.slice(5).trim()
      if(data==='[DONE]'){release();continue}
      try{
       const obj=JSON.parse(data)
       const delta=obj?.choices?.[0]?.delta?.content??obj?.delta?.text??obj?.text??obj?.v??obj?.message?.content?.parts?.at(-1)
       if(typeof delta==='string'){
        const joined=tail+delta
        tail=joined.slice(holdback(joined).length)
       }
      }catch{}
     }
     if(!tail||batch.length>65536)release()
     else if(!timer)timer=setTimeout(release,120)
    }
    if(pending.length>131072){batch+=pending;pending='';release()}
   },
   flush(controller){
    closed=true
    clearTimeout(timer);timer=null
    const rest=batch+pending+decoder.decode()
    batch='';pending='';tail=''
    if(rest){try{controller.enqueue(encoder.encode(rest))}catch{}}
   }
  })
  const headers=new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')
  const result=new Response(response.body.pipeThrough(stream),{status:response.status,statusText:response.statusText,headers})
  for(const name of ['url','redirected','type']){
   try{Object.defineProperty(result,name,{value:(response       )[name]})}catch{}
  }
  return result
 }catch{
  return response
 }
}
const site=adapter(location.hostname)
function match(url       ){
 try{const u=new URL(url,location.href);return u.origin===location.origin&&site.endpoint.test(u.pathname)}catch{return false}
}
let paused=false,port                 =null,nonce='',acknowledged=false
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
function pfDiag(stage       ,info    ){
 if(!PF_DEBUG)return
 try{if(typeof console!=='undefined'&&console.info)console.info('[PF]',stage,info)}catch{}
}
async function rewrite(body    ){
 const t0=Date.now()
 const bodyType=body===null?'null':body===undefined?'undefined':typeof body==='string'?'string':body?.constructor?.name||typeof body
 const parsed=parseBody(body,site.key)
 if(parsed?.retry){pfDiag('retry_pass',{bodyType});return body}
 if(!parsed){pfDiag('parse_failed',{bodyType,len:typeof body==='string'?body.length:0});return body}
 if(!port){pfDiag('no_bridge',{});return body}
 const id=crypto.randomUUID(),activePort=port,activeNonce=nonce
 return new Promise(resolve=>{
  const listener=(e             )=>{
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
   resolve(body)
  }
  const timer=setTimeout(()=>pass('timeout'),4000)
  activePort.addEventListener('message',listener)
  try{activePort.postMessage({pf:'request',id,text:parsed.text})}catch{pass('bridge_error')}
 })
}
function safeBuffered(res         ){
 try{return buffered(res)}catch{return res}
}
function isBinaryUpload(req             ,init                      ){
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
 let source    ,body
 try{
  source=init?.body??await req?.clone().text()
  body=await rewrite(source)
 }catch{
  return safeBuffered(await nativeFetch.call(this,input,init))
 }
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
  const nextInit    =init?{...init,body}:{body}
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
})()
