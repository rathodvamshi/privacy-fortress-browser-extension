import {readFileSync as read,writeFileSync as write,mkdirSync,cpSync,existsSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {join} from 'node:path'
const dest=process.argv[2]||'extension'
mkdirSync(dest,{recursive:true})
if(dest!=='extension')cpSync('extension',dest,{recursive:true})
const slim=code=>code.split(/\r?\n/).map(l=>l.trimEnd()).filter(l=>{const t=l.trim();return t&&!t.startsWith('//')}).join('\n')
const entry=name=>slim(stripTypeScriptTypes(read('live/'+name+'.ts','utf8')))
const registry=entry('adapters/registry'),state=entry('storage/state'),sync=entry('storage/sync'),body=entry('interceptors/body')
const script=(file,parts)=>write(join(dest,file),'(()=>{"use strict";\n'+parts.join('\n')+'\n})()\n')
script('content.js',[registry,body,entry('overlay/layer'),entry('overlay/content')])
script('main.js',[registry,body,entry('interceptors/stream'),entry('interceptors/main')])
script('popup.js',[registry,state,entry('popup/popup')])
const chunker=entry('detection/chunker'),spansMod=entry('detection/spans'),decisionMod=entry('detection/decision')
write(join(dest,'background.js'),[registry,state,sync,chunker,spansMod,decisionMod,entry('detection/worker')].join('\n'))
write(join(dest,'offscreen.js'),[chunker,spansMod,entry('detection/offscreen')].join('\n'))
cpSync('live/detection/offscreen.html',join(dest,'offscreen.html'))
cpSync('live/popup/index.html',join(dest,'popup.html'))
// Bundle optional GLiNER browser runtime into extension/vendor/ when installed
if(existsSync('node_modules/gliner')&&existsSync('node_modules/esbuild')){
 const esbuild=await import('esbuild')
 const vendorDir=join(dest,'vendor')
 mkdirSync(vendorDir,{recursive:true})
 const nodeStubPlugin={
  name:'pf-node-stubs',
  setup(build){
   const stubs=new Set(['fs','node:fs','path','node:path','url','node:url','module','node:module','sharp','onnxruntime-node'])
   build.onResolve({filter:/.*/},args=>{
    if(stubs.has(args.path))return {path:args.path,namespace:'pf-stub'}
   })
   build.onLoad({filter:/.*/,namespace:'pf-stub'},()=>({
    contents:'export default {}; export const readFileSync=()=>{}; export const existsSync=()=>false; export const join=(...a)=>a.join("/"); export const dirname=s=>s; export const fileURLToPath=s=>s; export const createRequire=()=>()=>{throw new Error("Node API unavailable in browser")};',
    loader:'js'
   }))
  }
 }
 await esbuild.build({
  entryPoints:['live/detection/gliner-entry.ts'],
  bundle:true,
  format:'esm',
  platform:'browser',
  target:'es2022',
  minify:true,
  outfile:join(vendorDir,'gliner.mjs'),
  plugins:[nodeStubPlugin],
  define:{'process.env.NODE_ENV':'"production"'}
 })
 const ortDist=existsSync('node_modules/gliner/node_modules/onnxruntime-web/dist')
  ?'node_modules/gliner/node_modules/onnxruntime-web/dist'
  :'node_modules/onnxruntime-web/dist'
 for(const f of ['ort-wasm-simd-threaded.wasm','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.jsep.wasm','ort-wasm-simd-threaded.jsep.mjs']){
  if(existsSync(join(ortDist,f)))cpSync(join(ortDist,f),join(vendorDir,f))
 }
}
const sites=Function(registry+';return sites')()
const matches=sites.flatMap(s=>s.hosts.map(h=>'https://'+h+'/*'))
const manifest=JSON.parse(read('manifest.json','utf8'))
manifest.host_permissions=[...matches,'http://localhost:8787/*']
manifest.content_scripts=['ISOLATED','MAIN'].map((world,i)=>({matches,world,js:[i?'main.js':'content.js'],run_at:'document_start'}))
write(join(dest,'manifest.json'),JSON.stringify(manifest,null,2))
write(join(dest,'package.json'),'{"type":"module"}')
