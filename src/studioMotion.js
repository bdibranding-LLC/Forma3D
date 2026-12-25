import {BufferAttribute,BufferGeometry,Group,Matrix4,SkinnedMesh,Vector3,Color} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {performanceClip} from './retargetMotion.js'
import {compactFaceTargets} from './motionGLB.js'
import {prepareFingers} from './fingerMotion.js'
import {brandonRig} from './brandonWalkRig.js'
import {studioFibers} from './studioFibers.js'
import {displayPose} from './poses.js'
import {sculptFor} from './sculpt.js'
import {facialHairColor} from './facialHair.js'
import {parseHairColor} from './hairColor.js'

// BodyRig v48 deform pivots after worker/display_pose.py. These are the
// same three sets of arm anchors used by the fitted clothing preview.
const pivots={
 'spine.001':[0,1.0509,-.0287],'spine.003':[0,1.183,-.0351],
 'spine.005':[0,1.5254,.009],'spine.006':[.0075,1.5766,.0333],
 shoulder:[.0234,1.4553,.0252],upper_arm:[.1877,1.4268,.0141],
 thigh:[.1138,.949,-.0069],shin:[.1568,.5238,.0265],
 foot:[.1947,.0729,.0067],toe:[.1983,0,.1372]
}
const arms={
 a:{forearm:[.3699,1.2446,.0141],hand:[.5559,1.0586,.0141]},
 t:{forearm:[.4454,1.4268,.0141],hand:[.7085,1.4268,.0141]},
 relaxed:{forearm:[.2413,1.1748,.0141],hand:[.255,.9143,.048]}
}
function smooth(a,b,v){
 const t=Math.min(1,Math.max(0,(v-a)/(b-a)))
 return t*t*(3-2*t)
}

// Use semantic boundaries before distance. The fingers of the relaxed
// preview sit alongside the trousers, and long hair can cover both arms.
function region(node){
 for(let o=node;o;o=o.parent){
  const name=o.name
  if(/^(Beard|Hair|hair:|Mouth|BareMouth|Eye|InnerEyelids|Piercing|Upper lashes|Lower lashes|mustache)/.test(name))return 'head'
  if(/^(Bare)?Head$/.test(name))return 'neck'
  if(/^(Arms|Nails)$/.test(name))return 'arm'
  if(/^(Bracelet|(left|right) (watch|bracelet))$/.test(name))return 'wrist'
  const ring=name.match(/^(left|right) (thumb|index|middle|ring|pinky|little) /)
  if(ring){
   const title=s=>s[0].toUpperCase()+s.slice(1)
   const digit=title(ring[2].replace('little','pinky'))
   // Rings sit on the proximal phalanx. The thumb chain starts one
   // joint earlier, at the metacarpal.
   return {ring:title(ring[1])+'Hand'+digit+(digit==='Thumb'?2:1)}
  }
  if(/^(Shoe_[LR]|Left shoe|Right shoe)$/.test(name))return 'shoe'
  if(/^(Trousers|Waistband)$/.test(name))return 'pants'
  if(/^(Shirt|Torso)/.test(name))return 'shirt'
  if(/^(Jacket|Necklace)/.test(name))return 'top'
 }
 return 'other'
}

