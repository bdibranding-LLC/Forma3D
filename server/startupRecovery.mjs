import {constants,copyFile,lstat,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {pbrKinds} from '../src/pbrLibrary.js'

const assetKey=/^[a-f0-9-]{36}\.(jpg|jpeg|png|webp|mp4|webm|obj|glb)$/

function referencedFiles(db){
 const keys=new Set()
 function add(file){
  if(typeof file?.key==='string'&&assetKey.test(file.key))keys.add(file.key)
 }
 function collect(project){
  for(const file of project?.files??[])add(file)
  for(const item of project?.wardrobeItems??[]){
   for(const file of item?.pieces??[])add(file)
   for(const file of item?.piercingFiles??[])add(file)
   add(item?.charm)
  }
 }
 function include(project){
  collect(project)
  for(const item of project?.instances??[]){
   collect(item.project)
   collect(item.motion?.original)
  }
 }
 for(const project of db.projects)include(project)
 for(const versions of Object.values(db.versions??{}))for(const entry of versions)include(entry.project)
 return keys
}

// Only copy workspace media. Credentials, provider jobs and the original
// autosaves stay where they are. Never follow a link supplied by a snapshot.
async function copyMedia(data,target,folder,keys){
 const from=join(data,folder),to=join(target,folder)
 const info=async path=>{
  try{return await lstat(path)}catch(error){if(error.code!=='ENOENT')throw error}
 }
 const root=await info(from)
 if(!root)return
 if(!root.isDirectory())throw Error('Check the '+folder+' folder before recovering this workspace.')
 await mkdir(to)
 for(const key of keys){
  const file=join(from,key),source=await info(file)
  if(!source)continue
  if(!source.isFile())throw Error('The workspace contains a linked file. Check the '+folder+' folder.')
  await copyFile(file,join(to,key),constants.COPYFILE_EXCL|constants.COPYFILE_FICLONE)
 }
}

export async function openBackupCopy(settings,state,id){
 const {workspace,data,preferences,revision}=state
 const check=()=>{
  if(settings.active!==state||settings.updating)throw Object.assign(Error('The workspace changed. Reload Forma3D.'),{status:409})
 }
 check()
 const backup=await workspace.recover(id,{startup:true})
 const keys=referencedFiles(backup)
 const folder=await mkdtemp(join(data,'Recovered-'+new Date().toISOString().slice(0,10)+'-'))
 try{
  await copyMedia(data,folder,'assets',keys)
  await copyMedia(data,folder,'materials',pbrKinds.map(kind=>kind+'.tile'))
  await writeFile(join(folder,'workspace.json'),JSON.stringify({...backup,revision:randomUUID()}),{flag:'wx',flush:true})
  check()
  // Reuse the normal folder switch, including its validation and job checks.
  return await settings.update({revision,preferences:{...preferences,projectPath:folder}})
 }catch(error){
  // The only disposable path is this attempt's newly allocated directory.
  if(settings.active.data!==folder)await rm(folder,{recursive:true,force:true}).catch(()=>{})
  throw error
 }
}
