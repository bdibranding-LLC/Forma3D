import {Matrix4} from 'three'
import {readMotionGLB,writeMotionGLB,animateRiggedGLB,readSkeleton,compactFaceTargets} from './motionGLB.js'
import {anatomy,bindScan,jointsFor,parentOf,juniperSleeves} from './scanAnatomy.js'
import {releaseSleeves,juniperCuffs} from './scanSleeves.js'
import {cleanFootwear} from './scanSoles.js'
import {faceNames,faceTargets} from './scanFace.js'
import {separateLips} from './scanLips.js'
import {scanHands} from './slateHands.js'
import {tailorSlate} from './slateSweater.js'
import {lipRim,oralInterior} from './scanOral.js'
import {eyelids,lidNames} from './scanEyelids.js'
import {scanClip} from './scanMotion.js'
import {scanSettings} from './scanPerformance.js'
import {scanPeople} from './scanPortrait.js'

const sizes={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}
const types={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}
function bounds(p){
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
 for(let j=0;j<p.length;j+=3)for(let k=0;k<3;k++){
  min[k]=Math.min(min[k],p[j+k]);max[k]=Math.max(max[k],p[j+k])
 }
 return {min,max}
}

function skeleton(name,doc,store){
 const joints=jointsFor(name),bind=anatomy(name),inverse=new Float32Array(joints.length*16)
 const nodes=new Map()
 for(const [i,key] of joints.entries()){
  const parent=parentOf[key],world=bind[key]
  const translation=world.map((v,j)=>(v-(parent?bind[parent][j]:0))/1000)
  const node=doc.nodes.push({name:key,translation})-1
  nodes.set(key,node)
  if(parent)(doc.nodes[nodes.get(parent)].children??=[]).push(node)
  else doc.scenes[0].nodes.push(node)
  new Matrix4().makeTranslation(...world.map(x=>-x/1000)).toArray(inverse,i*16)
 }
 doc.skins=[{name:name+' rig',skeleton:nodes.get('Hips'),joints:[...nodes.values()],inverseBindMatrices:store(inverse,'MAT4')}]
}

// Separate only triangles around the face. A face expression should not
// allocate another position and normal texture for a million body and hair
// vertices. Copy all attributes at the boundary, including the skin weights.
function splitSurface(name,p,triangles){
 const first=name==='Juniper',eye=first?1586:1700
 const parts=[[],[]]
 for(let i=0;i<triangles.length;i+=3){
  const j=triangles[i]*3
  // Both captures contain a few collapsed triangles along atlas seams.
  // Drop them before compacting the indices so their isolated zero
  // normals never reach the new skin or its morph targets.
  const b=triangles[i+1]*3,c=triangles[i+2]*3
  const ux=p[b]-p[j],uy=p[b+1]-p[j+1],uz=p[b+2]-p[j+2]
  const vx=p[c]-p[j],vy=p[c+1]-p[j+1],vz=p[c+2]-p[j+2]
  if((uy*vz-uz*vy)**2+(uz*vx-ux*vz)**2+(ux*vy-uy*vx)**2<1e-26)continue
  const x=p[j]*1000,y=p[j+1]*1000,z=p[j+2]*1000
  const face=z>24&&y>eye-137&&y<eye+85&&Math.abs(x-(first?-8:4))<(first?79:93)
  parts[+face].push(triangles[i],triangles[i+1],triangles[i+2])
 }
 return parts.map(list=>{
  const map=new Int32Array(p.length/3).fill(-1),source=[]
  const indices=new Uint32Array(list.length)
  for(let i=0;i<list.length;i++){
   const v=list[i]
   if(map[v]===-1)map[v]=source.push(v)-1
   indices[i]=map[v]
  }
  return {indices,copy(data){
   const stride=data.length/map.length,values=new data.constructor(source.length*stride)
   for(let i=0;i<source.length;i++)for(let k=0;k<stride;k++)values[i*stride+k]=data[source[i]*stride+k]
   return values
  }}
 })
}

