// In a clean Windows build after npm ci and npm run build, use Node 24.14.1:
// node --experimental-vm-modules tools/package_windows.mjs <kit> <reviewed-commit>
// The new kit directory must contain Forma3D.ico and the matching NODE-LICENSE.rtf.
// Run makensis on the generated Forma3D.nsi. Generated files stay out of Git.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,copyFileSync,readdirSync,mkdirSync,existsSync,lstatSync} from 'node:fs'
import {dirname,resolve,join,relative} from 'node:path'
import {SourceTextModule} from 'node:vm'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {modelDigests} from './tracking_models.mjs'

const source=process.cwd()
const kit=resolve(process.argv[2])
const staging=join(kit,'payload')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const commit=git('rev-parse','HEAD')
assert.equal(commit,process.argv[3],'Pass the full reviewed commit hash after the staging directory.')
const build=commit.slice(0,7)
const {version}=JSON.parse(readFileSync('package.json','utf8'))
const lock=JSON.parse(readFileSync('package-lock.json','utf8'))
assert.equal(lock.version,version)
assert.equal(lock.packages[''].version,version)
assert(/^\d+\.\d+\.\d+$/.test(version)&&version.split('.').every(n=>String(Number(n))===n&&Number(n)<=65535),
 'Use a major.minor.patch release version with each field in the range 0–65535.')
