// Runs from the installer's temporary folder, never from the old installation.
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync,readdirSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs'
import {dirname,isAbsolute,join,relative} from 'node:path'
import {legacyAssets} from './windows_legacy_assets.mjs'

const marker='.forma3d-managed'
const prefix='bdibranding LLC Forma3D Windows x64 '
const bundle=/^(?:[\w.-]+-[\w-]{8}\.(?:js|css|woff2|svg|jpg|glb|bin)|vision_wasm_module_internal-[\w-]{8}\.wasm)$/
const digest=value=>createHash('sha256').update(value).digest('hex')
const entry=path=>lstatSync(path,{throwIfNoEntry:false})
const ordinary=stat=>stat.isFile()&&stat.nlink===1
const assetDir='dist/assets/'

function inventory(root){
 const path=join(root,marker),stat=entry(path)
 if(!stat)return null
 if(!ordinary(stat)||stat.size>256*1024)throw Error('Unsafe installation marker.')
 const [label,checksum,json,...extra]=readFileSync(path,'utf8').trimEnd().split(/\r?\n/)
 const build=label.slice(prefix.length)
 if(!label.startsWith(prefix)||!/^[a-f0-9]{7}$/.test(build))throw Error('Unrecognized Forma3D installation.')
 if(checksum===undefined)return ['59b4908','e5c61c5'].includes(build)?legacyAssets:{}
 if(extra.length||!json||digest(label+'\n'+json)!==checksum)throw Error('Damaged Forma3D asset inventory.')
 const files=JSON.parse(json)
 for(const [name,hash] of Object.entries(files)){
  if(!bundle.test(name)||!/^[a-f0-9]{64}$/.test(hash))throw Error('Invalid Forma3D asset inventory.')
 }
 return files
}

function inspect(root,manifest,installed){
 if(!isAbsolute(root)||dirname(root)===root||/^[\\/]{2}/.test(root))throw Error('Use a local installation folder.')
 const existing=entry(root),base=existing?root:dirname(root)
 if(!entry(base)?.isDirectory()||relative(base,realpathSync.native(base))||entry(join(root,'.git')))
  throw Error('Use an ordinary Forma3D installation folder without links or Git data.')
 const previous=inventory(root)
 if(!installed&&!previous&&existing&&readdirSync(root).length)throw Error('The target folder contains other files.')

 // Do this before NSIS overwrites anything. A junction must never redirect
 // either extraction or cleanup. Do not walk project or export directories.
 const dirs=new Set(),assets={}
 for(const path of [...Object.keys(manifest),'Uninstall.exe']){
  if(!/^[\w@. /-]+$/.test(path)||path.startsWith('/')||path.includes('..'))throw Error('Invalid installation path.')
  for(let dir=dirname(path);dir!=='.';dir=dirname(dir))dirs.add(dir)
 }
 for(const dir of [...dirs].sort((a,b)=>a.length-b.length)){
  const stat=entry(join(root,dir))
  if(stat&&!stat.isDirectory())throw Error('Remove the link or file at '+dir+' before updating.')
 }
 for(const path of [...Object.keys(manifest),'Uninstall.exe']){
  const file=join(root,path),stat=entry(file)
  if(stat&&!ordinary(stat))throw Error('Expected a regular file at '+path)
  if(path.startsWith(assetDir)){
   const name=path.slice(assetDir.length)
   if(!bundle.test(name))throw Error('Unexpected bundle name: '+name)
   assets[name]=manifest[path]
   if(!installed&&stat&&digest(readFileSync(file))!==manifest[path])
    throw Error('A changed file conflicts with this update. Back it up and move it first: '+path)
  }
  if(installed&&path!=='Uninstall.exe'&&(!stat||digest(readFileSync(file))!==manifest[path]))
   throw Error('Installation was incomplete. Close Forma3D and retry. File: '+path)
 }
 if(!manifest['dist/index.html']||!Object.keys(assets).length)throw Error('Missing portable application.')
 return {previous,assets}
}

export function checkInstall(root,manifest){
 inspect(root,manifest,false)
}

export function finishInstall(root,manifest,build){
 if(!/^[a-f0-9]{7}$/.test(build))throw Error('Invalid Forma3D build.')
 const {previous,assets}=inspect(root,manifest,true)
 const current=new Set(Object.keys(assets).map(name=>name.toLowerCase()))
 let removed=0,kept=0
 for(const [name,hash] of Object.entries(previous??{})){
  if(current.has(name.toLowerCase()))continue
  const path=join(root,assetDir,name)
  try{
   const stat=entry(path)
   if(!stat)continue
   if(!ordinary(stat)||stat.size>32*1024*1024||digest(readFileSync(path))!==hash){kept++;continue}
   unlinkSync(path)
   removed++
  }catch{kept++} // Locked files can stay. Never retry recursively or force removal.
 }
 const label=prefix+build,json=JSON.stringify(assets)
 writeFileSync(join(root,marker),[label,digest(label+'\n'+json),json].join('\r\n'))
 return {removed,kept}
}

if(import.meta.main){
 try{
  const [mode,build,root]=process.argv.slice(2)
  const manifest=JSON.parse(readFileSync(join(import.meta.dirname,'payload.sha256.json'),'utf8'))
  if(mode==='--check')checkInstall(root,manifest)
  else if(mode==='--finish'){
   const {removed,kept}=finishInstall(root,manifest,build)
   console.log('Removed '+removed+' obsolete Forma3D bundles. Left '+kept+' changed or unavailable files in place.')
  }else throw Error('Run Forma3D Setup instead.')
 }catch(error){console.error(error.message);process.exitCode=1}
}
