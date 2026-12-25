import {rigScan,animateScan} from './scanRig.js'

// The source and result transfer ownership, so a full-resolution scan
// does not get cloned on the editor thread while the rig is being built.
self.onmessage=({data:{name,source,lids,motion}})=>{
 try{
  const bytes=animateScan(name,rigScan(name,source,lids),motion)
  self.postMessage({bytes},[bytes])
 }catch(error){
  self.postMessage({error:error.message})
 }
}
