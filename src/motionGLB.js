import {Bone,Group} from 'three'

const invalid='Choose a self-contained GLB with an embedded humanoid rig.'
const jsonChunk=0x4e4f534a,binChunk=0x004e4942
const materialExtensions=new Set([
 'KHR_materials_unlit','KHR_materials_clearcoat','KHR_materials_dispersion','KHR_materials_sheen',
 'KHR_materials_transmission','KHR_materials_ior','KHR_materials_volume','KHR_materials_specular',
 'KHR_materials_iridescence','KHR_materials_anisotropy','KHR_materials_emissive_strength','KHR_texture_transform'
])

export function readMotionGLB(bytes){
 const view=new DataView(bytes)
 const word=offset=>view.getUint32(offset,true)
 if(bytes.byteLength<28||word(0)!==0x46546c67||word(4)!==2||word(8)!==bytes.byteLength||word(16)!==jsonChunk)
  throw Error(invalid)
 const offset=20+word(12)
 if(offset+8>bytes.byteLength||word(offset+4)!==binChunk||offset+8+word(offset)!==bytes.byteLength)
  throw Error(invalid)
 const json=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,word(12))))
 if(json.buffers?.length!==1||json.buffers[0].uri||json.buffers[0].byteLength>word(offset)||
    json.images?.some(image=>image.uri&&!/^data:/i.test(image.uri)))throw Error(invalid)
 return {json,bin:new Uint8Array(bytes,offset+8)}
}

// A rigged GLB already has skin weights, inverse binds and possibly large
// textured meshes. Solve just its node transforms, then append a new clip
// without decoding or re-encoding any of the original binary payload.
export function readSkeleton(json){
 const root=new Group(),seen=new Set(),joints=new Set()
 function visit(index,parent,depth){
  const node=json.nodes?.[index]
  if(!node||seen.has(index)||depth>256)throw Error(invalid)
  seen.add(index)
  if(node.mesh!=null&&node.skin!=null){
   for(const joint of json.skins[node.skin]?.joints??[])joints.add(joint)
  }
  const bone=new Bone()
  bone.name=node.name??''
  bone.userData.index=index
  if(node.matrix){
   bone.matrix.fromArray(node.matrix).decompose(bone.position,bone.quaternion,bone.scale)
  }else{
   if(node.translation)bone.position.fromArray(node.translation)
   if(node.rotation)bone.quaternion.fromArray(node.rotation)
   if(node.scale)bone.scale.fromArray(node.scale)
  }
  parent.add(bone)
  for(const child of node.children??[])visit(child,bone,depth+1)
 }
 for(const index of json.scenes?.[json.scene??0]?.nodes??[])visit(index,root,0)
 const byName=new Map()
 root.traverse(bone=>{
  if(!bone.isBone)return
  if(!joints.has(bone.userData.index))bone.isBone=false
  else byName.set(bone.name,bone)
 })
 return {root,byName}
}

// Studio replacements reuse the exported skin. Only reclaim a previous
// Forma take when the entire suffix still consists of our private tracks.
// Unknown extensions may refer to accessors or buffer views of their own.
function withoutPreviousTake(json,bin){
 const [clip]=json.animations??[]
 const version=clip?.extras?.formaMotionTail
 if(json.animations?.length!==1||![1,2].includes(version)||!Array.isArray(clip.samplers)||!clip.samplers.length)return bin
 const extensions=[...(json.extensionsUsed??[]),...(json.extensionsRequired??[])]
 if(extensions.some(e=>!materialExtensions.has(e)))return bin
 // Version 1 has one shared time array. Version 2 has multiple schedules,
 // still contiguous and entirely before the private per-channel outputs.
 const inputs=new Set(clip.samplers.map(s=>s?.input)).size
 if(version===1?inputs!==1:inputs<2)return bin
 const count=clip.samplers.length+inputs
 const a=json.accessors.length-count,v=json.bufferViews.length-count
 if(a<1||v<1)return bin
 for(const [i,sampler] of clip.samplers.entries()){
  if(!Number.isInteger(sampler?.input)||sampler.input<a||sampler.input>=a+inputs||
     sampler.output!==a+inputs+i)return bin
 }
 const start=json.bufferViews[v].byteOffset
 if(!Number.isSafeInteger(start)||start<=0||start%4)return bin
 let offset=start
 for(let i=0;i<count;i++){
  const view=json.bufferViews[v+i],accessor=json.accessors[a+i]
  if(accessor.bufferView!==v+i||
     view.buffer!==0||view.byteOffset!==offset||!(view.byteLength>0))return bin
  offset+=view.byteLength
 }
 if(offset!==bin.byteLength||json.bufferViews.slice(0,v).some(b=>(b.byteOffset??0)+b.byteLength>start)||
    json.accessors.slice(0,a).some(b=>b.bufferView>=v||b.sparse?.indices.bufferView>=v||b.sparse?.values.bufferView>=v)||
    json.images?.some(image=>image.bufferView>=v)||json.skins?.some(skin=>skin.inverseBindMatrices>=a))return bin
 for(const mesh of json.meshes){
  for(const p of mesh.primitives){
   if(p.indices>=a||[p.attributes,...(p.targets??[])].some(attrs=>Object.values(attrs).some(id=>id>=a)))return bin
  }
 }
 json.accessors.length=a
 json.bufferViews.length=v
 return bin.subarray(0,start)
}

