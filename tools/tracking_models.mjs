import {createHash} from 'node:crypto'
import {lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'

// These are the optional local files documented in THIRD_PARTY_NOTICES.md.
export const modelDigests=Object.freeze({
 'pose_landmarker_lite.task':'59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
 'face_landmarker.task':'64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
 'hand_landmarker.task':'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
})

export function checkModels(dir,expected=modelDigests){
 const missing=[],invalid=[]
 for(const [name,digest] of Object.entries(expected)){
  const path=join(dir,name)
  try{
   const info=lstatSync(path,{throwIfNoEntry:false})
   if(!info)missing.push(name)
   else if(!info.isFile()||info.size>16*1024*1024||
    createHash('sha256').update(readFileSync(path)).digest('hex')!==digest)invalid.push(name)
  }catch{invalid.push(name)}
 }
 return {enabled:missing.length===0&&invalid.length===0,missing,invalid}
}
