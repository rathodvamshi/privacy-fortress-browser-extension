// Offline integration fixture. Uses the built extension with mock browser and DOM APIs.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
const dir=resolve(process.argv[2]||'extension')
const read=f=>readFileSync(dir+'/'+f,'utf8')
let worker,mem={}
globalThis.chrome={runtime:{getURL:n=>'chrome-extension://fixture/'+n,onMessage:{addListener:f=>worker=f}},storage:{session:{
 async get(k){return structuredClone({[k]:mem[k]})},async set(o){Object.assign(mem,structuredClone(o))},async remove(k){delete mem[k]}
}},tabs:{query:async()=>[]}}
await import(pathToFileURL(dir+'/background.js'))
const delay=n=>new Promise(r=>setTimeout(r,n))
for(const [host,url,make] of [
 ['chatgpt.com','/backend-api/f/conversation',t=>JSON.stringify({messages:[{content:{parts:[t]}}]})],
 ['claude.ai','/api/organizations/model/chat_conversations/id/completion',t=>JSON.stringify({prompt:t})],
 ['gemini.google.com','/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate',t=>new URLSearchParams({'f.req':JSON.stringify([null,JSON.stringify([[t]])])}).toString()],
 ['www.perplexity.ai','/rest/sse/perplexity_ask',t=>JSON.stringify({query_str:t})],
 ['copilot.microsoft.com','/api/chat',t=>JSON.stringify({messages:[{content:t}]})]
]){
 const location=new URL('https://'+host+'/'),events={},wire=[],ports=[]
 const text='my name is rathod and email is jay@example.org'
 const editor={innerText:text,getClientRects:()=>[1],getBoundingClientRect:()=>({top:50,right:500}),contains:x=>x===editor}
 const run=(m,admin=false)=>new Promise(r=>worker({...m,url:location.href},{url:admin?'chrome-extension://fixture/popup.html':location.href,frameId:0},r))
 let content,root
 class Element{
  style={};children=[]
  append(...nodes){this.children.push(...nodes)}
  attachShadow(){root=new Element;return root}
  replaceChildren(...nodes){this.children=nodes}
 }
 const doc={documentElement:new Element,createElement:()=>new Element,querySelectorAll:q=>q.includes('textarea')||q.includes('prompt-textarea')||q.includes('contenteditable')?[editor]:[],createTreeWalker:()=>({nextNode:()=>null}),addEventListener:(k,f)=>events[k]=f}
 const win={addEventListener:(k,f)=>events[k]=f,postMessage:(data,origin,list)=>{ports.push(...list);events.message({source:win,origin,data,ports:list})},fetch:async(u,o)=>{wire.push(o.body);return new Response('ok')}}
 class Observer{observe(){}disconnect(){}}
 const ctx={window:win,location,document:doc,NodeFilter:{SHOW_TEXT:4},HTMLTextAreaElement:class{},ResizeObserver:Observer,MutationObserver:Observer,chrome:{runtime:{sendMessage:m=>run(m),onMessage:{addListener:f=>content=f}}},crypto,setTimeout,clearTimeout,setInterval:()=>{},requestAnimationFrame:f=>setTimeout(f,0)}
 runInNewContext(read('content.js'),ctx)
 runInNewContext(read('main.js'),{window:win,location,URL,URLSearchParams,MessageChannel,crypto,Request,Response,XMLHttpRequest:class{},DOMException,setTimeout,clearTimeout})
 const submit=()=>win.fetch(url,{method:'POST',body:make(editor.innerText)})
 await delay(230)
 assert.equal(root.children[0].children.length,0,host)
 await submit()
 assert.equal(wire.at(-1),make('my name is [person1] and email is [email1]'))
 assert.equal(editor.innerText,text)
 const {chat}=await new Promise(r=>content({op:'where'},null,r))
 await run({op:'ignore',chat,value:'rathod'})
 await assert.rejects(submit())
 await content({op:'refresh'});await delay(185)
 await submit()
 assert.equal(wire.at(-1),make('my name is rathod and email is [email1]'))
 await run({op:'undo',chat,value:'rathod'})
 await run({op:'setting',chat,field:'live',value:false},true)
 content({op:'refresh'});await delay(40)
 assert.equal(root.children[0].children.length,0)
 await submit()
 assert.equal(wire.at(-1),make('my name is [person1] and email is [email1]'))
 assert.equal(wire.length,3)
 for(const p of ports)p.close()
 console.log(host,'mock preview, masking, stale rejection, dismissal and silent mode passed')
}
