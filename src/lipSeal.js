import {Vector3} from 'three'
import {beardGuideCount} from './beardStyles.js'

// Brandon v48 in the centred preview frame (mm). Apply once on the loaded
// working copy before sculpt captures the resting geometry. See lip_seal.py.
function smooth(a,b,v){
 const t=Math.max(0,Math.min(1,(v-a)/(b-a)))
 return t*t*(3-2*t)
}
function recess(x,y,z,root=false){
 if(Math.abs(x)>=39||y<=1557||y>=1587||z<91)return 0
 // Tuck the upper edge of the coarse beard just inside the lower lip.
 // Its centre tapers upwards into the small tuft below the lip.
 const weight=smooth(1557,1566,y)*smooth(1579,1575,y)*smooth(31,24,Math.abs(x))
 // The smooth lower roll sits slightly behind the old whisker scan.
 // Tuck only the solid backing down. Leave the attached strands unchanged.
 const clearance=root?0:1.65*smooth(1560,1569,y)
 const limit=109.5+4.3*smooth(1564,1574,y)-.013*x*x-2*smooth(11,18,Math.abs(x))-clearance
 const center=weight*Math.max(0,z-limit+(root ? .5 : 0))
 if(root)return center
 // The last tips of the solid cheek scan used to sit under the raised
 // mustache. Keep them behind the cheek even at maximum mouth width.
 const edge=smooth(21,28,Math.abs(x))*smooth(39,34,Math.abs(x))*smooth(1566,1574,y)*smooth(1587,1582,y)
 return Math.max(center,edge*Math.max(0,z-(103.6-.515*(Math.abs(x)-24))))
}

const fitted=new WeakSet()
export function fitLipSeal(group){
 for(const name of ['Mouth','Beard']){
  const g=group.getObjectByName(name)?.geometry
  if(!g||fitted.has(g))continue
  const p=g.attributes.position
  for(let i=0;i<p.count;i++){
   const x=p.getX(i)*1000,y=p.getY(i)*1000,z=p.getZ(i)*1000
   // The shaved preset already has a recessed lining. The original
   // mustache lining still follows the outside of the scanned whiskers.
   const inset=name==='Mouth' ? .94*Math.max(0,z-109.6+.0175*x*x) : recess(x,y,z)
   if(inset)p.setZ(i,(z-inset)*.001)
  }
  p.needsUpdate=true
  fitted.add(g)
 }
}

// Full beard guides have eight samples, with duplicated ribbon edges.
// Seat only the under-lip roots and ease back to their unmodified tips.
export function fitLipFibers(groom,attachment){
 if(fitted.has(groom))return
 if(groom.userData.points!==8*groom.userData.strands)return
 const chinCount=beardGuideCount('full',groom.userData.strands,false)
 const inverse=attachment.clone().invert()
 const points=Array.from({length:8},()=>new Vector3()),dir=new Vector3()
 for(const mesh of groom.children){
  const {position,flow,restFlow,strandArc}=mesh.geometry.attributes
  const {lowCorner:{value:low},extent:{value:size}}=mesh.material.uniforms
  for(let i=0;i<position.count;i+=16){
   // The final guides belong to the independent mustache and its ends.
   if(strandArc.getX(i)>=chinCount)break
   const root=points[0].fromBufferAttribute(position,i).multiply(size).add(low).applyMatrix4(attachment).multiplyScalar(1000)
   const offset=recess(root.x,root.y,root.z,true)
   if(!offset)continue
   for(let j=0;j<8;j++){
    const p=points[j].fromBufferAttribute(position,i+2*j).multiply(size).add(low).applyMatrix4(attachment)
    p.z-=offset*.001*smooth(1,0,j/7)
    p.applyMatrix4(inverse)
    if(j===7)continue
    dir.copy(p).sub(low).divide(size).clampScalar(0,1)
    for(const k of [i+2*j,i+2*j+1])position.setXYZ(k,dir.x,dir.y,dir.z)
   }
   for(let j=0;j<8;j++){
    dir.subVectors(points[Math.min(7,j+1)],points[Math.max(0,j-1)]).normalize()
    for(const k of [i+2*j,i+2*j+1]){
     flow.setXYZ(k,dir.x,dir.y,dir.z)
     restFlow.setXYZ(k,dir.x,dir.y,dir.z)
    }
   }
  }
  position.needsUpdate=flow.needsUpdate=restFlow.needsUpdate=true
 }
 fitted.add(groom)
}