export function rigScan(name,bytes,lidAtlas){
 const {json,bin}=readMotionGLB(bytes)
 if(!Object.hasOwn(scanPeople,name)||json.nodes?.[0]?.name!==scanPeople[name]||json.skins||
   json.meshes?.length!==2||!lidAtlas?.byteLength)throw Error('Load the original Forma3D scan and matching eyelids.')
 function input(index,Type){
  const v=json.bufferViews[index]
  return new Type(bin.buffer,bin.byteOffset+(v.byteOffset??0),v.byteLength/Type.BYTES_PER_ELEMENT)
 }
 function read(id){
  const a=json.accessors[id]
  return input(a.bufferView,types[a.componentType])
 }
 const doc={asset:{...json.asset,copyright:json.asset.copyright+' Forma3D added rigging, animated eyelids and lips, mouth anatomy, expressions, wardrobe and footwear repairs, motion and articulated hands.'},
  scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],extensionsUsed:json.extensionsUsed,
  materials:json.materials,textures:json.textures,images:[],accessors:[],bufferViews:[],buffers:[{}]}
 const chunks=[]
 let length=0
 function pack(array){
  const raw=new Uint8Array(array.buffer??array,array.byteOffset??0,array.byteLength)
  const view=doc.bufferViews.push({buffer:0,byteOffset:length,byteLength:raw.byteLength})-1
  chunks.push(raw)
  const padding=(4-raw.byteLength%4)%4
  if(padding)chunks.push(new Uint8Array(padding))
  length+=raw.byteLength+padding
  return view
 }
 function store(array,type,extra={}){
  const componentType=array instanceof Uint8Array?5121:array instanceof Uint16Array?5123:array instanceof Uint32Array?5125:5126
  const bufferView=pack(array)
  if(type!=='MAT4')doc.bufferViews[bufferView].target=array instanceof Uint32Array?34963:34962
  return doc.accessors.push({bufferView,componentType,type,count:array.length/sizes[type],...extra})-1
 }
 function mesh(label,channels,indices,material,names,targets){
  const attributes={}
  for(const [key,array] of Object.entries(channels)){
   const type=({TEXCOORD_0:'VEC2',_FORMA_SKIN:'SCALAR',_FORMA_ROUGHNESS:'SCALAR',
    COLOR_0:array instanceof Uint8Array?'VEC4':'VEC3',JOINTS_0:'VEC4',WEIGHTS_0:'VEC4'})[key]??'VEC3'
   const extra=key==='POSITION'?bounds(array):(key==='WEIGHTS_0'||key==='COLOR_0'&&array instanceof Uint8Array)?{normalized:true}:{}
   attributes[key]=store(array,type,extra)
  }
  const prim={attributes,indices:store(indices,'SCALAR'),material}
  const obj={name:label,primitives:[prim]}
  if(names){
   obj.extras={targetNames:names}
   obj.weights=names.map(()=>0)
   prim.targets=targets.map(({position,normal})=>({
    POSITION:store(position,'VEC3',bounds(position)),NORMAL:store(normal,'VEC3')
   }))
  }
  const id=doc.nodes.push({name:label,skin:0,mesh:doc.meshes.push(obj)-1})-1
  doc.scenes[0].nodes.push(id)
  return id
 }
 for(const image of json.images)doc.images.push({...image,bufferView:pack(input(image.bufferView,Uint8Array))})
 const eyeTexture=doc.textures.push({source:doc.images.push({bufferView:pack(lidAtlas),mimeType:'image/jpeg'})-1})-1
 const lidMaterial=doc.materials.push({name:'Moving eyelids',doubleSided:true,extras:{formaPortrait:'scan-v1'},
  pbrMetallicRoughness:{baseColorTexture:{index:eyeTexture},metallicFactor:0,roughnessFactor:.61}})-1
 skeleton(name,doc,store)
 function skin(prim,body){
  let attrs=Object.fromEntries(Object.entries(prim.attributes).map(([key,id])=>[key,read(id)]))
  let indices=read(prim.indices),arms,soles,lining,sweater
  if(body){
   ;({attrs,indices,soles}=cleanFootwear(name,attrs,indices))
   if(name==='Juniper'){
    const sleeve=juniperSleeves(attrs.POSITION,indices)
    ;({attrs,indices,arms,lining}=releaseSleeves(attrs,indices,sleeve))
   }else ({attrs,indices,arms,sweater}=tailorSlate(attrs,indices))
  }
  const {joint,weight}=bindScan(name,attrs.POSITION,arms)
  return {attrs:{...attrs,JOINTS_0:joint,WEIGHTS_0:weight},indices,soles,lining,sweater}
 }
 const body=skin(json.meshes[0].primitives[0],true)
 const [clothed,head]=splitSurface(name,body.attrs.POSITION,body.indices)
 const copy=part=>Object.fromEntries(Object.entries(body.attrs).map(([key,a])=>[key,part.copy(a)]))
 mesh(name+' body',copy(clothed),clothed.indices,0)
 const hair=skin(json.meshes[1].primitives[0],false)
 mesh('Fine hair',hair.attrs,hair.indices,1)
 const face=separateLips(name,copy(head),head.indices)
 const faceSkin=bindScan(name,face.attrs.POSITION,null)
 Object.assign(face.attrs,{JOINTS_0:faceSkin.joint,WEIGHTS_0:faceSkin.weight})
 const targets=faceTargets(name,face.attrs.POSITION,face.attrs.NORMAL,face.bank)
 mesh('Expression',face.attrs,face.indices,0,faceNames,targets)
 const lining=lipRim(name,face,targets),bite=oralInterior(name)
 const oralMaterial=(name,roughness)=>doc.materials.push({name,doubleSided:true,
  pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:roughness}})-1
 mesh('OralRim',lining.attrs,lining.indices,oralMaterial('Inner lip',.67),faceNames,lining.targets)
 mesh('OralInterior',bite.attrs,bite.indices,oralMaterial('Oral interior',.46),bite.names,bite.targets)
 const lid=eyelids(name,face.attrs.POSITION,face.indices)
 if(body.lining)for(let i=1;i<lid.uv.length;i+=2)lid.uv[i]*=.5
 const {joint,weight}=bindScan(name,lid.positions,null)
 mesh('Eyelids',{POSITION:lid.positions,NORMAL:lid.normals,TEXCOORD_0:lid.uv,_FORMA_SKIN:lid.skin,
  _FORMA_ROUGHNESS:lid.roughness,JOINTS_0:joint,WEIGHTS_0:weight},lid.indices,lidMaterial,lidNames,lid.targets)
 const rubber=doc.materials.push({name:'Rubber',pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:.74}})-1
 const sole=bindScan(name,body.soles.attrs.POSITION,null)
 mesh('Outsoles',{...body.soles.attrs,JOINTS_0:sole.joint,WEIGHTS_0:sole.weight},body.soles.indices,rubber)
 if(body.sweater){
  const {attrs,arms,indices}=body.sweater
  const cloth=bindScan(name,attrs.POSITION,arms)
  mesh('Tailored sweater',{...attrs,JOINTS_0:cloth.joint,WEIGHTS_0:cloth.weight},indices,0)
 }
 for(const [i,surface] of scanHands(name).entries()){
  const material=oralMaterial(i?'Natural nails':'Hand skin',i?.35:.58)
  doc.materials[material].extras={formaPortrait:'scan-v1'}
  mesh(i?'Nails':'Hands',surface.attrs,surface.indices,material)
 }
 if(body.lining){
  const cuffs=juniperCuffs(),edge=bindScan(name,cuffs.attrs.POSITION,cuffs.arms)
  mesh('Knit cuffs',{...cuffs.attrs,JOINTS_0:edge.joint,WEIGHTS_0:edge.weight},cuffs.indices,oralMaterial('Knit',.85))
  const {attrs,arms,indices}=body.lining
  const cloth=bindScan(name,attrs.POSITION,arms)
  const material=doc.materials.push({name:'Lining',doubleSided:true,
   pbrMetallicRoughness:{baseColorTexture:{index:eyeTexture},metallicFactor:0,roughnessFactor:.78}})-1
  mesh('Sleeve seams',{...attrs,JOINTS_0:cloth.joint,WEIGHTS_0:cloth.weight},indices,material)
 }
 return compactFaceTargets(writeMotionGLB(doc,chunks,length))
}

export function animateScan(name,rig,settings){
 const {json,bin}=readMotionGLB(rig)
 const face=json.nodes.findIndex(n=>n.name==='Expression'),lids=json.nodes.findIndex(n=>n.name==='Eyelids')
 if(!scanSettings(settings)||!Object.hasOwn(scanPeople,name)||json.skins?.[0]?.name!==name+' rig'||face<0||lids<0)
  throw Error('Choose a Forma3D performance and its matching scan.')
 const rim=json.nodes.findIndex(n=>n.name==='OralRim')
 const bite=json.nodes.findIndex(n=>n.name==='OralInterior')
 if(rim<0||bite<0)throw Error('Rebuild the performance from the original scan.')
 const clip=scanClip(name,settings,face,lids,rim,bite,json.meshes[json.nodes[bite].mesh].extras.targetNames)
 json.asset.extras={...json.asset.extras,scanMotion:scanSettings(settings)}
 return animateRiggedGLB({json,bin,skeleton:readSkeleton(json)},clip,true)
}
