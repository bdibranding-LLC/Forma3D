import {stat,statfs} from 'node:fs/promises'
import {dirname,parse} from 'node:path'
import {tmpdir} from 'node:os'

const MB=1_000_000

// The default jobs and exports directories may not exist on first use.
// Count shared volumes once, including folders reached through junctions.
export async function volume(folder){
 let path=folder
 for(;;){
  try{
   const {dev}=await stat(path)
   const {bavail,bsize}=await statfs(path)
   return {dev,free:bavail*bsize}
  }catch(error){
   if(error.code!=='ENOENT'||dirname(path)===path)throw error
   path=dirname(path)
  }
 }
}

export async function buildSpace({project,render,walk,data,exports},probe=volume){
 const items=project.instances?.map(i=>i.project)??[project]
 const studio=items.filter(p=>p.source==='brandon'||typeof p.hair==='string').length
 const files=items.flatMap(p=>p.parts??[])
 const sources=await Promise.all(files.map(part=>stat(part.file).then(f=>f.size)))
 const meshes=sources.reduce((total,n)=>total+n,0)*2
 const environments=items.filter(p=>p.environment).length*12*MB
 // Planning allowances, not a prediction of compression or Blender's peak use.
 const estimate=render?Math.ceil(render.width*render.height*4+MB):
  (studio*770+4)*MB+meshes+environments
 const targets=[['work',data,8*MB+(walk?meshes*2:0)],['exports',exports,estimate]]
 if(project.instances&&(studio||environments))targets.push(['temporary',tmpdir(),studio*770*MB+environments])
 const groups=new Map()
 const drives=await Promise.all(targets.map(async([role,path,bytes])=>{
  const {dev,free}=await probe(path).catch(()=>({dev:role,free:null}))
  groups.set(dev,(groups.get(dev)??0)+bytes)
  return {role,drive:parse(path).root,bytes,free,dev}
 }))
 const volumes=drives.map(({dev,...info})=>{
  const required=groups.get(dev)
  return {...info,required,low:info.free!==null&&info.free<required}
 })
 return {estimate,volumes,low:volumes.some(v=>v.low)}
}

export function requireSpace(report){
 const low=report.volumes.find(v=>v.low)
 if(!low)return
 const label={work:'work',exports:'export',temporary:'temporary'}[low.role]
 throw Object.assign(Error('Insufficient space on the '+label+' drive ('+low.drive+'). Allow about '+
  Math.ceil(low.required/MB)+' MB. Free up space or change folders in Settings → Storage.'),{status:507})
}