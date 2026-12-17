import {Float32BufferAttribute,Vector3} from 'three'

// Only the recessed lining moves. The nasal tip is the tear duct. The
// remainder bridges a small gap behind the lower lid and the sclera.
// Work in neutral mm before sculpting. Match worker/eye_corner.py.
const fitted=new WeakSet()
function smooth(a,b,v){
 const t=Math.min(1,Math.max(0,(v-a)/(b-a)))
 return t*t*(3-2*t)
}

export function fitEyeCorners(mesh){
 const g=mesh?.geometry
 if(!g?.index || fitted.has(g))return
 const p=g.attributes.position,colors=new Float32BufferAttribute(new Float32Array(3*p.count),3)
 const sclera=mesh.parent?.getObjectByName('Eye_L')?.material?.map
 const uv=new Float32BufferAttribute(new Float32Array(2*p.count),2)
 for(let i=0;i<p.count;i++){
   const x=Math.abs(p.getX(i))*1000
   const u=(x-20.85)/4.55
   const y=p.getY(i)*1000,v=(y-1648.6)/10
   const z=p.getZ(i)
   const front=Math.min(1,Math.max(0,(z*1000-89)/4.5))
   // Keep a narrow shoulder only behind the lower-lid notch. Moving the
   // whole surface forward here would cover the exposed white of the eye.
   const lower=smooth(1649.6,1643,y)*Math.exp(-(((x-22.9)/2.8)**2))
   const tuck=1-.35*smooth(20.7,22.2,x)*Math.exp(-(((y-1649.6)/3.1)**2))
   const upper=smooth(1649,1656,y)*Math.exp(-(((x-21)/2.6)**2))
   if(front)p.setZ(i,z+front*(.00295*tuck*Math.exp(-u*u-v*v)+.00195*lower+.00058*upper))
   const w=smooth(14.5,20.5,x)
   if(sclera){
     // Reflect only the white margin of the source map into the seam.
     // UVs stay outside the tinted iris, even with wide eye settings.
     uv.setXY(i,Math.min(.185,.08+Math.abs(x-20.6)*.04),Math.min(.77,Math.max(.23,.5-(y-1650)/24)))
     colors.setXYZ(i,.71+.29*w,.36+.64*w,.33+.67*w)
   }else colors.setXYZ(i,.33+.135*w,.135+.246*w,.122+.225*w)
 }
 p.needsUpdate=true
 if(sclera){
   g.setAttribute('uv',uv)
   mesh.material.map=sclera
 }
 g.setAttribute('color',colors)
 g.computeVertexNormals()
 // Align highlights with the adjoining eyeball instead of lighting the
 // overlapping portion of the lining as a separate flat pink triangle.
 const n=g.attributes.normal,dir=new Vector3(),normal=new Vector3()
 for(let i=0;i<p.count;i++){
   dir.fromBufferAttribute(p,i).multiplyScalar(1000)
   const w=smooth(92,95,dir.z)
   if(!w)continue
   const side=Math.sign(dir.x)
   dir.set(dir.x-side*30.91,dir.y-(side<0?1649.98:1650.15),dir.z-88.07).normalize()
   normal.fromBufferAttribute(n,i).lerp(dir,w).normalize()
   n.setXYZ(i,normal.x,normal.y,normal.z)
 }
 n.needsUpdate=true
 g.computeBoundingBox()
 g.computeBoundingSphere()
 mesh.material.color.setRGB(1,1,1)
 mesh.material.vertexColors=true
 mesh.material.roughness=.34
 mesh.material.needsUpdate=true
 fitted.add(g)
}
