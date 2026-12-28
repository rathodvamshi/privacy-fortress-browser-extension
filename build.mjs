import {readFileSync as read,writeFileSync as write,mkdirSync,cpSync} from 'node:fs'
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
write(join(dest,'background.js'),[registry,state,sync,entry('detection/worker')].join('\n'))
cpSync('live/popup/index.html',join(dest,'popup.html'))
const sites=Function(registry+';return sites')()
const matches=sites.flatMap(s=>s.hosts.map(h=>'https://'+h+'/*'))
const manifest=JSON.parse(read('manifest.json','utf8'))
manifest.host_permissions=[...matches,'http://localhost:8787/*']
manifest.content_scripts=['ISOLATED','MAIN'].map((world,i)=>({matches,world,js:[i?'main.js':'content.js'],run_at:'document_start'}))
write(join(dest,'manifest.json'),JSON.stringify(manifest,null,2))
write(join(dest,'package.json'),'{"type":"module"}')
