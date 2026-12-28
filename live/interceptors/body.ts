// Handle only recognized text locations. Leave all earlier turns untouched.
function decodeBody(body:any):{text:string,kind:'string'|'params'|'bytes'}|null{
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
function encodeBody(value:string,kind:'string'|'params'|'bytes'){
 if(kind==='bytes')return new TextEncoder().encode(value)
 if(kind==='params'&&typeof URLSearchParams!=='undefined')return new URLSearchParams(value)
 return value
}
function parseBody(body:any,site:string){
 const decoded=decodeBody(body)
 if(!decoded)return null
 const encoded=decoded.text
 if(encoded.length>8000000)return null
 try{
  if(site==='gemini'&&encoded.includes('f.req=')){
   const form=new URLSearchParams(encoded)
   const shell=JSON.parse(form.get('f.req')!),data=JSON.parse(shell[1])
   if(typeof data[0]?.[0]!=='string')return null
   return {text:data[0][0],write(value:string){data[0][0]=value;shell[1]=JSON.stringify(data);form.set('f.req',JSON.stringify(shell));return encodeBody(form.toString(),decoded.kind)}}
  }
  const data=JSON.parse(encoded)
  if(['variant','regenerate'].includes(data.action)&&!data.messages?.length&&!data.prompt&&!data.query&&!data.text&&!data.message&&!data.query_str)return {retry:true}
  const last=data.messages?.at(-1)
  const slots:any[]=[[data,'prompt'],[data,'query_str'],[data,'query'],[data,'message'],[data,'text'],[last?.content?.parts,0],[last,'content'],[last?.content?.at?.(-1),'text']]
  if(last&&Array.isArray(last.content?.parts)&&last.content.parts.length>1){
   const textParts=last.content.parts.map((p:any,idx:number)=>typeof p==='string'&&p.trim()?[last.content.parts,idx]:null).filter(Boolean)
   if(textParts.length===1)slots.push(textParts[0])
  }
  if(last&&Array.isArray(last.content)&&last.content.length>1){
   const textParts=last.content.map((p:any)=>typeof p?.text==='string'&&p.text.trim()?[p,'text']:null).filter(Boolean)
   if(textParts.length===1)slots.push(textParts[0])
  }
  const found=slots.filter(([obj,k])=>typeof obj?.[k]==='string'&&obj[k].trim())
  if(found.length!==1)return null
  const [obj,k]=found[0]
  return {text:obj[k],write(value:string){obj[k]=value;return encodeBody(JSON.stringify(data),decoded.kind)}}
 }catch{return null}
}
function holdback(text:string,done=false){
 if(done)return text
 return text.replace(/\[{1,2}(?:PII:?)?[a-z_0-9]{0,32}\]?$/i,tail=>tail.endsWith(']')&&!tail.startsWith('[[')?tail:'')
}