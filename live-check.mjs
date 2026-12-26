import {stripTypeScriptTypes} from 'node:module'
import {readFileSync as read} from 'node:fs'
import {strict as assert} from 'node:assert'
import {validCard} from './extension/details.mjs'
import {scan} from './extension/engine.mjs'
import {review} from './extension/review.mjs'
import {createContext,runInContext} from 'node:vm'
const src=f=>stripTypeScriptTypes(read('live/'+f+'.ts','utf8'))
const registry=src('adapters/registry'),body=src('interceptors/body'),stream=src('interceptors/stream')
const {parseBody,holdback,buffered,conversation,adapter}=Function(registry+body+stream+';return {parseBody,holdback,buffered,conversation,adapter}')()
const db={},chrome={runtime:{getURL:s=>'chrome-extension://fixture/'+s,onMessage:{addListener(){}}},storage:{session:{
 async get(k){return structuredClone({[k]:db[k]})},async set(obj){Object.assign(db,structuredClone(obj))},async remove(k){delete db[k]}
}},tabs:{query:async()=>[]}}
const process=Function('chrome','scan','review',registry+src('storage/state')+src('storage/sync')+src('detection/worker').replace(/^import.*$/gm,'')+';return processMessage')(chrome,scan,review)
const chat='pending:1',second='chat:2'
const sender={url:'https://chatgpt.com/',frameId:0}
const call=(op,fields={},origin=sender)=>process({op,chat,...fields},origin)
const admin=(op,fields={})=>call(op,{url:sender.url,...fields},{url:chrome.runtime.getURL('popup.html')})
async function send(text,id=chat){
 const {spans}=await call('preview',{chat:id,text})
 return (await call('send',{chat:id,text,spans})).output
}
assert.equal(await send('my name is Rathod'),'my name is [person1]')
assert.equal(await send('Ask Rathod again.'),'Ask [person1] again.')
assert.equal(await send('my name is RATHOD',second),'my name is [person1]')
assert.equal((await call('restore',{chat:'chat:3',text:'hello [person1]'})).value,'hello Rathod')
for(const host of ['claude.ai','gemini.google.com','www.perplexity.ai','copilot.microsoft.com']){
 assert.equal((await call('restore',{text:'[person1]'},{url:'https://'+host,frameId:0})).value,'[person1]')
}
await call('promote',{from:chat,chat:'chat:real'})
await admin('setting',{field:'global',value:false})
assert.equal((await call('restore',{chat:'chat:real',text:'[person1]'})).value,'Rathod')
assert.equal((await call('restore',{chat:'chat:new',text:'[person1]'})).value,'[person1]')
assert.equal((await call('restore',{chat:'chat:real',text:'\x60[person1]\x60'})).value,'\x60[person1]\x60')
await call('ignore',{value:'rathod'})
assert.equal(await send('my name is rathod and email is rathod@gmail.com'),'my name is rathod and email is [email1]')
await call('undo',{value:'rathod'})
assert.equal(await send('my name is rathod'),'my name is [person1]')
assert.equal(await send('my name is rathod@gmail.com'),'my name is [email1]')
await assert.rejects(call('send',{text:'my name is Jay',spans:[]}))
await admin('setting',{field:'live',value:false})
assert.equal((await call('send',{text:'my name is Jay'})).output,'my name is [person2]')
await admin('setting',{field:'strictLabels',value:true})
assert.equal(await send('my name is Amy'),'my name is [[PII:person_3]]')
await admin('setting',{field:'enabled',value:false})
assert.ok((await call('send',{text:'abc'})).paused)
await admin('wipe')
assert.equal((await admin('read')).entries.length,0)
const results=await Promise.all(['Leela','Arun','Meera','Meera'].map(x=>send('My name is '+x)))
assert.equal(new Set(results).size,3)
assert.equal(holdback('Hi [p'),'Hi ')
assert.equal(holdback('Hi [person'),'Hi ')
assert.equal(holdback('Hi [person1]'),'Hi [person1]')
assert.equal(holdback('[[PII:person_1]'),'')
assert.equal(holdback('Hi [p',true),'Hi [p')
const parts=['Hello [p','erson','1] नमस्ते'].map(text=>'data: '+JSON.stringify({delta:{text}})+'\r\n\r\n')
const encoded=new TextEncoder().encode(parts.join(''))
const res=buffered(new Response(new ReadableStream({start(c){for(const b of encoded)c.enqueue(new Uint8Array([b]));c.close()}}),{headers:{'content-type':'text/event-stream'}}))
const chunks=[]
for await(const buf of res.body)chunks.push(new TextDecoder().decode(buf))
assert.deepEqual(chunks,[parts.join('')])
const raw='my name is Rathod',masked='my name is [person1]'
for(const data of [{messages:[{content:{parts:[raw]}}]},{prompt:raw},{query_str:raw},{messages:[{content:raw}]}]){
 const p=parseBody(JSON.stringify(data),'chatgpt')
 assert.equal(p.text,raw);assert.ok(!p.write(masked).includes('Rathod'))
}
const gem=new URLSearchParams({'f.req':JSON.stringify([null,JSON.stringify([[raw]])])})
assert.equal(parseBody(parseBody(gem,'gemini').write(masked),'gemini').text,masked)
assert.equal(conversation(adapter('chatgpt.com'),'/c/abc'),'abc')
assert.ok(validCard('4111 1111 1111 1111')&&!validCard('4111 1111 1111 1112'))
for(const [t,k] of [['123-45-6789','SSN'],['2001:db8::42','IP'],['https://example.org/reset?token=abc','URL'],['AIza'+'x'.repeat(35),'SECRET']])assert.ok(scan(t).some(r=>r.type===k),k)
const calls=[]
let bridge,nonce
class XHR{open(){this.readyState=1}send(b){calls.push(b)}abort(){this.readyState=0}}
const win={fetch:async(u,i)=>{calls.push(i.body);return new Response('ok')},postMessage:(m,_,ports)=>{
 nonce=m.nonce;bridge=ports[0];bridge.onmessage=({data})=>{
 if(data.pf==='request')bridge.postMessage({nonce,id:data.id,pf:'result',output:data.text===raw?masked:undefined})
 }
}}
const context=createContext({window:win,location:new URL('https://chatgpt.com/'),URL,URLSearchParams,MessageChannel,crypto,Request,Response,XMLHttpRequest:XHR,DOMException,setTimeout,clearTimeout})
runInContext(registry+body+stream+src('interceptors/main'),context)
const url='/backend-api/f/conversation',opts={method:'POST',body:JSON.stringify({prompt:raw})}
await win.fetch(url,opts)
const xhr=new XHR();xhr.open('POST',url);xhr.send(opts.body)
await new Promise(r=>setTimeout(r,35))
await assert.rejects(win.fetch(url,{method:'POST',body:'unknown'}))
assert.deepEqual(calls,[JSON.stringify({prompt:masked}),JSON.stringify({prompt:masked})])
bridge.close()
const long=Array(100).fill('Please write a short note about a garden in spring.').join(' ')
const t=performance.now();await send(long)
console.log('Local worker, adapter, stream and simulated fetch/XHR checks passed. 1000-word preview plus send (ms)',Math.round(performance.now()-t))
