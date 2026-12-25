import {createHash} from 'node:crypto'
import {lstat,readFile} from 'node:fs/promises'

// The index is a disposable accelerator, never a source of project data.
// Validate both the file identity and its last change before using a row.
export async function backupStamp(path){
 const info=await lstat(path,{bigint:true})
 if(!info.isFile())throw Error('Use an ordinary backup file.')
 return [info.dev,info.ino,info.size,info.birthtimeNs,info.mtimeNs,info.ctimeNs].join(':')
}

const limit=4*1024*1024
const checksum=rows=>createHash('sha256').update(JSON.stringify(rows)).digest('hex')

export function recoveryIndex(path,atomicWrite,validId){
 let records,picker
 async function load(){
  if(records)return records
  try{
   const info=await lstat(path)
   if(info.isFile()&&info.size<=limit){
    const index=JSON.parse(await readFile(path,'utf8'))
    if(index.version===1&&Array.isArray(index.rows)&&index.checksum===checksum(index.rows)){
     if(index.picker&&index.pickerChecksum===checksum(index.picker))picker=index.picker
     const rows=new Map()
     for(const row of index.rows){
      const {id,stamp,name,projectIds}=row
      if(typeof id!=='string'||!validId(id.startsWith('backup-')?id.slice(7):id)||
         typeof stamp!=='string'||typeof name!=='string'||!Array.isArray(projectIds)||
         !projectIds.every(key=>typeof key==='string'))continue
      rows.set(id.startsWith('backup-')?'fallback':id,row)
     }
     return records=rows
    }
   }
  }catch{/* A missing or damaged cache is rebuilt from the original files. */}
  return records=new Map()
 }
 async function persist(){
  const rows=[...records.values()]
  const raw=JSON.stringify({version:1,rows,checksum:checksum(rows),picker,pickerChecksum:picker&&checksum(picker)})
  if(Buffer.byteLength(raw)>limit)return
  // A cache failure must never invalidate a successful save or restoration.
  await atomicWrite(path,raw,false).catch(()=>{})
 }
 // The same atomic cache write can include the launch list. A stamp mismatch
 // always sends the caller back to workspace.json, even after a restart.
 async function getPicker(stamp){
  await load()
  if(picker?.stamp===stamp)return picker.summary
 }
 async function setPicker(stamp,summary){
  await load()
  picker={stamp,summary}
 }
 return {load,persist,getPicker,setPicker}
}
