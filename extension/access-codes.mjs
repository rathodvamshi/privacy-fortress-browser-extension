// The detection pass preserves source offsets. The final check works on a normalized copy.
const cue=/(?:\b(?:o[ .-]?t[ .-]?p|cvv|pin|passcode|one[- ]time (?:code|password|pin)|(?:verification|security|access|authentication|recovery|sign[- ]in|login|authentication|2fa|confirmation) (?:code|pin))\b|ओटीपी|ओ टी पी|ఓటీపీ|ఓటిపి)/giu
const value=/(?<![\p{L}\p{N}_])(?:\p{Nd}[ \t.\-\u200b\u200c\u2060]?){2,7}\p{Nd}(?![\p{L}\p{N}_])/gu
const names=/\b(?:zip|postal|pin)\s*code\b/gi
export function accessCodes(text){
 const hits=[]
 // A secret can be separated from its field by a relative clause.
 for(const m of text.matchAll(/\b(?:password|passphrase|api[ _-]?key|secret|token|recovery code)\s+(?:(?:that|which)\s+)?(?:i|we|they|you|he|she|the system)\s+[^.!?\n;]{1,60}?\s+(?:is|was|reads|says|equals?)\s*[:=]?\s*([^\n;]+)/dgiu)){
  const [start,end]=m.indices[1]
  hits.push({start,end,value:m[1],type:'SECRET',locked:true,rank:125,why:'Indirect credential · hidden to end of line'})
 }
 for(const m of text.matchAll(/(?:\b(?:otp|passcode|access code|recovery code|verification code|one[- ]time code|login code|2fa code|security code)\b[^\n;.!?]{0,65}?(?:\bis\b|\bwas\b|\breads\b|\buse\b|[:=])\s*["']?|\b(?:use|enter)\s+)((?=[\da-z-]{4,16}\b)(?=[\da-z-]*\d)[a-z\d]+(?:-[a-z\d]+)*)\b/dgiu)){
  if(/^(?:use|enter) /i.test(m[0])&&!/^\s+(?:to (?:log|sign) in|to verify|as (?:the |your )?(?:otp|code))/i.test(text.slice(m.indices[1][1])))continue
  const [start,end]=m.indices[1]
  hits.push({start,end,value:m[1],type:'SECRET',locked:true,rank:121,why:'One-time access value'})
 }
 for(const part of text.matchAll(/[^!?\n;।]+/gu)){
  const s=part[0].replace(names,v=>' '.repeat(v.length))
  const anchors=[...s.matchAll(cue)]
  if(!anchors.length)continue
  let index=0
  for(const match of s.matchAll(value)){
   while(index+1<anchors.length&&anchors[index+1].index<=match.index)index++
   const start=part.index+match.index,end=start+match[0].length
   const nearby=anchors.slice(Math.max(0,index-1),index+2).some(a=>{
    const left=Math.min(a.index+a[0].length,match.index+match[0].length)
    const right=Math.max(a.index,match.index)
    return right-left<=96&&!/\.\s+(?=[\p{Lu}])/u.test(s.slice(left,right))
   })
   if(!nearby)continue
   hits.push({start,end,value:match[0],type:'SECRET',locked:true,rank:120,why:'Access code near verification wording'})
  }
 }
 return hits
}
export function remainingCode(text){
 // Independent, more conservative outgoing check. Generated labels cannot act as digits.
 const view=text.normalize('NFKC').replace(/\[[A-Z_]+_\d+\]/g,' ').replace(/[\u200b-\u200f\u2060\ufeff]/g,'').replace(names,' ')
 if(/\b(?:otp|passcode|access code|recovery code|verification code|login code|security code)\b[^\n;.!?]{0,60}\b(?=[\da-z-]{4,14}\b)(?=[\da-z-]*\d)[a-z\d-]+\b/iu.test(view))return true
 const trigger=/(?:\b(?:otp|pin|passcode|cvv|one[- ]time password|(?:verification|login|access|recovery|security|authentication|2fa|one[- ]time) code)\b|ओटीपी|ఓటీపీ|ఓటిపి)/iu
 for(const line of view.split(/\n\s*\n/)){
  if(!trigger.test(line))continue
  const compact=line.replace(/(?<=\p{Nd})[ .·•\t-]+(?=\p{Nd})/gu,'')
  if(/(?<![\p{L}\p{N}_])\p{Nd}{3,8}(?![\p{L}\p{N}_])/u.test(compact))return true
 }
 return false
}
