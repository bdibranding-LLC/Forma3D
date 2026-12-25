import {InterpolateLinear} from 'three'

// Called only on the newly solved, synchronized tracks. A held tuple can
// lose its interior keys, never either endpoint. In particular, retain the
// last still sample just before a blink, a gesture or a change of direction.
function retainedKeys(track) {
 const {times,values}=track,stride=track.getValueSize(),indices=[0]
 const linear=track.getInterpolation()===InterpolateLinear
 for(let i=1;i<times.length-1;i++){
  let held=linear
  for(let j=i*stride;held&&j<(i+1)*stride;j++){
   held=Object.is(values[j],values[j-stride])&&Object.is(values[j],values[j+stride])
  }
  if(!held)indices.push(i)
 }
 indices.push(times.length-1)
 return indices
}

export function compactMotionHolds(clip,shareInput=false){
 const times=clip.tracks[0]?.times
 if(!times||times.length<2)return clip
 // A loaded or already compacted clip can have independent time grids.
 // Its indices can no longer be compared across tracks.
 if(clip.tracks.some(t=>t.times!==times&&
  (t.times.length!==times.length||t.times.some((v,i)=>v!==times[i]))))return clip
 const groups=new Map(),needed=new Uint8Array(times.length)
 for(const track of clip.tracks){
  const indices=retainedKeys(track)
  const key=indices.length===times.length?'all':indices.join(',')
  let group=groups.get(key)
  if(!group){
   group={indices,tracks:[],stride:0}
   groups.set(key,group)
   for(const index of indices)needed[index]=1
  }
  group.tracks.push(track)
  group.stride+=track.getValueSize()
 }
 // Imported GLBs normally store just one time accessor. Keep sharing it
 // when a few saved samples cost less than another Float32 time array plus
 // its accessor and buffer-view metadata. Drop common holds either way.
 const common={indices:[]}
 for(let i=0;i<needed.length;i++)if(needed[i])common.indices.push(i)
 for(const group of groups.values()){
  const saved=(common.indices.length-group.indices.length)*group.stride*4
  const plan=shareInput&&saved<=group.indices.length*4+256?common:group
  const {indices}=plan
  plan.times??=indices.length===times.length?times:Float32Array.from(indices,i=>times[i])
  for(const track of group.tracks){
   if(indices.length!==times.length){
    const stride=track.getValueSize(),values=new Float32Array(indices.length*stride)
    for(let i=0;i<indices.length;i++){
     const offset=indices[i]*stride
     for(let j=0;j<stride;j++)values[i*stride+j]=track.values[offset+j]
    }
    track.values=values
   }
   track.times=plan.times
  }
 }
 return clip
}