function weightField(rig,pose){
 const ids=Object.fromEntries(rig.bones.map((bone,i)=>[bone.name,i]))
 const sides=['Right','Left'].map(prefix=>Object.fromEntries(Object.keys(ids)
  .filter(key=>key.startsWith(prefix)).map(key=>[key.slice(prefix.length),ids[key]])))
 const axis=new Vector3(...arms[pose].forearm).sub(new Vector3(...pivots.upper_arm)).normalize()
 return (geometry,part)=>{
  const {position}=geometry.attributes
  const index=new Uint16Array(position.count*4),weight=new Float32Array(index.length)
  geometry.setAttribute('skinIndex',new BufferAttribute(index,4))
  geometry.setAttribute('skinWeight',new BufferAttribute(weight,4))
  let k=0
  function pair(a,b=a,t=0){
   index[k]=a;weight[k]=1-t
   index[k+1]=b;weight[k+1]=t
  }
  for(let i=0;i<position.count;i++,k+=4){
   const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
   const s=sides[x>0?1:0],ax=Math.abs(x)
   if(part==='head'){pair(ids.Head);continue}
   if(part==='wrist'){pair(s.LowerArm);continue}
   if(part.ring){pair(s.Hand);continue}
   if(part==='shoe'){
    pair(s.Foot,s.LowerLeg,smooth(.116,.245,y))
    continue
   }
   const along=(ax-.1877)*axis.x+(y-1.4268)*axis.y
   const across=-(ax-.1877)*axis.y+(y-1.4268)*axis.x
   // Fade the sleeve into the shoulder cap and preserve the inner armpit.
   let reach=0
   if(part==='arm')reach=1
   else if(part!=='pants'&&part!=='neck'){
    // On the relaxed preview there's a gap of only six millimetres
    // between the shirt trunk and the rolled sleeve at its hem.
    if(pose==='relaxed'){
     const seam=smooth(1.24,1.33,y)
     reach=part==='shirt'?smooth(.154+.007*seam,.157+.031*seam,ax)*smooth(1.20,1.215,y):smooth(.167,.196,ax)
    }else reach=smooth(.155,.224,ax)
    reach*=smooth(.147,.094,Math.hypot(across,z-.0141))
   }
   if(reach>0&&along>.142){
    if(along<.413)pair(s.UpperArm,s.LowerArm,smooth(.203,.312,along))
    else pair(s.LowerArm,s.Hand,smooth(.49,.55,along))
    weight[k]*=reach;weight[k+1]*=reach
    index[k+2]=y<1.065?ids.Hips:y<1.18?ids.Spine:ids.Chest
    weight[k+2]=1-reach
   }else if((part==='pants'||part==='other')&&y<.97){
    if(y<.32)pair(s.Foot,s.LowerLeg,smooth(.10,.21,y))
    else if(y<.676)pair(s.LowerLeg,s.UpperLeg,smooth(.448,.60,y))
    else{
     const outside=smooth(0,.115,ax)
     pair(s.UpperLeg,ids.Hips,smooth(.71+.108*outside,.81+.16*outside,y))
    }
   }else if(y<1.113)pair(ids.Hips,ids.Spine,smooth(.969,1.113,y))
   else if(y<1.269)pair(ids.Spine,ids.Chest,smooth(1.113,1.269,y))
   else if(y>1.512){
    pair(ids.Neck,ids.Head,smooth(1.511,1.567,y+.05*smooth(.019,.072,z)))
   }else{
    const arm=reach*smooth(-.032,.14,along)
    const shoulder=(1-arm)*smooth(.054,.168,ax)*smooth(1.278,1.402,y)
    const neck=(1-arm-shoulder)*smooth(1.441,1.512,y)
    index[k]=ids.Chest;weight[k]=Math.max(0,1-arm-shoulder-neck)
    index[k+1]=ids.Neck;weight[k+1]=neck
    index[k+2]=s.Shoulder;weight[k+2]=shoulder
    index[k+3]=s.UpperArm;weight[k+3]=arm
   }
  }
 }
}

