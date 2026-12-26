// All injected functions are self-contained. Only reviewed text crosses this boundary.
const sites={
 'https://chatgpt.com':['#prompt-textarea','[data-message-author-role="user"]','[data-message-author-role="assistant"]'],
 'https://claude.ai':['div.ProseMirror[contenteditable="true"]','[data-testid="user-message"]','[data-is-streaming] .font-claude-response, .font-claude-response'],
 'https://gemini.google.com':['rich-textarea [contenteditable="true"]','user-query .query-text','model-response message-content']
}
export function insert(origin,selectors,output){
 if(location.origin!==origin||document.visibilityState!=='visible')return null
 const editors=[...document.querySelectorAll(selectors[0])].filter(e=>e.getClientRects().length)
 const box=editors[0]
 if(editors.length!==1||!box||(!box.isContentEditable&&box.tagName!=='TEXTAREA'))return null
 const read=()=>box.tagName==='TEXTAREA'?box.value:box.innerText
 if(read().trim())return null
 const before=document.querySelectorAll(selectors[1]).length
 box.focus()
 if(!document.execCommand('insertText',false,output)||read().trim()!==output.trim())return null
 return {before,path:location.pathname}
}
export function collect(origin,selectors,output,base){
 if(location.origin!==origin||document.visibilityState!=='visible')return null
 if(base.path!==location.pathname&&!['/','/new','/app','/app/'].includes(base.path))return null
 const turns=[...document.querySelectorAll(selectors[1]+', '+selectors[2])]
 const user=turns.at(-2),reply=turns.at(-1)
 if(!user?.matches(selectors[1])||!reply.matches(selectors[2]))return null
 if(document.querySelectorAll(selectors[1]).length!==base.before+1||user.innerText.trim()!==output.trim())return null
 return reply.innerText.slice(0,50000)
}
export async function connect(output,getCurrent,receive,status){
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
 const origin=tab?.url&&new URL(tab.url).origin,selectors=sites[origin]
 if(!selectors)throw Error('Open a supported chat and click the extension icon there.')
 if(!getCurrent()||!confirm('Insert the reviewed text into '+origin+'? The site can read it immediately. You send it yourself. The panel will look for its reply for five minutes.'))return
 if(!getCurrent())return
 async function run(func,args){
  const [item]=await chrome.scripting.executeScript({target:{tabId:tab.id},func,args})
  return item?.result
 }
 const base=await run(insert,[origin,selectors,output])
 if(!getCurrent())return
 if(!base)throw Error('Could not verify insertion. Check the chat editor. Use an empty text box or copy manually.')
 status('Inserted. Check the chat, then send it yourself. Watching for one matching reply.')
 let last='',repeats=0
 const until=Date.now()+300000
 async function poll(){
  if(!getCurrent())return
  if(Date.now()>until){status('Reply watch ended. Paste the reply in Restore if needed.',true);return}
  try{
   const result=await run(collect,[origin,selectors,output,base])
   if(!getCurrent())return
   if(result){
    if(result!==last){last=result;repeats=0;receive(result)}
    else if(++repeats>=5){status('Reply preview available in Restore. Verify it against the chat.',true);return}
   }
   setTimeout(poll,1800)
  }catch{if(getCurrent())status('Reply watch stopped. Paste the reply in Restore.',true)}
 }
 setTimeout(poll,1800)
 return true
}
