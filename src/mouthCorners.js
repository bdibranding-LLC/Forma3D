import {BufferAttribute,Vector3} from 'three'
import {beardGuideCount} from './beardStyles.js'

function ramp(a,b,v){
 const t=Math.max(0,Math.min(1,(v-a)/(b-a)))
 return t*t*(3-2*t)
}

// Centered v48 rest pose, mm. Fade the old scanned whisker ledge into the
// clean cheek only where the mustache turns down. See worker/mouth_corners.py.
export function cornerWeight(x,y,z){
 const side=Math.abs(x)
 return ramp(12,21,side)*ramp(36,31,side)*ramp(91,98,z)*ramp(1567,1575,y)*ramp(1600,1593,y)
}

// A smooth fit to the clean cheek at the corner, measured across both sides.
// Bury the root slightly, let the hairs bow outward, then lay the tips back
// into the beard. Individual guides retain their direction, color and taper.
export function cornerDepth(x,y,z,t,matched,variation,stubble=false){
 const w=cornerWeight(x,y,z)
 if(!w)return z
 const side=Math.abs(x)
 const pad=ramp(1576,1585,y)*ramp(1599,1590,y)
 const cheek=105.2-.515*(side-24)+pad*(.57+.12*Math.max(0,24-side))
 const shape=matched?1.35*ramp(27,18,side)*ramp(1573,1579,y)*ramp(1598,1590,y):0
 const lift=stubble?1.1*t:1.55*t+(1.4+1.4*variation)*Math.sin(Math.PI*t)
 return z+w*(cheek+shape-.48+lift-z)
}

const fitted=new WeakSet()
export function fitCornerFibers(groom,attachment,style,matched){
 if(fitted.has(groom)||groom.userData.points!==groom.userData.strands*8)return
 const first=style==='mustache'?0:beardGuideCount(style,groom.userData.strands,false)
 const inverse=attachment.clone().invert()
 const points=Array.from({length:8},()=>new Vector3()),v=new Vector3()
 const smoothed=points.map(()=>new Vector3())
 for(const mesh of groom.children){
   const {flow,restFlow,strandArc}=mesh.geometry.attributes
   let {position}=mesh.geometry.attributes
   // The standalone mustache has especially tight packed bounds. Its
   // roots on the newly exposed skin can be behind the old bounding box.
   if(style==='mustache'){
     const array=Float32Array.from(position.array,value=>value/65535)
     position=new BufferAttribute(array,3)
     mesh.geometry.setAttribute('position',position)
     mesh.geometry.setAttribute('restPosition',position)
     mesh.geometry.boundingBox.expandByScalar(.008)
     mesh.geometry.boundingBox.getBoundingSphere(mesh.geometry.boundingSphere)
   }
   const {lowCorner:{value:low},extent:{value:size}}=mesh.material.uniforms
   for(let i=0;i<position.count;i+=16){
     if(strandArc.getX(i)<first)continue
     let changed=false
     for(let j=0;j<8;j++){
       const p=points[j].fromBufferAttribute(position,i+j*2).multiply(size).add(low).applyMatrix4(attachment)
       const variation=Math.abs(points[0].x*1000)%1
       const depth=cornerDepth(p.x*1000,p.y*1000,p.z*1000,j/7,matched,variation,style==='stubble')
       if(Math.abs(depth-p.z*1000)>1e-7){
         p.z=depth*.001
         changed=true
       }
     }
     if(!changed)continue
     // Ease the hard turns from the original eight samples, especially
     // where the widened lip preset meets the stationary beard.
     for(let pass=0;pass<3;pass++){
       for(let j=1;j<7;j++){
         const p=points[j]
         const amount=cornerWeight(p.x*1000,p.y*1000,p.z*1000)
         smoothed[j].addVectors(points[j-1],points[j+1]).multiplyScalar(.5).lerp(p,1-.58*amount)
       }
       for(let j=1;j<7;j++)points[j].copy(smoothed[j])
     }
     for(const p of points)p.applyMatrix4(inverse)
     for(let j=0;j<8;j++){
       v.copy(points[j]).sub(low).divide(size)
       const a=i+2*j
       for(const k of [a,a+1])position.setXYZ(k,v.x,v.y,v.z)
       v.subVectors(points[Math.min(7,j+1)],points[Math.max(0,j-1)]).normalize()
       for(const k of [a,a+1]){
         flow.setXYZ(k,v.x,v.y,v.z)
         restFlow.setXYZ(k,v.x,v.y,v.z)
       }
     }
   }
   position.needsUpdate=flow.needsUpdate=restFlow.needsUpdate=true
 }
 fitted.add(groom)
}
