import {createHash} from 'node:crypto'
import {lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'

import {modelDigests} from '../src/trackingChannels.js'
export {modelDigests}

// Keep the exact verified bytes for a media response. Reopening the file
// after checking it would allow a replacement to bypass the checksum.
export function checkModels(dir,expected=modelDigests,requested){
 const missing=[],invalid=[]
 let content
 for(const [name,digest] of Object.entries(expected)){
  const path=join(dir,name)
  try{
   const info=lstatSync(path,{throwIfNoEntry:false})
   if(!info)missing.push(name)
   else if(!info.isFile()||info.nlink!==1||info.size>16*1024*1024)invalid.push(name)
   else{
    const bytes=readFileSync(path)
    if(createHash('sha256').update(bytes).digest('hex')!==digest)invalid.push(name)
    else if(name===requested)content=bytes
   }
  }catch{invalid.push(name)}
 }
 const enabled=missing.length+invalid.length<Object.keys(expected).length
 return {enabled,missing,invalid,...(content?{content}:{})}
}
