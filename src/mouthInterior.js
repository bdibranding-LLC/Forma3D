import {BufferAttribute,BufferGeometry,Color,MeshStandardMaterial,SkinnedMesh} from 'three'
import {jawShift,lipLine,mouth} from './mouthMotion.js'

function attach(lips,name,positions,colors,indices,morphs){
 const geometry=new BufferGeometry(),count=positions.length/3
 const head=lips.skeleton.bones.findIndex(b=>b.name==='Head')
 const joints=new Uint16Array(4*count),weights=new Float32Array(4*count)
 for(let i=0;i<count;i++){joints[4*i]=head;weights[4*i]=1}
 geometry.setIndex(indices)
 geometry.setAttribute('position',new BufferAttribute(Float32Array.from(positions),3))
 geometry.setAttribute('color',new BufferAttribute(Float32Array.from(colors),3))
 geometry.setAttribute('skinIndex',new BufferAttribute(joints,4))
 geometry.setAttribute('skinWeight',new BufferAttribute(weights,4))
 geometry.computeVertexNormals()
 geometry.morphTargetsRelative=true
 geometry.morphAttributes.position=morphs
 const material=new MeshStandardMaterial({vertexColors:true,roughness:.68})
 material.name=name==='OralRim'?'Inner lip':'Oral interior'
 const mesh=new SkinnedMesh(geometry,material)
 mesh.name=name
 mesh.position.copy(lips.position)
 mesh.quaternion.copy(lips.quaternion)
 mesh.scale.copy(lips.scale)
 lips.parent.add(mesh)
 mesh.bind(lips.skeleton,lips.bindMatrix)
 return mesh
}

// The generator's lips are two open sheets. Continue their contacting edges
// into the mouth so a turned head doesn't show skin through the lip corners.
// Collect columns by position because compacting a walk reorders vertices.
function innerLip(lips,unit){
 const {attributes:{position:p},morphAttributes:{position:shapes}}=lips.geometry
 const jaw=shapes?.[lips.morphTargetDictionary?.jawOpen]
 if(!jaw)return []
 const columns=new Map()
 for(let i=0;i<p.count;i++){
  const key=Math.round(100*p.getX(i)/unit)
  if(!columns.has(key))columns.set(key,[])
  columns.get(key).push(i)
 }
 const ordered=[...columns.values()].sort((a,b)=>p.getX(a[0])-p.getX(b[0]))
 for(const ids of ordered){
  if(ids.length!==18)return []
  ids.sort((a,b)=>p.getY(a)-p.getY(b)||jaw.getY(a)-jaw.getY(b))
 }
 const row=k=>ordered.map(ids=>ids[k])
 const ring=row(8).concat(row(9).reverse())
 const outer=row(17).concat(row(0).reverse())
 return [lipStrip(lips,unit,p,shapes,ring,1,outer)]
}

// The Studio scan has a single continuous lip surface. Trace its contact
// line and use the same upper/lower movement as the surrounding tissue.
function studioLip(lips,fit,s,sx,sy,sz){
 const {unit,base,mode}=fit
 const p=new BufferAttribute(new Float32Array(122*3),3),shapes=new Map()
 for(let i=0;i<122;i++){
  const x=.8*(i<61?i:121-i)-24,y=lipLine(mode,Math.abs(x)),z=112.3-.014*x*x
  const dx=.00145*s.lipWidth*x
  const inside=y+(i<61?-2.35:2.35)*(1-.88*(x/24)**8)
  p.setXYZ(i,unit*(sx*x+dx),unit*(1610+(inside-1610)*sy+base+.085*s.neckLength+.035*s.lipHeight),
   unit*(12+sz*(z-12)-.007*dx*(2*x+dx)))
  mouth((name,mx,my,mz)=>{
   if(!mx&&!my&&!mz)return
   if(!shapes.has(name)){
    const attr=new BufferAttribute(new Float32Array(122*3),3)
    attr.name=name
    shapes.set(name,attr)
   }
   shapes.get(name).setXYZ(i,unit*sx*mx,unit*sy*my,unit*sz*mz)
  },'Lips',x,y,z,mode,i<61)
 }
 return lipStrip(lips,unit,p,[...shapes.values()],Array.from({length:122},(_,i)=>i),sx+.00145*s.lipWidth)
}

