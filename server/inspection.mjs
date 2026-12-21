import {createHash,randomUUID} from 'node:crypto'
import {lstat,readFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'

// Only revisit the exact GLBs published by a recent successful editor export.
// Never accept a client path or expose other files alongside the export.
export function inspectionCache(){
 const recent=new Map()
 return {
  remember(result,state){
   const id=randomUUID()
   const files=new Map([['main',result],...(result.companions||[]).map(file=>[file.role,file])])
   if(recent.size>=8)recent.delete(recent.keys().next().value)
   recent.set(id,{state,files,folder:dirname(result.path),expires:Date.now()+15*60*1000})
   return id
  },
  async read(path,state){
   const [id,role,...rest]=path.split('/')
   const record=recent.get(id),file=record?.files.get(role)
   const missing=Object.assign(Error('Export changed or expired. Save the asset again to inspect it.'),{status:404})
   if(!file||rest.length||record.state!==state||Date.now()>record.expires)throw missing
   try{
    const location=join(record.folder,file.file)
    const folder=await lstat(record.folder),info=await lstat(location)
    if(!folder.isDirectory()||!info.isFile()||info.nlink!==1||info.size!==file.bytes)throw missing
    const bytes=await readFile(location)
    if(createHash('sha256').update(bytes).digest('hex')!==file.sha256)throw missing
    return bytes
   }catch{throw missing}
  }
 }
}
