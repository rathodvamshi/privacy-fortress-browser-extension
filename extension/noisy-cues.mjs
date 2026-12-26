// A single insertion, deletion, substitution or adjacent transposition.
// Only interpret cue words. Never edit, spell-correct or fuzzy-merge the actual value.
export function close(a,b){
 if(a===b)return true
 if(Math.abs(a.length-b.length)>1)return false
 let k=0
 while(k<Math.min(a.length,b.length)&&a[k]===b[k])k++
 if(a.length!==b.length)return a.length>b.length?a.slice(k+1)===b.slice(k):a.slice(k)===b.slice(k+1)
 return a.slice(k+1)===b.slice(k+1)||(a[k]===b[k+1]&&a[k+1]===b[k]&&a.slice(k+2)===b.slice(k+2))
}
export function noisyCues(text){
 const rows=[]
 for(const sentence of text.matchAll(/[^.!?;\n।]+/gu)){
  const tokens=[...sentence[0].matchAll(/[\p{L}\p{M}\d_.-]+/gu)]
  const words=tokens.map(t=>t[0].toLowerCase())
  const near=(i,x)=>words[i]&&close(words[i],x)
  for(let i=0;i<tokens.length;i++){
   const value=tokens[i][0],start=sentence.index+tokens[i].index
   if(value.length<2||value.length>50||/^(?:hai|hain|mera|mere|liye|ani|sab|aap|ko|and|my|the|us|very|is|name|friend|frd|where|family|simple|लोग|है)$/iu.test(value))continue
   let type
   if((near(i-1,'mujhe')&&(near(i+1,'bulate')||near(i+1,'kehte')||near(i+1,'bolte')))||
      (near(i-1,'nannu')&&near(i+1,'ani')&&(near(i+2,'pilustaru')||near(i+2,'antaru')))||
      (near(i-2,'name')&&words[i-1]==='is'&&words[i-3]==='my'&&words[i-2]!=='name'))type='PERSON'
   if(words[i+1]==='is'&&near(i+2,'where')&&['my','our'].includes(words[i+3])&&near(i+4,'family')&&(near(i+5,'lives')||near(i+5,'stays')))type='CITY'
   if(!type||/[\d_]/.test(value))continue
   rows.push({type,start,end:start+value.length,value,rank:7,why:'Context with possible spelling variations',review:'Check the highlighted spelling and identity.'})
  }
 }
 return rows
}
