import {AnimationClip,Float32BufferAttribute,Group,Matrix4,Mesh,Quaternion,QuaternionKeyframeTrack,Scene,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {included} from './model.js'
import {objectExportInfo,uniqueName} from './objectExportInfo.js'
import {createObjectPreview} from './objectPreview.js'
import {propClips} from './propClips.js'
import {activeScope} from './workspaceSession.js'
export {objectExportInfo}

const yaw={'+Z':0,'+X':Math.PI/2,'-Z':Math.PI,'-X':-Math.PI/2}
const duration=6

function propLabels(info,files){
 const meshes=new Set(info.parts.map(part=>part.name.toLowerCase()))
 const materials=new Set(),ids=files.map(file=>file.key.slice(0,8))
 const clipNames=new Set(['rotation loop'])
 // Accept short display labels including Blender's numeric suffix. Discard
 // paths, URLs, arbitrary metadata and generated file IDs in their entirety.
 function safe(value){
  if(typeof value!=='string'||!/^[\p{L}\p{N}\p{M}_ -]{1,80}(?:\.\d{1,4})?$/u.test(value))return
  const lower=value.toLowerCase()
  if(/[\p{L}\p{N}]/u.test(value)&&!ids.some(id=>lower.includes(id)))return value
 }
 return {
  mesh(source,parser,fallback){
   // GLTFLoader strips separators from node names. Check the original label
   // before sanitizing it and never use arbitrary extras as a name.
   const ref=parser?.associations.get(source)
   const name=parser?(parser.json.nodes?.[ref?.nodes]?.name||parser.json.meshes?.[ref?.meshes]?.name):source.name
   return uniqueName(safe(name)||fallback,meshes)
  },
  material(name){return uniqueName(safe(name)||'Material',materials)},
  clip(name,part,index){
   const base=safe(name)||part+' clip '+(index+1)
   let label=base
   for(let i=2;clipNames.has(label.toLowerCase());i++)label=base+' '+i
   clipNames.add(label.toLowerCase())
   return label
  }
 }
}

// Export the evaluated geometry with the pivot at the mesh's local origin.
function bakedMesh(source,transform){
 const geometry=source.geometry.clone()
 geometry.userData={}
 const deformed=source.isSkinnedMesh||source.morphTargetInfluences?.some(Boolean)
 const position=geometry.attributes.position
 if(deformed||!(position.array instanceof Float32Array)){
  const xyz=new Float32BufferAttribute(position.count*3,3),v=new Vector3()
  for(let i=0;i<position.count;i++)source.getVertexPosition(i,v).toArray(xyz.array,i*3)
  geometry.setAttribute('position',xyz)
 }
 geometry.morphAttributes={}
 geometry.deleteAttribute('skinIndex')
 geometry.deleteAttribute('skinWeight')
 geometry.applyMatrix4(transform)
 // Mirroring at the source node swaps the triangle winding once baked.
 if(transform.determinant()<0){
  if(!geometry.index)geometry.setIndex(Array.from({length:position.count},(_,i)=>i))
  const indices=geometry.index.array
  for(let i=0;i<indices.length;i+=3){
   const temp=indices[i]
   indices[i]=indices[i+1]
   indices[i+1]=temp
  }
  const tangent=geometry.attributes.tangent
  if(tangent)for(let i=0;i<tangent.count;i++)tangent.setW(i,-tangent.getW(i))
 }
 if(deformed){
  geometry.deleteAttribute('tangent')
  geometry.computeVertexNormals()
 }
 return new Mesh(geometry,source.material)
}

// Keep GPU instancing compact. Decomposing a nonuniform stretch followed by
// a rotation loses shear, so retain just the source transforms for these nodes.
function instanceGroup(source,group,scale){
 let branch=source.clone(false)
 branch.userData={}
 branch.geometry.userData={}
 for(let p=source.parent;p!==group;p=p.parent){
  const level=new Group().add(branch)
  level.position.copy(p.position)
  level.quaternion.copy(p.quaternion)
  level.scale.copy(p.scale)
  branch=level
 }
 const root=new Group().add(branch)
 root.scale.copy(group.scale).multiplyScalar(scale)
 return root
}

// For an animated part the original node hierarchy is the coordinate system
// of the keys. Keep edit transforms outside it, including nonuniform stretch.
// Bind by glTF node index and a fresh UUID, even for repeated or renamed parts.
async function animatedPart(group,part,info,labels,parser,clips,animations){
 const nodes=new Map(),identity=new Matrix4()
 function copy(node){
  if(!node.visible)return
  const children=node.children.map(copy).filter(Boolean)
  if(!children.length&&!node.isMesh)return
  const target=node.isInstancedMesh?node.clone(false):node.isMesh?bakedMesh(node,identity):new Group()
  if(node.isInstancedMesh){
   target.userData={}
   target.geometry.userData={}
  }
  if(children.length)target.add(...children)
  target.position.copy(node.position)
  target.quaternion.copy(node.quaternion)
  target.scale.copy(node.scale)
  const index=parser.associations.get(node)?.nodes
  if(index!=null)nodes.set(index,target)
  if(node.isMesh||index!=null)target.name=labels.mesh(node,parser,part.name+'_node')
  return target
 }
 const root=copy(group)
 if(!root)throw Error('This prop has no visible mesh.')
 root.scale.multiplyScalar(info.scale)
 const loaded=await parser.getDependencies('animation')
 for(const {name,index} of clips){
  const channels=parser.json.animations[index].channels
  const tracks=loaded[index].tracks
  const error='Could not match imported clip to the edited prop. '+name
  if(tracks.length!==channels.length)throw Error(error)
  const bound=tracks.map((track,i)=>{
   const {node,path}=channels[i].target
   const target=nodes.get(node),property={translation:'position',rotation:'quaternion',scale:'scale'}[path]
   if(!target||!track.name.endsWith('.'+property))throw Error(error)
   const result=track.clone()
   result.name=target.uuid+'.'+property
   return result
  })
  const clip=new AnimationClip(labels.clip(name,part.name,index),loaded[index].duration,bound)
  clip.userData.forma3d={version:1,source:'imported',part:part.name}
  animations.push(clip)
 }
 return root
}

function staticPart(group,part,info,labels,parser){
 group.updateMatrixWorld(true)
 // Invert just the pivot's rigid transform so scale, stretch, pivot offset
 // and every nested source transform end up in each part's vertex data.
 const basis=new Matrix4().compose(group.position,group.quaternion,new Vector3(1,1,1)).invert()
 basis.premultiply(new Matrix4().makeScale(info.scale,info.scale,info.scale))
 const meshes=[],sources=[]
 group.traverseVisible(node=>{
  if(!node.isMesh)return
  sources.push(node)
  if(node.isInstancedMesh)meshes.push(instanceGroup(node,group,info.scale))
  else meshes.push(bakedMesh(node,new Matrix4().multiplyMatrices(basis,node.matrixWorld)))
 })
 if(!meshes.length)throw Error('This prop has no visible mesh.')
 const root=meshes.length===1?meshes[0]:new Group().add(...meshes)
 let index=0
 root.traverse(node=>{
  if(node===root||!node.isMesh)return
  node.name=labels.mesh(sources[index],parser,part.name+'_'+(index+1))
  index++
 })
 return root
}

function spinTrack(root,spin,fps){
 const axis=new Vector3(),q=new Quaternion(),keys=[],times=[]
 axis[spin]=1
 // Interpolating only the start and end quaternion would give no rotation.
 for(let i=0;i<=fps*duration;i++){
  times.push(i/fps)
  q.setFromAxisAngle(axis,2*Math.PI*i/(fps*duration)).premultiply(root.quaternion)
  keys.push(...q.toArray())
 }
 return new QuaternionKeyframeTrack(root.uuid+'.quaternion',times,keys)
}

export async function exportObjectGLB(project,options={},models){
 const info=objectExportInfo(project,options),files=included(project)
 const labels=propLabels(info,files)
 const scope=activeScope,signal=options.signal??new AbortController().signal
 const check=()=>{
  signal.throwIfAborted()
  if(scope!==activeScope)throw Error('The workspace changed. Reopen the object before exporting.')
 }
 check()
 const {loadModel,disposeModel}=models??await import('./Scene.jsx')
 const scene=new Scene(),tracks=[],loaded=[],animations=[]
 const turn=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw[info.front])
 scene.userData.forma3d=info
 try{
  for(const [i,part] of info.parts.entries()){
   check()
   let parser
   const file=files[i],group=await loadModel(file.key,signal,undefined,undefined,value=>{parser=value})
   const entry={group}
   loaded.push(entry)
   check()
   entry.preview=createObjectPreview(group,parser)
   entry.preview.update(file)
   const clips=options.includeClips===false?[]:propClips(parser?.json).filter(c=>c.supported)
   const root=clips.length?await animatedPart(group,part,info,labels,parser,clips,animations):
    staticPart(group,part,info,labels,parser)
   root.name=part.name
   root.userData.forma3d={version:1,...part}
   root.position.copy(group.position).multiplyScalar(info.scale).applyQuaternion(turn)
   root.quaternion.copy(turn).multiply(group.quaternion)
   scene.add(root)
   if(part.spin)tracks.push(spinTrack(root,part.spin,info.fps))
  }
  if(tracks.length){
   const clip=new AnimationClip('Rotation loop',duration,tracks)
   clip.userData.forma3d={version:1,loop:true,duration,fps:info.fps}
   animations.push(clip)
  }
  const exporter=new GLTFExporter().register(()=>({
   writeMesh(mesh,def){def.name=mesh.name},
   writeMaterialAsync(material,def){
    delete def.extras
    def.name=labels.material(material.name)
   },
   writeTexture(texture,def){delete def.name}
  }))
  if(models?.imagePlugin)exporter.register(models.imagePlugin)
  const bytes=await exporter.parseAsync(scene,{binary:true,animations})
  check()
  return new Uint8Array(bytes)
 }finally{
  scene.traverse(node=>node.isInstancedMesh?node.dispose():node.geometry?.dispose())
  for(const {group,preview} of loaded){
   preview?.dispose()
   disposeModel(group)
  }
 }
}
