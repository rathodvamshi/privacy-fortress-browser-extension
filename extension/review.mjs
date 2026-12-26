import {inspect} from './outgoing.mjs'
import {render} from './engine.mjs'
import {project} from './variants.mjs'

// The table, preview and clipboard share the same decision snapshot.
export function review(text,rows,strict=false){
 if(strict)for(const r of rows)r.action='mask'
 const p=render(text,rows)
 inspect(text,rows,p)
 const counts={mask:0,keep:0,partial:0}
 const seen=new Map()
 for(const r of rows){
  counts[r.action==='mask'?'mask':r.action==='keep'?'keep':'partial']++
  if(r.action==='mask'){
   if(!/^\[[A-Z][A-Z_0-9]*_\d+\]$/.test(r.label)||!r.label.startsWith('['+r.type+'_'))p.issues.push('Invalid placeholder. Scan the draft again.')
   const previous=seen.get(r.label)
   if(previous&&previous.normalize('NFC').toLowerCase()!==r.value.normalize('NFC').toLowerCase())p.warnings.push('Different spellings share a label. Check restoration before copying.')
   seen.set(r.label,r.value)
  }
 }
 const compact=x=>project(x).text.toLowerCase().replace(/[ \t-]/g,'')
 const visible=compact(p.output.replace(/\[[A-Z0-9_]+\]/g,x=>seen.has(x)?'|':x))
 for(const r of rows){
  if(r.action!=='mask'||!(r.locked||['ACCOUNT','CARD','AADHAAR','PAN','EMAIL','PHONE','PASSPORT','UPI'].includes(r.type)))continue
  const needle=compact(r.value)
  if(needle.length>=6&&visible.includes(needle)){
   p.issues.push('A hidden identifier is still visible elsewhere. Mask each occurrence or review the conflicting actions.')
   break
  }
 }
 if(counts.keep)p.warnings.push('Kept details are visible in the outgoing text.')
 p.issues=[...new Set(p.issues)]
 p.warnings=[...new Set(p.warnings)]
 const fingerprint=()=>JSON.stringify(rows.map(({start,end,type,action,label,locked,value})=>[start,end,type,action,label,locked,value]))
 const snapshot=fingerprint()
 const output=p.output,eligible=!p.issues.length&&!!output.trim()
 return {...p,counts,eligible,release(current,mode){
  if(!eligible||current!==text||mode!==strict||fingerprint()!==snapshot)throw Error('Review the latest draft before copying.')
  return output
 }}
}
