import {BufferAttribute,Vector3, Matrix3} from 'three'
import {applyIrisColor} from './irisColor.js'
import {offsetAt,sculptFor} from './sculpt.js'
import {proportions,headOffsetAt,proportionAt} from './proportion.js'
import {fitGroom} from './groomProportions.js'
import {lowerOffsetAt,lowerControls} from './lowerFace.js'
import {upperOffsetAt,upperControls} from './upperFace.js'
import {fitEyeCorners} from './eyeCorner.js'

const HEAD=1, EARS=2, LIPS=4, NOSE=8, LOWER=16
const CHEEKS=32, EYES=64, BROWS=128, UPPER=CHEEKS|EYES|BROWS
const controls=[
 [CHEEKS,upperControls.slice(0,2)],
 [EYES,upperControls.slice(2,6)],
 [BROWS,upperControls.slice(6)],
 [HEAD,[...proportions.slice(0,5),'neckLength']],
 [LOWER,lowerControls],
 [EARS,proportions.slice(5)],
 [LIPS,['lipHeight','lipWidth','upperLip']],
 [NOSE,['noseHeight','noseWidth']]
]

// Each geometry owns a sparse list of affected vertices. Always deform from
// the verified positions, never the last slider result.
const surfaces=new WeakMap()
const irises=new WeakMap()
function capture(mesh,parts,attachment){
 const g=mesh.geometry, attr=g.attributes
 const position=attr.position
 const src=attr.scalpPosition??attr.restPosition??position.clone(), n=attr.normal?.clone(), t=attr.tangent?.clone()
 const fibers=!!attachment
 const bounds=fibers?mesh.material.uniforms:null
 const forward=fibers?new Matrix3().setFromMatrix4(attachment):null
 const back=forward?.clone().invert()
 const v=new Vector3(),ids=[],points=[],regions=[]
 for(let i=0;i<src.count;i++){
   v.fromBufferAttribute(src,i)
   if(bounds)v.multiply(bounds.extent.value).add(bounds.lowCorner.value).applyMatrix4(attachment)
   v.multiplyScalar(1000)
   if(v.y<1483.9)continue
   let region=v.y>1500.9?HEAD:0
   if(v.y<1614.1)region|=LOWER
   if(v.y>1579.9&&v.y<1643.1&&v.z>22.9&&Math.abs(v.x)>18.9)region|=CHEEKS
   if(v.y>1617.9&&v.y<1693.1&&v.z>48.9&&Math.abs(v.x)<68.1){
     region|=EYES
     if(v.y>1648)region|=BROWS
   }
   if(Math.abs(v.x)>62.9&&v.y>1579.9&&v.y<1686.1&&v.z>-42.1&&v.z<43.1)region|=EARS
   if(Math.abs(v.x)<37.1&&v.z>87.9&&v.y>1566.9&&v.y<1654.1){
     if(v.y<1601.1)region|=LIPS
     if(v.y>1596.9)region|=NOSE
   }
   if(!(region&parts))continue
   regions.push(region&parts)
   ids.push(i)
   points.push(v.x,v.y,v.z)
 }
 if(fibers&&ids.length){
   // A new lip width can move a moustache tip beyond its old bounds.
   const raw=new Float32Array(src.count*3)
   for(let i=0;i<src.count;i++)v.fromBufferAttribute(src,i).toArray(raw,3*i)
   g.setAttribute('position',new BufferAttribute(raw,3))
 }
 return {src,n,t,ids,points,regions,bounds,forward,back,flow:attr.restFlow??attr.flow?.clone()}
}

