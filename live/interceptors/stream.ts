// Delay complete SSE frames when a text delta ends in a split label.
// Preserve all bytes, including metadata. Private values stay in the isolated reader.
function buffered(response:Response){
 if(!response?.body||response.status===204||response.status===205||response.status===304)return response
 if(!response.headers?.get?.('content-type')?.includes('text/event-stream'))return response
 let pending='',tail='',batch='',timer:any
 const decoder=new TextDecoder(),encoder=new TextEncoder()
 const stream=new TransformStream({
  transform(chunk,controller){
   const release=()=>{clearTimeout(timer);timer=null;if(batch)controller.enqueue(encoder.encode(batch));batch='';tail=''}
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
    else if(!timer)timer=setTimeout(()=>{try{release()}catch{}},350)
   }
   if(pending.length>131072){batch+=pending;pending='';release()}
  },
  flush(controller){
   clearTimeout(timer)
   const rest=batch+pending+decoder.decode()
   if(rest)controller.enqueue(encoder.encode(rest))
  }
 })
 const headers=new Headers(response.headers)
 headers.delete('content-length')
 headers.delete('content-encoding')
 const result=new Response(response.body.pipeThrough(stream),{status:response.status,statusText:response.statusText,headers})
 for(const name of ['url','redirected','type']){
  try{Object.defineProperty(result,name,{value:(response as any)[name]})}catch{}
 }
 return result
}