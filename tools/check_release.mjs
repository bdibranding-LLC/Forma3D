// Run from the repository root. Check the index even if a tracked file
// has since been added to .gitignore. No remote or network access is used.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import {join,posix} from 'node:path'

const list=(...args)=>execFileSync('git',['ls-files','-z',...args],{encoding:'utf8'}).split('\0').filter(Boolean)
// Consult the repository rules even for previously tracked or force-added
// files. A developer's global Git excludes must not affect the release.
const ignored=list('--cached','--ignored','--exclude-from=.gitignore')
if(ignored.length)throw Error('Ignored files in Git: '+ignored.join(', '))
const tracked=new Set()
for(const entry of list('--stage')){
 const path=entry.slice(entry.indexOf('\t')+1)
 if(!/^100(?:644|755) [a-f0-9]+ 0\t/.test(entry))throw Error('Expected a regular, resolved file: '+path)
 tracked.add(path)
}
const blocked=[]
const allowedMedia=new Set(['src/mark.svg','src/bdibranding-symbol-offwhite.svg','examples/Scout.glb','examples/Scout.png'])
// Check the exact reviewed CC0 scans and offline neural model. No wildcard
// exception for private textures, models, or user imported artwork. The
// scanned people stay local and are never tracked or bundled.
const art=new Map([
 ['fabric_leather_02_ao_2k.jpg','b743c4ebe13976dac4f90f9501f10cce9683d826a4cb9ea8130702fd2b6d09b1'],
 ['fabric_leather_02_diff_2k.jpg','d2cd2e14face20b152dffd1d59a48d91bbef7b516242bc39c401c09d018e7eb8'],
 ['fabric_leather_02_nor_gl_2k.jpg','563b03aa64d8eabc9dac426c7f440550f7239480c68065c180a8bb16f31f746e'],
 ['fabric_leather_02_rough_2k.jpg','36af9f3299a221608de05e4a7e2eac59c70f7a725e7de690361d2e1478d1e16f'],
 ['fabric_pattern_07_ao_2k.jpg','3289c92d1f085321c753934efccdada4170b8dc86b29a786a81582975d5e0443'],
 ['fabric_pattern_07_diff_2k.jpg','1f4941638b890d4535b1078067be8a831ca302d1e696ed959b4e4512de893cba'],
 ['fabric_pattern_07_nor_gl_2k.jpg','84f15ee5f6b63e7e224051a22426c751cc1fe15a794efd001ebfdb5f84828602'],
 ['fabric_pattern_07_rough_2k.jpg','be3e311614ee6f31d4cb4a774ed678b7a64189d3e1a55ad71033142185da270a'],
 ['forest_floor_ao_2k.jpg','5cdbe664088d2ad569a7ec02c7daea33bd84935f8abae270a089768dc7e68f1d'],
 ['forest_floor_diff_2k.jpg','308bc5f916dcc113bf276cbfdc411bed48b6a9ce5e3bc0c228faa3d54acf125d'],
 ['forest_floor_nor_gl_2k.jpg','27ea9cf7778fd3f5eacc24159d2cfc040878125c2289c3bccc49be5806e87bd1'],
 ['forest_floor_rough_2k.jpg','fcc6b3ed06b2b60912c626554f5738417f8ac129ddfae8e0610d47c82a899d7f'],
 ['Rock-07.glb','bdfea8d82d6443375637569378484a3a1ffd6f3034ead8aa6ad0a8f7c8aaec99'],
 ['rusty_metal_02_ao_2k.jpg','84d6f92cfadd4880dc65f32ab8d00c4b614397f4a04c0a4f9a5a5b2971fa8879'],
 ['rusty_metal_02_diff_2k.jpg','4c887dd400ed8a5964377c65e20654262307d6888443eae85feb80cc6e72287a'],
 ['rusty_metal_02_nor_gl_2k.jpg','a7aa9c3e4b6859c723c8e9dc5b96d7ed6eed863271358a91641c727555da75ce'],
 ['rusty_metal_02_rough_2k.jpg','1d0748dfe7754d8b18c1dea5a2dff2da30848787d35abeb916c34b804decca3a'],
 ['wood_table_001_ao_2k.jpg','2f3b03a12717af4566b41c67d6f87c430464a2dc295e3267fd82e4104575f77f'],
 ['wood_table_001_diff_2k.jpg','63ae5cd186197b40f18bc020fe2b652bb08df4d9fc6240c6cbf8a7e3bc32c096'],
 ['wood_table_001_nor_gl_2k.jpg','d56f02c911391267ddc6adc92e8a5bc29b9803196e8d57ad5b9702e6c842dc28'],
 ['wood_table_001_rough_2k.jpg','c788876d80e4d96598590631f8de92447fb1b0ba1265a812514ee717d270ac3e'],
 ['group1-shard1of1.bin','5cb464ae4d390ce0a771afd5feaf60fbfcdb18ab48a56db98cdf6b88202369de']
])
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
for(const [name,hash] of art){
 const path='src/scans/'+name
 if(!name.endsWith('.bin')&&tracked.has(path)&&digest(path)===hash)allowedMedia.add(path)
}
for(const path of tracked){
 if(/(?:^|\/)(?:backups|data|design|dist|exports|Forma?3D-Transfer|node_modules|public|studio|\.temp)\//i.test(path)||
    /(?:^|\/)\.env(?:\.|$)|\.(?:task|wasm|dpapi|forma3d|blend\d*|dll|exe|pyd|pyc|pem|key)$/i.test(path)||
    (/\.(?:mp4|mp3|wav|webm|jpg|jpeg|png|webp|svg|glb|gltf|obj|bin|hair|npz|fbx|zip|bundle|uasset|umap)$/i.test(path)&&!allowedMedia.has(path))||
    (/\.json$/i.test(path)&&!['package.json','package-lock.json'].includes(path)))blocked.push(path)
}
if(blocked.length)throw Error('Review private or unapproved files in Git: '+blocked.join(', '))
for(const doc of [...tracked].filter(file=>file.endsWith('.md'))){
 const text=readFileSync(doc,'utf8')
 for(const [,href] of text.matchAll(/\]\(([^)\s]+)\)/g)){
  const path=href.split('#')[0]
  if(!path||/^[a-z]+:/i.test(path))continue
  const target=posix.join(posix.dirname(doc),decodeURIComponent(path))
  if(!tracked.has(target))throw Error(doc+' links to an untracked file: '+target)
 }
}
console.log('Checked',tracked.size,'indexed paths and local Markdown links.')

