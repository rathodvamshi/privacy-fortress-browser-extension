// Delay complete SSE frames when a text delta ends in a split label.
// Preserve all bytes, including metadata. Private values stay in the isolated reader.
function buffered(response:Response){
 if(!response?.ok||!response?.body||response.status===204||response.status===205||response.status===304)return response
 if(!response.headers?.get?.('content-type')?.includes('text/event-stream'))return response
 if(typeof TransformStream!=='function')return response
 let pending='',tail='',batch='',timer:any=null,closed=false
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
   try{Object.defineProperty(result,name,{value:(response as any)[name]})}catch{}
  }
  return result
 }catch{
  return response
 }
}