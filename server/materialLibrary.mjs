import {Worker} from 'node:worker_threads'
import {join} from 'node:path'
import {lstat,mkdir,readFile,writeFile,rename,unlink} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {decodeTile,encodeTile,maxTileBytes} from '../src/localTiles.js'
import {pbrKinds} from '../src/pbrLibrary.js'

function check(ok,message,status=400){
 if(!ok)throw Object.assign(Error(message),{status})
}
async function stat(file){
 try{return await lstat(file)}catch(e){if(e.code!=='ENOENT')throw e}
}
const folder=state=>join(state.data,'materials')
export async function readTiles(state,kinds=pbrKinds){
 const dir=folder(state),info=await stat(dir)
 if(!info)return []
 check(info.isDirectory(),'Check the workspace materials folder.')
 const loaded=[]
 for(const kind of kinds){
  check(pbrKinds.includes(kind),'Choose a supported material.')
  const file=join(dir,kind+'.tile'),s=await stat(file)
  if(!s)continue
  check(s.isFile()&&s.nlink===1&&s.size<=maxTileBytes,'Check the stored '+kind+' material.')
  const tile=decodeTile(await readFile(file))
  check(tile.kind===kind,'Check the stored material type.')
  loaded.push(tile)
 }
 return loaded
}
export async function previewMaterial(state,kind){
 check(pbrKinds.includes(kind),'Choose a supported material.')
 const [tile]=await readTiles(state,[kind])
 check(tile,'Reopen this material. The local scan has changed.',404)
 return encodeTile(tile)
}
export async function localMaterials(state,kind,raw,remove=false){
 if(raw!==undefined){
  check(pbrKinds.includes(kind),'Choose a supported material.')
  const dir=folder(state),file=join(dir,kind+'.tile')
  if(remove)check(!raw.length,'Unexpected map data.')
  else{
   let tile
   try{tile=decodeTile(raw)}catch{check(false,'Check the dimensions and maps for this material.')}
   check(tile.kind===kind,'Check the material type.')
  }
  await mkdir(dir,{recursive:true})
  check((await lstat(dir)).isDirectory(),'Choose an ordinary materials folder.')
  const old=await stat(file)
  check(!old||(old.isFile()&&old.nlink===1),'Check the local material file.')
  if(remove){if(old)await unlink(file)}
  else{
   const pending=join(dir,randomUUID()+'.pending')
   await writeFile(pending,raw,{flag:'wx'})
   try{await rename(pending,file)}finally{await unlink(pending).catch(()=>{})}
  }
 }
 const library=await readTiles(state)
 return library.map(({name,kind,scale,size,normal,roughness,ao})=>({name,kind,scale,size,
  normal:!!normal,roughness:!!roughness,ao:!!ao}))
}

let active=0
export async function bakeForGame(state,bytes,checkAsset){
 check(active<2,'Two materials exports are already running. Please try again shortly.',409)
 active++
 try{
  const library=await readTiles(state)
  const copy=Uint8Array.from(bytes)
  const result=await new Promise((resolve,reject)=>{
   const worker=new Worker(new URL('./materialWorker.mjs',import.meta.url),{
    workerData:{bytes:copy,library},transferList:[copy.buffer],env:{},execArgv:[],
    resourceLimits:{maxOldGenerationSizeMb:640}
   })
   const fail=()=>reject(Object.assign(Error('Could not bake the materials. Check the geometry or use the standard GLB profile.'),{status:400}))
   const timer=setTimeout(()=>{worker.terminate();fail()},180000)
   let received=false
   worker.once('message',data=>{
    received=true
    clearTimeout(timer)
    if(data?.bytes instanceof Uint8Array)resolve(data)
    else fail()
   })
   worker.once('error',fail)
   worker.once('exit',()=>{clearTimeout(timer);if(!received)fail()})
  })
  check(result.bytes.length<=200*1024*1024,'The baked GLB is over 200 MB. Export fewer objects at a time.')
  const output=Buffer.from(result.bytes.buffer,result.bytes.byteOffset,result.bytes.byteLength)
  checkAsset('glb',output)
  return {bytes:output,summary:result.summary}
 }finally{active--}
}