// Copy only portable glTF channels. Keep the live preview's scalp maps,
// hidden layers, shader uniforms and fitted geometry out of the new file.
function surface(node,project){
 const g=new BufferGeometry(),src=node.geometry
 for(const name of ['position','normal','uv','uv1','color']){
  if(src.attributes[name])g.setAttribute(name,src.attributes[name].clone())
 }
 if(node.isSkinnedMesh||src.morphAttributes.position){
  const point=new Vector3(),pos=g.attributes.position
  for(let i=0;i<pos.count;i++){
   node.getVertexPosition(i,point)
   pos.setXYZ(i,point.x,point.y,point.z)
  }
 }
 const {start,count}=src.drawRange
 if(src.index&&Number.isFinite(count))g.setIndex(new BufferAttribute(src.index.array.slice(start,start+count),1))
 else g.setIndex(src.index)
 for(const {start,count,materialIndex} of src.groups)g.addGroup(start,count,materialIndex)
 const copy=source=>{
  const m=source.clone()
  m.wireframe=false
  m.userData={}
  const beard=/^Beard(Undercoat)?$/.test(node.name)
  const dye=beard?facialHairColor(project):/^(hair:|Hair_)/.test(node.name)?parseHairColor(project.hairColor):null
  const colors=g.attributes.color
  if(dye&&colors){
   const tint=new Color(dye)
   m.color.set(0xffffff)
   for(let i=0;i<colors.count;i++){
    const y=.2126*colors.getX(i)+.7152*colors.getY(i)+.0722*colors.getZ(i)
    const f=Math.min(1.7,Math.max(.4,Math.pow(y/(beard ? .13 : .033),.45)))
    colors.setXYZ(i,Math.min(1,tint.r*f),Math.min(1,tint.g*f),Math.min(1,tint.b*f))
   }
  }
  return m
 }
 return {geometry:g,material:Array.isArray(node.material)?node.material.map(copy):copy(node.material)}
}

export function bindStudio(project,models){
 const pose=displayPose(project)
 if(!pose||!models?.getObjectByName('Arms'))throw Error('Wait for the studio character to load before animating.')
 const root=new Group()
 const rig=brandonRig(root,name=>{
  const key=name.replace(/\.[LR]$/,'')
  const p=new Vector3(...(pivots[key]||arms[pose][key]))
  if(name.endsWith('.R'))p.x=-p.x
  return p
 })
 const skin=weightField(rig,pose),settings=sculptFor(project),rings=new Map()
 models.updateWorldMatrix(true,true)
 const invert=models.matrixWorld.clone().invert()
 const add=(node,source,part)=>{
  if(!source)return
  const {geometry,material}=source
  const matrix=new Matrix4().multiplyMatrices(invert,node.matrixWorld)
  geometry.applyMatrix4(matrix)
  if(matrix.determinant()<0){
   // Mirrored fitted shoes need reversed winding after baking the transform.
   const ids=Array.from({length:geometry.index?.count??geometry.attributes.position.count},(_,i)=>geometry.index?.getX(i)??i)
   for(let i=0;i<ids.length;i+=3)[ids[i],ids[i+1]]=[ids[i+1],ids[i]]
   geometry.setIndex(ids)
  }
  if(part==='neck'){
   // The scanned neck includes a skin apron under the shirt. Keep it
   // tucked beneath the armholes when the arms swing down.
   const pos=geometry.attributes.position
   for(let i=0;i<pos.count;i++)pos.setX(i,pos.getX(i)*(1-.39*smooth(1.487,1.335,pos.getY(i))))
  }
  skin(geometry,part)
  const mesh=new SkinnedMesh(geometry,material)
  if(part.ring)rings.set(mesh,part.ring)
  mesh.name='Studio_'+(node.name||root.children.length)
  root.add(mesh)
  mesh.bind(rig,new Matrix4())
 }
 const grooms=new Set()
 models.traverseVisible(node=>{
  if(!node.isMesh||![node.material].flat().some(m=>m.visible))return
  if(node.material.uniforms?.visibleGuides){
   const group=node.parent
   if(!grooms.has(group))add(group,studioFibers(group,settings),'head')
   grooms.add(group)
  }else add(node,surface(node,project),region(node))
 })
 root.updateMatrixWorld(true)
 prepareFingers(root,'studio',undefined,rings)
 return root
}

export async function studioMotion(project,capture,onProgress,signal,models,onBindings){
 signal.throwIfAborted()
 const root=bindStudio(project,models)
 const clip=performanceClip(root,capture,{source:'studio',settings:project,onBindings})
 onProgress?.({progress:.91,status:'Binding character…'})
 await new Promise(resolve=>setTimeout(resolve,0))
 signal.throwIfAborted()
 const data=await new GLTFExporter().parseAsync(root,{binary:true,animations:[clip]})
 signal.throwIfAborted()
 return capture.face?.some(Boolean)?compactFaceTargets(data):data
}