function lipStrip(lips,unit,p,shapes,ring,width=1,outer){
 const n=ring.length,positions=[],colors=[],indices=[],color=new Color(0x6b3030)
 // Curve towards the dental arch, darkening with distance from the lip.
 const rows=[[.03,0,.86],[1.1,2.8,.68],[3.5,5.6,.42],[12,6.8,.22],[22,7,.18]]
 for(const [row,[depth,inset,shade]] of rows.entries()){
  for(const [i,id] of ring.entries()){
   const x=p.getX(id),a=x/(24*unit*width)
   positions.push(x-unit*width*inset*a**3,p.getY(id),p.getZ(id)-unit*depth)
   colors.push(color.r*shade,color.g*shade,color.b*shade)
   const r=row*n+i,t=row*n+(i+1)%n
   if(row)indices.push(r-n,t-n,r,r,t-n,t)
  }
 }
 // Seal the outer edge back into the skin at the far corner in profile.
 if(outer){
  const skin=lips.material.color,offset=positions.length/3
  for(const depth of [0,8]){
   for(const [i,id] of outer.entries()){
    positions.push(p.getX(id),p.getY(id),p.getZ(id)-unit*depth)
    colors.push(skin.r,skin.g,skin.b)
    const r=offset+i,t=offset+(i+1)%n
    if(depth)indices.push(r,t,r+n,r+n,t,t+n)
   }
  }
 }
 const morphs=shapes.map(shape=>{
  const target=new BufferAttribute(new Float32Array(positions.length),3)
  target.name=shape.name
  for(let i=0;i<target.count;i++)target.copyAt(i,shape,(i<rows.length*n?ring:outer)[i%n])
  return target
 })
 return attach(lips,'OralRim',positions,colors,indices,morphs)
}

