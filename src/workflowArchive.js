import {Zip,ZipPassThrough,strToU8} from 'fflate'
import {steps,chapter,promptFor} from './model.js'
import {objectArchive} from './objectModel.js'
import {sceneFiles} from './sceneModel.js'
import {hasGroom} from './hairColor.js'
import {getHairline} from './hairline.js'
import {environmentGLB} from './environmentExport.js'
import {assetURL} from './workspaceSession.js'

function workflowDocument(p,hairInfo,localOnly){
 const doc=p.mode==='object'?objectArchive(p):{...p}
 if(!['scene','environment','object'].includes(p.mode)){
  doc.steps=steps.map((s,i)=>({
   title:s.title,complete:p.done.includes(i),tutorial:localOnly?undefined:chapter(s.time),
   instructions:promptFor({...p,stage:i}),
   checklist:s.tasks.map((name,k)=>({name,checked:!!p.tasks[i+'-'+k]}))
  }))
 }
 if(hairInfo)doc.hairInfo=hairInfo
 if(hasGroom(p))doc.hairline=getHairline(p)
 return doc
}

function workflowAssets(p){
 const assets=new Map((p.mode==='scene'?sceneFiles(p):p.files).map(f=>[f.key,f]))
 for(const item of p.wardrobeItems||[]){
  for(const f of item.piercingFiles||[])assets.set(f.key,f)
  for(const f of item.pieces||[])assets.set(f.key,f)
  if(item.charm)assets.set(item.charm.key,item.charm)
 }
 return assets
}

// ZipPassThrough calculates the CRC as each chunk arrives. Blob snapshots
// release the source buffers without a final, contiguous archive allocation.
export async function workflowArchive({project:p,hairInfo,localOnly},progress=()=>{}){
 const doc=workflowDocument(p,hairInfo,localOnly)
 const assets=workflowAssets(p),blobs=[]
 let size=0,completed=0,last=0,finished=false
 const zip=new Zip((error,chunk,final)=>{
  if(error)throw error
  if(chunk.length)blobs.push(new Blob([chunk]))
  size+=chunk.length
  finished=final
 })
 const update=force=>{
  const now=performance.now()
  if(force||now-last>=100){
   progress({completed,total:assets.size,bytes:size})
   last=now
  }
 }
 const add=(name,bytes)=>{
  const entry=new ZipPassThrough(name)
  zip.add(entry)
  entry.push(bytes,true)
  update()
 }
 const json=value=>strToU8(JSON.stringify(value,null,2))
 add('project.json',json(doc))
 const environments=p.mode==='environment'?[p]:p.mode==='scene'?p.instances.map(i=>i.project).filter(c=>c.mode==='environment'):[]
 if(environments.length){
  const recipes=new Map(),paths=[]
  for(const e of environments){
   const key=JSON.stringify(e.environment)
   if(!recipes.has(key)){
    const path='environments/'+e.environment.kind+'-'+(recipes.size+1)+'.glb'
    add(path,await environmentGLB(e.environment))
    recipes.set(key,path)
   }
   paths.push({projectId:e.id,settings:e.environment,file:recipes.get(key)})
  }
  add('environments/index.json',json(paths))
 }
 if(doc.steps)add('workflow.txt',strToU8(doc.steps.map(s=>[
  (s.complete?'[x] ':'[ ] ')+s.title,s.tutorial,s.instructions,
  ...s.checklist.map(t=>(t.checked?'  [x] ':'  [ ] ')+t.name)
 ].join('\n')).join('\n\n')))
 for(const file of assets.values()){
  try{
   const response=await fetch(assetURL(file.key),{mode:'same-origin',redirect:'error'})
   if(!response.ok||!response.body)throw Error('Missing asset')
   const entry=new ZipPassThrough('assets/'+file.key)
   zip.add(entry)
   const reader=response.body.getReader()
   try{
    while(true){
     const {value,done}=await reader.read()
     if(done)break
     entry.push(value,false)
     update()
    }
   }finally{reader.releaseLock()}
   entry.push(new Uint8Array(0),true)
   completed++
   update()
  }catch(error){throw Object.assign(error,{assetName:file.name})}
 }
 zip.end()
 if(!finished)throw Error('Incomplete ZIP')
 update(true)
 return new Blob(blobs,{type:'application/zip'})
}
