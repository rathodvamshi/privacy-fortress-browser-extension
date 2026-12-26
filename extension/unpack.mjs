// Signed little-endian 16-bit values, one scale per matrix.
export function unpack(tree){
 if(!tree||typeof tree!=='object'||Array.isArray(tree))return tree
 if(tree.q16){
  const {keys,width,scale,q16}=tree,bytes=atob(q16),out=Object.create(null)
  if(bytes.length!==keys.length*width*2)throw Error('Invalid model dimensions')
  let i=0
  for(const key of keys){
   const row=new Array(width)
   for(let j=0;j<width;j++){
    const v=bytes.charCodeAt(i++)+256*bytes.charCodeAt(i++)
    row[j]=(v>=32768?v-65536:v)*scale
   }
   out[key]=row
  }
  return out
 }
 for(const k of Object.keys(tree))tree[k]=unpack(tree[k])
 return tree
}