assert.equal(git('status','--porcelain'),'')
assert(!existsSync('studio')&&!existsSync('public')&&Object.keys(modelDigests).every(name=>!existsSync(join('src',name))))
assert(process.platform==='win32'&&process.version==='v24.14.1'&&process.arch==='x64')
execFileSync(process.execPath,['tools/check_release.mjs','--build'],{stdio:'inherit'})
const tracked=new Set(git('ls-files','-z').split('\0').filter(Boolean))
const files=new Map()
const slash=path=>path.replaceAll('\\','/')
function take(path,from=resolve(path)){
 if(files.has(path))return
 assert(/^[\w@. /-]+$/.test(path)&&!path.includes('..')&&!path.startsWith('/'),path)
 assert(lstatSync(from).isFile(),path)
 files.set(path,from)
}
function walk(folder){
 return readdirSync(folder,{recursive:true,withFileTypes:true}).filter(e=>{
  if(e.isSymbolicLink())throw Error('Unexpected link '+e.name)
  return e.isFile()
 }).map(e=>slash(join(e.parentPath,e.name)))
}
const three='node_modules/three/'
function trace(name){
 if(files.has(name))return
 assert(tracked.has(name)||name.startsWith(three),name)
 take(name)
 const code=readFileSync(name,'utf8')
 const refs=new SourceTextModule(code).moduleRequests.map(r=>r.specifier)
 for(const ref of refs){
  if(ref.startsWith('.'))trace(slash(relative(source,resolve(dirname(name),ref))))
  else if(ref==='three') trace(three+'build/three.module.js')
  else if(ref.startsWith('three/addons/'))trace(three+'examples/jsm/'+ref.slice('three/addons/'.length))
  else assert(/^(node:|@modelcontextprotocol\/|zod$|react$|fflate$)/.test(ref),ref)
 }
}
const bridges=['build_necklace','build_piercings','build_rings','build_wrist','fit_garment','import_piercing']
take('worker/portrait_import.txt')
trace('src/environmentScans.js')
for(const path of tracked){
 if(path.startsWith('src/scans/'))take(path)
 if(/^(worker\/(?!smoke\.py)[^/]+\.py|docs\/.*|examples\/.*|LICENSE|README\.md|THIRD_PARTY_NOTICES\.md|package\.json)$/.test(path)) take(path)
 if(/^server\/[^/]+\.mjs$/.test(path))trace(path)
}
for(const name of bridges)trace('tools/'+name+'.mjs')
// The KTX2 texture decoder is read as a file, not imported, so name it here.
// Only the exact files reviewed for this three.js version are staged.
const decoder={
 'basis_transcoder.js':'8478b5b6d6b74e7d3082b89f6417321d8d1dc0307f2b30d4484bb11b441696a1',
 'basis_transcoder.wasm':'6cf17dc889352c42e9acf8897107978d127005fe3386c36a0e3845e27967630a'
}
const decoderPath=name=>three+'examples/jsm/libs/basis/'+name
for(const [name,digest] of Object.entries(decoder)){
 assert.equal(createHash('sha256').update(readFileSync(decoderPath(name))).digest('hex'),digest,'Review '+name+' before packaging a new three.js version.')
 take(decoderPath(name))
}
for(const path of walk('dist'))take(path)
for(const name of ['@hono/node-server','@modelcontextprotocol/core','@modelcontextprotocol/server','@modelcontextprotocol/node','@opentelemetry/api','fflate','hono','zod','react','scheduler','three']){
 const base='node_modules/'+name
 const pkg=JSON.parse(readFileSync(base+'/package.json'))
 assert.equal(pkg.version,lock.packages[base].version)
 take(base+'/package.json')
 take(base+'/LICENSE')
 if(name!=='three'){
  for(const path of walk(base)){
   if(/(?:\.[cm]?js|\/package\.json|\/NOTICE(?:\.txt)?)$/.test(path)&&!path.includes('/test/'))take(path)
  }
 }
}
function template(input,name){
 const path=join(kit,name)
 const text=readFileSync(input,'utf8').replaceAll('@VERSION@',version).replaceAll('@BUILD@',build)
 writeFileSync(path,text,{flag:'wx'})
 return path
}
take('launch.mjs',resolve('tools/launch.mjs'))
take('START-HERE.txt',template('tools/windows-start.txt','START-HERE.txt'))
take('Forma3D.ico',join(kit,'Forma3D.ico'))
take('runtime/NODE-LICENSE.rtf',join(kit,'NODE-LICENSE.rtf'))
take('runtime/node.exe',process.execPath)
assert(!existsSync(staging),'Choose an unused staging folder.')
const manifest={}
let bytes=0
for(const [path,input] of [...files].sort(([a],[b])=>a.localeCompare(b))){
 // check_release verified this specific runtime by SHA-256 before staging.
 // The KTX2 decoder was verified by SHA-256 above.
 const runtime=/^dist\/assets\/vision_wasm_module_internal-[\w-]{8}\.wasm$/.test(path)||path===decoderPath('basis_transcoder.wasm')
 assert(runtime||!/(?:^|\/)(?:\.git|.env|private|public|studio|data|backups|exports|tests|\.temp)(?:$|\/)|\.(?:mp4|dpapi|task|fbx|blend\d*|zip|bundle|pem|key|wasm|mp3|wav|webm|log)$/i.test(path),path)
 const output=join(staging,path)
 mkdirSync(dirname(output),{recursive:true})
 copyFileSync(input,output)
 const content=readFileSync(output)
 bytes+=content.length
 manifest[path]=createHash('sha256').update(content).digest('hex')
}
const grouped=new Map()
for(const path of Object.keys(manifest)){
 const dir=dirname(path)
 if(!grouped.has(dir))grouped.set(dir,[])
 grouped.get(dir).push(path)
}
const ns=p=>p.replaceAll('/','\\')
const commands=[]
const dirs=new Set()
for(const [dir,paths] of grouped){
 commands.push('SetOutPath "$INSTDIR'+(dir==='.'?'':'\\'+ns(dir))+'"')
 for(const path of paths)commands.push('File "payload\\'+ns(path)+'"')
 for(let sub=dir;sub!=='.';sub=dirname(sub))dirs.add(sub)
}
const uninstall=Object.keys(manifest).map(path=>'Delete "$INSTDIR\\'+ns(path)+'"')
for(const dir of [...dirs].sort((a,b)=>b.length-a.length))uninstall.push('RMDir "$INSTDIR\\'+ns(dir)+'"')
writeFileSync(join(kit,'payload.sha256.json'),JSON.stringify(manifest,null,2))
for(const module of ['windows_upgrade.mjs','windows_legacy_assets.mjs']){
 assert(tracked.has('tools/'+module))
 copyFileSync(join('tools',module),join(kit,module))
}
writeFileSync(join(kit,'install.nsh'),commands.join('\r\n')+'\r\n')
writeFileSync(join(kit,'uninstall.nsh'),uninstall.join('\r\n')+'\r\n')
template('tools/installer.nsi','Forma3D.nsi')
console.log('Staged Forma3D',version,'build',build,'with',files.size,'files,',bytes,'bytes from',commit)
console.log('Runtime source modules:',[...files.keys()].filter(k=>k.startsWith('src/')).length)
console.log('Three.js files:',[...files.keys()].filter(k=>k.startsWith(three)))