if(process.argv.includes('--build')){
 // Only the pinned MediaPipe Tasks Vision 1.5.0 loader and WASM pair
 // belong in a model-free build. Reject copies under other filenames.
 const runtime=new Map([
  ['js','359a23ccd39f2f4184bc5938d5788c859eff7f0760c36dc29b5facc3522210c8'],
  ['wasm','9551169cf8ba633aef26ce709ec4fc9084540b119706440f66ce8f967418cf1a']
 ])
 let workers=0
 // A studio build can silently copy gigabytes of public/ into dist/.
 for(const entry of readdirSync('dist',{withFileTypes:true,recursive:true})){
  if(entry.isDirectory())continue
  const file=join(entry.parentPath,entry.name).replaceAll('\\','/')
  const asset=/^dist\/assets\/vision_wasm_module_internal-[\w-]{8}\.(js|wasm)$/.exec(file)
  if(entry.isFile()&&asset){
   if(createHash('sha256').update(readFileSync(file)).digest('hex')!==runtime.get(asset[1]))
    throw Error('Unexpected MediaPipe runtime: '+file)
   runtime.delete(asset[1])
   continue
  }
  if(/^dist\/assets\/poseTracker-[\w-]+\.js$/.test(file))workers++
  if(entry.isFile()&&file.startsWith('dist/assets/')){
   const name=entry.name.replace(/-[\w-]{8}(?=\.(?:jpg|glb|bin)$)/,'')
   if(art.has(name)&&digest(file)===art.get(name))continue
  }
  if(file==='dist/licenses/upscalerjs/LICENSE.txt'&&entry.isFile()&&
     digest(file)===digest('node_modules/@upscalerjs/default-model/LICENSE'))continue
  if(!entry.isFile()||!/^dist\/(?:index\.html|assets\/(?:[\w.-]+\.(?:js|css|woff2)|(?:bdibranding-symbol-offwhite|mark)-[\w-]+\.svg)|licenses\/mediapipe\/(?:LICENSE|NOTICE)\.txt)$/.test(file))
   throw Error('Unexpected file in the portable build: '+file)
 }
 if(runtime.size||workers!==1)throw Error('Expected one tracking worker with verified MediaPipe JS and WASM assets.')
 for(const name of ['LICENSE.txt','NOTICE.txt']){
  const source=readFileSync(join('docs','mediapipe',name))
  const built=readFileSync(join('dist','licenses','mediapipe',name))
  if(!source.equals(built))throw Error('MediaPipe notice mismatch: '+name)
 }
 console.log('Checked portable output and bundled MediaPipe runtime and notices.')
}