export function animateRiggedGLB({json,bin,skeleton:{byName}},clip,replace){
 if(replace)bin=withoutPreviousTake(json,bin)
 const arrays=[bin]
 let length=bin.byteLength
 function store(array,type,count,bounds={}){
  const bufferView=json.bufferViews.push({buffer:0,byteOffset:length,byteLength:array.byteLength})-1
  arrays.push(new Uint8Array(array.buffer,array.byteOffset,array.byteLength))
  length+=array.byteLength
  return json.accessors.push({bufferView,componentType:5126,type,count,...bounds})-1
 }
 const inputs=new Map()
 for(const {times} of clip.tracks){
  if(!inputs.has(times))inputs.set(times,store(times,'SCALAR',times.length,{min:[times[0]],max:[times.at(-1)]}))
 }
 const animation={name:clip.name,channels:[],samplers:[],extras:{formaMotionTail:inputs.size===1?1:2}}
 for(const {name,times,values} of clip.tracks){
  const input=inputs.get(times)
  if(name.endsWith('.morphTargetInfluences')){
   const index=Number(name.split('.')[0])
   const output=store(values,'SCALAR',values.length)
   const sampler=animation.samplers.push({input,output})-1
   animation.channels.push({sampler,target:{node:index,path:'weights'}})
   continue
  }
  const bone=byName.get(name.slice(0,name.lastIndexOf('.')))
  const index=bone.userData.index,node=json.nodes[index]
  // glTF animation targets require TRS even if the original bind used a matrix.
  if(node.matrix){
   delete node.matrix
   node.translation=bone.position.toArray()
   node.rotation=bone.quaternion.toArray()
   node.scale=bone.scale.toArray()
  }
  const rotate=name.endsWith('.quaternion')
  const output=store(values,rotate?'VEC4':'VEC3',times.length)
  const sampler=animation.samplers.push({input,output})-1
  animation.channels.push({sampler,target:{node:index,path:rotate?'rotation':name.endsWith('.scale')?'scale':'translation'}})
 }
 json.animations=[animation]
 return writeMotionGLB(json,arrays,length)
}

// Only used on fresh, self-contained Forma exports from GLTFExporter.
// Most face controls affect a small patch of a large scan or groom. Store
// those patches as standard glTF sparse accessors without quantizing deltas.
export function compactFaceTargets(bytes){
 const {json,bin}=readMotionGLB(bytes)
 const views=json.bufferViews
 const arrays=views.map(v=>bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength))
 const originalCount=views.length,refs=new Map()
 for(const a of json.accessors)refs.set(a.bufferView,(refs.get(a.bufferView)??0)+1)
 const targets=new Set()
 for(const mesh of json.meshes)for(const p of mesh.primitives){
  for(const t of p.targets??[])for(const id of Object.values(t))targets.add(id)
 }
 for(const id of targets){
  const a=json.accessors[id],i=a.bufferView,v=views[i]
  if(!v||refs.get(i)!==1||a.sparse||a.byteOffset||a.count<1024||
     a.type!=='VEC3'||a.componentType!==5126||v.byteLength!==a.count*12||
     (v.byteStride&&v.byteStride!==12))continue
  const data=new Float32Array(bin.buffer,bin.byteOffset+(v.byteOffset??0),a.count*3)
  const ids=[]
  for(let j=0;j<a.count;j++){
   const k=j*3
   if(data[k]||data[k+1]||data[k+2])ids.push(j)
  }
  if(!ids.length||ids.length*16>=v.byteLength)continue
  const values=new Float32Array(3*ids.length)
  for(let j=0;j<ids.length;j++){
   const k=ids[j]*3
   values[3*j]=data[k]
   values[3*j+1]=data[k+1]
   values[3*j+2]=data[k+2]
  }
  delete a.bufferView
  delete a.byteOffset
  a.sparse={count:ids.length,indices:{bufferView:arrays.length,componentType:5125},values:{bufferView:i}}
  views[i]={buffer:0,byteLength:values.byteLength}
  arrays[i]=new Uint8Array(values.buffer)
  views.push({buffer:0,byteLength:ids.length*4})
  arrays.push(new Uint8Array(Uint32Array.from(ids).buffer))
 }
 if(views.length===originalCount)return bytes
 let length=0
 const aligned=[]
 for(const [i,array] of arrays.entries()){
  views[i].byteOffset=length
  aligned.push(array)
  const padding=(4-array.byteLength%4)%4
  if(padding)aligned.push(new Uint8Array(padding))
  length+=array.byteLength+padding
 }
 return writeMotionGLB(json,aligned,length)
}

export function writeMotionGLB(json,arrays,length){
 json.buffers[0].byteLength=length
 const encoded=new TextEncoder().encode(JSON.stringify(json))
 const padded=Math.ceil(encoded.length/4)*4
 const out=new Uint8Array(28+padded+length)
 const header=new DataView(out.buffer)
 const write=(offset,word)=>header.setUint32(offset,word,true)
 write(0,0x46546c67);write(4,2);write(8,out.byteLength)
 write(12,padded);write(16,jsonChunk)
 out.set(encoded,20)
 out.fill(32,20+encoded.length,20+padded)
 write(20+padded,length);write(24+padded,binChunk)
 let offset=28+padded
 for(const array of arrays){out.set(array,offset);offset+=array.byteLength}
 return out.buffer
}