// One head-bound mesh keeps the bite rigid when the lips smile or purse.
// Coordinates are mm relative to the lip seam and the upper dental arch.
export function addMouthInterior(root,source,fit,settings){
 const studio=source==='studio'
 let lips
 root.traverse(m=>{
  if(!m.isSkinnedMesh||m.geometry.attributes.position.count<100)return
  if(studio?/^Studio_(Bare)?Mouth$/.test(m.name):m.material.name==='Lips')lips=m
 })
 if(!lips||root.getObjectByName('OralInterior'))return []
 if(!lips.skeleton.bones.some(b=>b.name==='Head'))return []
 const {unit,base,seam=studio?1585.95:1592.8}=fit
 const s=settings,scale=s?1+.0008*s.headSize:1
 const sx=s?scale+.001*s.headWidth:1,sy=s?scale+.00085*s.headHeight:1,sz=s?scale+.001*s.headDepth:1
 const height=1610+(seam-1610)*sy+base+(s ? .085*s.neckLength+.035*s.lipHeight : 0)
 const depth=studio?108.3:92.5
 const positions=[],colors=[],jaw=[],indices=[]
 function point(x,y,z,weight,color,shade){
  positions.push(unit*sx*x,unit*(height+sy*y),unit*(12+sz*(depth+z-12)))
  colors.push(color.r*shade,color.g*shade,color.b*shade)
  jaw.push(weight)
 }
 // Horizontal rings, wound bottom to top. The two end caps share the
 // rim normals to round off each biting edge.
 function solid(n,m,draw){
  const start=positions.length/3
  for(let j=0;j<m;j++){
   for(let i=0;i<n;i++){
    const a=2*Math.PI*i/n
    draw(Math.sin(a),Math.cos(a),j)
    const p=start+j*n+i,q=start+j*n+(i+1)%n
    if(j)indices.push(p-n,q-n,p,p,q-n,q)
    if((!j||j===m-1)&&i&&i<n-1){
     if(j)indices.push(start+j*n,q,p)
     else indices.push(start,p,q)
    }
   }
  }
 }
 // Incisors have a broad, gently rounded edge. The narrower side teeth
 // turn away into the cheeks, with a small cusp on each canine.
 const profile=[
  // Height, half-width fraction, front-to-back radius, light
  [0,.72,.39,.61],[.26,.86,.78,.83],[1,.97,1.19,.94],
  [3,1,1.75,.76],[5,.97,2.11,.49],[7,.91,2.22,.26],[9,.69,2.2,.12]
 ]
 for(const lower of [false,true])for(const side of [-1,1]){
  let edge=0
  const widths=lower?[5.8,6.2,6.6,5.4]:[8.3,6.9,6.1,4.5]
  const enamel=new Color(lower?0x997864:0xe0d0b9)
  for(const [i,w] of widths.entries()){
   const center=edge+w/2
   solid(16,profile.length,(u,v,j)=>{
    const [h,r,d,light]=profile[lower?profile.length-1-j:j]
    const x=side*center+(.5*w-.025)*r*Math.sign(u)*Math.abs(u)**.61
    const cusp=i===2 ? .95*Math.abs(u)*(1-h/9) : 0
    const tip=lower ? .9 : -2.65+[0,.65,.32,.94][i]
    const y=tip+(lower?-1:1)*(h+cusp+.48*u*u+.2*u*side)+.08*side
    const z=-.02*x*x-(lower?3.7:0)-d*(1-v)-.22*(h-3)**2/9
    point(x,y,z,lower?1:0,enamel,light*(1-.82*(Math.abs(x)/26)**1.65)*(.8+.2*v))
   })
   edge+=w
  }
 }
 const lining=new Color(0x39141a)
 solid(40,9,(u,v,j)=>{
  const x=28*u,y=3*(j-4)
  point(x,y,12*v-21-Math.max(0,Math.min(1.5,5-j)),1-j/8,lining,.28+.74*u*u+.44*Math.abs(j-4)/4)
 })

 // Grow the tongue from a fixed root behind the incisors. The tip can
 // curl up for speech and flatten to pass through the dental opening.
 const tongue=new Color(0xb1585d),start=jaw.length
 const n=48,m=19
 function target(name){
  const attr=new BufferAttribute(new Float32Array(3*(start+n*m)),3)
  attr.name=name
  return attr
 }
 const out=target('tongueOut'),up=target('tongueUp'),down=target('tongueDown')
 const left=target('tongueLeft'),right=target('tongueRight')
 solid(n,m,(u,v,j)=>{
  const t=Math.PI*(j-(m-1)/2)/m,r=Math.cos(t)
  const x=17*u*r,front=v*r,vertical=Math.sin(t)
  const groove=Math.exp(-((x/3)**2))
  const y=-4+6.5*vertical-.7*groove+2.7*Math.max(0,front)**3
  const i=jaw.length
  point(x,y,7*front-13,.58+.21*front,tongue,Math.max(.08,.39+.68*front))
  const tip=Math.max(0,(front+.55)/1.55)
  const bend=tip*tip*(3-2*tip)
  // Curl the exposed end over the lower lip while holding the part
  // passing between the teeth higher and thinner than the resting tongue.
  const curl=Math.max(0,(front-.45)/.55)**2
  const flat=2.1+3.05*vertical-.45*groove-1.2*curl
  out.setXYZ(i,-.27*x*bend*unit*sx,(flat-y)*Math.min(1,1.7*bend)*unit*sy,26*tip*unit*sz)
  up.setXYZ(i,0,9*bend*tip*unit*sy,1.7*bend*unit*sz)
  down.setXYZ(i,0,-5*bend*unit*sy,-1.5*bend*unit*sz)
  left.setXYZ(i,8*bend*unit*sx,0,0)
  right.setXYZ(i,-8*bend*unit*sx,0,0)
 })
 const open=target('jawOpen'),jawL=target('jawLeft'),jawR=target('jawRight')
 for(const [i,w] of jaw.entries()){
  open.setXYZ(i,0,-21.5*unit*sy*w,-5.8*unit*sz*w)
  jawL.setX(i,jawShift*unit*sx*w)
  jawR.setX(i,-jawShift*unit*sx*w)
 }
 const mesh=attach(lips,'OralInterior',positions,colors,indices,[open,jawL,jawR,out,up,down,left,right])
 return studio?[mesh,studioLip(lips,fit,s,sx,sy,sz)]:[mesh,...innerLip(lips,unit)]
}
