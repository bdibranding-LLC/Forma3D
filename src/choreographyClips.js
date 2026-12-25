import {AnimationClip,InterpolateDiscrete,InterpolateLinear,NumberKeyframeTrack,PropertyBinding,
 QuaternionKeyframeTrack,VectorKeyframeTrack} from 'three'
import {readMotionGLB} from './motionGLB.js'
import {assetURL} from './workspaceSession.js'

// Read just the animation in a saved Forma take. Copy the few required
// accessors so cached tracks do not retain the entire mesh and texture GLB.
export function readTakeClip(bytes){
 const {json,bin}=readMotionGLB(bytes)
 const source=json.animations?.find(c=>c.name==='Forma Walk')??json.animations?.[0]
 const invalid='This GLB has no compatible Forma animation.'
 if(!source?.channels?.length)throw Error(invalid)
 const cached=new Map()
 function floats(index){
  if(cached.has(index))return cached.get(index)
  const a=json.accessors[index],view=json.bufferViews[a.bufferView]
  const width={SCALAR:1,VEC3:3,VEC4:4}[a.type],stride=view.byteStride??width*4
  const start=a.byteOffset??0,offset=view.byteOffset??0
  if(!width||!Number.isSafeInteger(a.count)||a.count<1||a.componentType!==5126||a.sparse||view.buffer!==0||
   !Number.isSafeInteger(offset)||!Number.isSafeInteger(start)||offset<0||start<0||
   !Number.isSafeInteger(stride)||stride<width*4||start+(a.count-1)*stride+width*4>view.byteLength||
   offset+view.byteLength>bin.byteLength)throw Error(invalid)
  const values=new Float32Array(width*a.count)
  if(stride===width*4)values.set(new Float32Array(bytes,bin.byteOffset+offset+start,values.length))
  else for(let i=0;i<a.count;i++)values.set(new Float32Array(bytes,bin.byteOffset+offset+start+i*stride,width),i*width)
  if(!values.every(Number.isFinite))throw Error(invalid)
  cached.set(index,values)
  return values
 }
 const tracks=[]
 for(const {sampler,target} of source.channels){
  const node=json.nodes[target.node],s=source.samplers[sampler]
  if(!node||!['STEP','LINEAR'].includes(s.interpolation??'LINEAR'))throw Error(invalid)
  const name=PropertyBinding.sanitizeNodeName(node.name??json.meshes?.[node.mesh]?.name??'')
  const times=floats(s.input),values=floats(s.output)
  const interpolation=s.interpolation==='STEP'?InterpolateDiscrete:InterpolateLinear
  const width=values.length/times.length
  if(target.path==='weights'&&Number.isInteger(width)){
   const track=new NumberKeyframeTrack(name+'.morphTargetInfluences',times,values,interpolation)
   track.targets=json.meshes?.[node.mesh]?.extras?.targetNames
   tracks.push(track)
  }else if(target.path==='rotation'&&width===4){
   tracks.push(new QuaternionKeyframeTrack(name+'.quaternion',times,values,interpolation))
  }else if(['translation','scale'].includes(target.path)&&width===3){
   tracks.push(new VectorKeyframeTrack(name+(target.path==='scale'?'.scale':'.position'),times,values,interpolation))
  }else throw Error(invalid)
 }
 return new AnimationClip(source.name??'Take',-1,tracks)
}

export async function loadTakeClip(file,signal){
 const response=await fetch(assetURL(file.key),{signal,redirect:'error'})
 if(!response.ok)throw Error('Could not load the saved take.')
 const bytes=await response.arrayBuffer()
 signal.throwIfAborted()
 return readTakeClip(bytes)
}