function updateMesh(mesh,settings,parts,changes,enabled,attachment=null,quick=false){
 if(!mesh||!(parts&changes))return
 const geo=mesh.geometry
 let ref=surfaces.get(geo)
 if(!ref){
   if(!(parts&enabled))return
   ref=capture(mesh,parts,attachment)
   surfaces.set(geo,ref)
 }
 if(!ref.ids.length)return
 const {src,n,t,ids,points,regions,bounds,back,forward,flow}=ref
 const {position,normal,tangent}=geo.attributes
 const v=new Vector3(),dir=new Vector3(),changed=new Vector3(),normalMatrix=new Matrix3(),jacobian=new Matrix3()
 const d=[],plus=[],minus=[],detail=[]
 const globe=mesh.name==='Eye_L'||mesh.name==='Eye_R'
 function offset(x,y,z,active,out){
   if(active&EARS)proportionAt(x,y,z,settings,out)
   else if(active&HEAD)headOffsetAt(x,y,z,settings,out)
   else out[0]=out[1]=out[2]=0
   if(active&LOWER){
     lowerOffsetAt(x,y,z,settings,detail)
     for(let i=0;i<3;i++)out[i]+=detail[i]
   }
   if(active&UPPER){
     upperOffsetAt(x,y,z,settings,detail,!(parts&EYES),globe)
     for(let i=0;i<3;i++)out[i]+=detail[i]
   }
   if(active&(LIPS|NOSE)){
     offsetAt(x,y,z,settings,!(active&NOSE),detail)
     for(let i=0;i<3;i++)out[i]+=detail[i]
   }
 }
 for(let j=0;j<ids.length;j++){
   if(!(regions[j]&changes))continue
   const active=regions[j]&enabled
   const i=ids[j],u=3*j,x=points[u],y=points[u+1],z=points[u+2]
   v.fromBufferAttribute(src,i)
   offset(x,y,z,active,d)
   changed.fromArray(d).multiplyScalar(.001)
   if(bounds)changed.applyMatrix3(back).divide(bounds.extent.value)
   v.add(changed)
   position.setXYZ(i,v.x,v.y,v.z)
   if(!active){
     if(n)normal.copyAt(i,n,i)
     if(t)tangent.copyAt(i,t,i)
     if(flow)geo.attributes.flow.copyAt(i,flow,i)
     continue
   }
   if(flow){
     // Transport the strand tangent in the same frame as its centre.
     dir.fromBufferAttribute(flow,i).applyMatrix3(forward)
     offset(x+.01*dir.x,y+.01*dir.y,z+.01*dir.z,active,plus)
     changed.fromArray(plus).sub(v.fromArray(d)).multiplyScalar(100)
     dir.add(changed).applyMatrix3(back).normalize()
     geo.attributes.flow.setXYZ(i,dir.x,dir.y,dir.z)
     continue
   }
   // Six more evaluations per vertex: left for the pass after a drag settles.
   if(!n||quick)continue
   for(let c=0;c<3;c++){
     const a=c===0?.01:0,b=c===1?.01:0,e=c===2?.01:0
     offset(x+a,y+b,z+e,active,plus)
     offset(x-a,y-b,z-e,active,minus)
     for(let r=0;r<3;r++)jacobian.elements[c*3+r]=(r===c?1:0)+(plus[r]-minus[r])*50
   }
   normalMatrix.copy(jacobian).invert().transpose()
   v.fromBufferAttribute(n,i).applyMatrix3(normalMatrix).normalize()
   normal.setXYZ(i,v.x,v.y,v.z)
   if(t){
     v.fromBufferAttribute(t,i).applyMatrix3(jacobian).normalize()
     tangent.setXYZ(i,v.x,v.y,v.z)
   }
 }
 for(const attr of [position,normal,tangent,geo.attributes.flow])if(attr)attr.needsUpdate=true
}
// A quick pass moves vertices but leaves surface normals for the next full
// pass, which a caller must run once entry.sculptPending is set.
export function applySculpt(entry,project,quick=false){
 if(!entry?.group)return false
 const group=entry.group, settings=sculptFor(project)
 fitEyeCorners(group.getObjectByName('InnerEyelids'))
 const iris=settings.eyeColor
 let changed=false
 if(irises.get(group)!==iris){
   applyIrisColor(group,iris)
   irises.set(group,iris)
   changed=true
 }
 let changes=0,enabled=0
 for(const [part,fields] of controls){
   if(fields.some(field=>settings[field]))enabled|=part
   if(fields.some(field=>settings[field]!==entry.lastSculpt?.[field]))changes|=part
 }
 const freshBeard=entry.sculptHair!==entry.fibers
 // A new beard layer needs its own normals at once.
 if(freshBeard)quick=false
 if(!quick)changes|=entry.sculptPending||0
 if(changes || freshBeard){
   for(const name of ['Head','BareHead'])
     updateMesh(group.getObjectByName(name),settings,HEAD|EARS|LIPS|NOSE|LOWER|UPPER,changes,enabled,null,quick)
   for(const name of ['Mouth','BareMouth'])
     updateMesh(group.getObjectByName(name),settings,HEAD|LIPS|LOWER,changes,enabled,null,quick)
   updateMesh(group.getObjectByName('Beard'),settings,HEAD|LIPS|LOWER|CHEEKS,changes,enabled,null,quick)
   updateMesh(group.getObjectByName('BeardUndercoat'),settings,HEAD|LOWER|CHEEKS,changes,enabled,null,quick)
   for(const name of ['InnerEyelids','Eye_L','Eye_R','Eyelids'])
     updateMesh(group.getObjectByName(name),settings,HEAD|UPPER,changes,enabled,null,quick)
   if(entry.fibers){
     fitGroom(entry.fibers,group.userData.attachment,settings)
     for(const m of entry.fibers.children)
       updateMesh(m,settings,LIPS|LOWER|CHEEKS,freshBeard?LIPS|LOWER|CHEEKS:changes,enabled,group.userData.attachment,quick)
   }
   entry.sculptPending=quick?(entry.sculptPending||0)|changes:0
   entry.lastSculpt=settings
   entry.sculptHair=entry.fibers
   changed=true
 }
 return changed
}
