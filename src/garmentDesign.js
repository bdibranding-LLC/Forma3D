import {Box3,Float32BufferAttribute,Group,Matrix3,Matrix4,Mesh,MeshStandardMaterial,Ray,Vector3} from 'three'
import {designRecord,layerChoices} from './garmentOptions.js'

const designs=new WeakMap(),finishes=new WeakMap()
const vector=()=>new Vector3()
const materials=mesh=>Array.isArray(mesh.material)?mesh.material:[mesh.material]
function finish(m,design){
 if(!finishes.has(m))finishes.set(m,{roughness:m.roughness,metalness:m.metalness,shininess:m.shininess})
 const source=finishes.get(m)
 if(m.isMeshStandardMaterial){
  m.roughness=design?.roughness??source.roughness
  m.metalness=design?0:source.metalness
 }else if(m.isMeshPhongMaterial)m.shininess=design?Math.max(1,2/(design.roughness**2)-2):source.shininess
}

// Keep the flat original or current pose as the reference. displayGarment
// increments the position version when it supplies new pose coordinates.
// All shells share the same anchor so zippers and trim stay attached.
export function applyGarmentDesign(group,part){
 const prior=designs.get(group)
 if(!part.design&&!prior)return
 const design=part.design&&designRecord(part.design)
 const signature=JSON.stringify(design)
 const updated=prior?.pieces.some(p=>p.pos.version!==p.version)
 if(prior&&signature===prior.signature&&!updated)return
 const pieces=[],bounds=new Box3(),point=vector()
 group.updateWorldMatrix(true,true)
 const inverse=group.matrixWorld.clone().invert()
 const used=new Set()
 group.traverseVisible(mesh=>{
  if(!mesh.isMesh)return
  for(const m of materials(mesh))finish(m,design)
  // Sharing a GLB primitive at two transforms must not compound its fit.
  if(used.has(mesh.geometry.attributes.position))mesh.geometry=mesh.geometry.clone()
  const g=mesh.geometry,pos=g.attributes.position
  used.add(pos)
  const previous=prior?.pieces.find(p=>p.pos===pos)
  const fresh=!previous||pos.version!==previous.version
  const base=fresh?pos.clone():previous.base
  const normals=fresh?g.attributes.normal?.clone():previous.normals
  const transform=new Matrix4().multiplyMatrices(inverse,mesh.matrixWorld)
  for(let i=0;i<pos.count;i++)bounds.expandByPoint(point.fromBufferAttribute(base,i).applyMatrix4(transform))
  pieces.push({g,pos,base,normals,transform})
 })
 const center=bounds.getCenter(vector()),anchor=bounds.max.y
 const width=design?design.fit+layerChoices[design.layer][1]:1
 for(const p of pieces){
  const {g,pos,base,normals,transform}=p
  const back=transform.clone().invert()
  for(let i=0;i<pos.count;i++){
   point.fromBufferAttribute(base,i)
   if(design){
    point.applyMatrix4(transform)
    point.x=center.x+(point.x-center.x)*width
    point.z=center.z+(point.z-center.z)*width
    point.y=anchor+(point.y-anchor)*design.length
    point.applyMatrix4(back)
   }
   pos.setXYZ(i,point.x,point.y,point.z)
  }
  pos.needsUpdate=true
  p.version=pos.version
  if(normals){
   const normal=g.attributes.normal
   for(let i=0;i<normal.count;i++)normal.setXYZ(i,normals.getX(i),normals.getY(i),normals.getZ(i))
   if(design){
    // Preserve authored hard edges and smooth normals across UV seams.
    const matrix=back.multiply(new Matrix4().makeScale(width,design.length,width)).multiply(transform)
    const correction=new Matrix3().getNormalMatrix(matrix)
    for(let i=0;i<normal.count;i++){
     point.fromBufferAttribute(normals,i).applyNormalMatrix(correction)
     normal.setXYZ(i,point.x,point.y,point.z)
    }
   }
   normal.needsUpdate=true
  }else g.computeVertexNormals()
  g.computeBoundingBox();g.computeBoundingSphere()
 }
 if(design)designs.set(group,{pieces,signature})
 else designs.delete(group)
}

// Material groups may represent independently hidden shirt and jacket layers.
function faces(mesh){
 const g=mesh.geometry,index=g.index
 const ranges=Array.isArray(mesh.material)?g.groups.filter(r=>mesh.material[r.materialIndex]?.visible):
  mesh.material.visible?[{start:0,count:index?.count??g.attributes.position.count,materialIndex:0}]:[]
 return {ranges,index}
}
function visibleMeshes(root){
 root.updateWorldMatrix(true,true)
 const result=[]
 root.traverseVisible(mesh=>{
  if(!mesh.isMesh)return
  const {ranges,index}=faces(mesh)
  if(!ranges.length)return
  result.push({mesh,index,ranges})
 })
 return result
}

// Calculate in scene coordinates, after imported skeletons/morphs, the
// selected studio pose and all user transforms. Only visible faces count.
function triangles(list,visit){
 const p=vector(),a=vector(),b=vector(),c=vector()
 for(const {mesh,index,ranges} of list){
  const count=mesh.geometry.attributes.position.count,xyz=new Float32Array(count*3)
  for(let i=0;i<count;i++)mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld).toArray(xyz,i*3)
  for(const {start,count} of ranges)for(let i=start;i<start+count;i+=3){
   a.fromArray(xyz,3*(index?index.getX(i):i))
   b.fromArray(xyz,3*(index?index.getX(i+1):i+1))
   c.fromArray(xyz,3*(index?index.getX(i+2):i+2))
   visit(a,b,c)
  }
 }
}

export function checkGarmentClipping(garment,others){
 const list=visibleMeshes(garment)
 const total=list.reduce((n,m)=>n+m.ranges.reduce((s,r)=>s+r.count/3,0),0)
 const stride=Math.max(1,Math.ceil(total/4096))
 const bounds=new Box3(),cells=new Map(),samples=[]
 let i=0
 triangles(list,(a,b,c)=>{
  if(i++%stride)return
  const p=a.clone().add(b).add(c).multiplyScalar(1/3)
  bounds.expandByPoint(p)
  samples.push({p,depths:[]})
 })
 const size=bounds.getSize(vector()),N=96,eps=Math.max(1e-7,size.length()*1e-5)
 const col=x=>Math.min(N-1,Math.max(0,Math.floor(N*(x-bounds.min.x)/Math.max(size.x,eps))))
 const row=y=>Math.min(N-1,Math.max(0,Math.floor(N*(y-bounds.min.y)/Math.max(size.y,eps))))
 for(const sample of samples){
  const k=col(sample.p.x)+N*row(sample.p.y)
  if(!cells.has(k))cells.set(k,[])
  cells.get(k).push(sample)
 }
 const ray=new Ray(vector(),new Vector3(0,0,1)),hit=vector()
 let targets=0
 // Cast through all sample centers in parallel. A projected grid avoids
 // testing every garment point against every body triangle.
 for(const other of others){
  const meshes=visibleMeshes(other)
  if(!meshes.length||!samples.length)continue
  targets++
  triangles(meshes,(a,b,c)=>{
   const left=Math.min(a.x,b.x,c.x),right=Math.max(a.x,b.x,c.x)
   const low=Math.min(a.y,b.y,c.y),high=Math.max(a.y,b.y,c.y)
   if(left>bounds.max.x||right<bounds.min.x||low>bounds.max.y||high<bounds.min.y)return
   const x0=col(left),x1=col(right),y0=row(low),y1=row(high)
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const bin=cells.get(x+N*y)
    if(!bin)continue
    for(const sample of bin){
     const {p}=sample
     if(sample.inside||p.x<left||p.x>right||p.y<low||p.y>high)continue
     ray.origin.set(p.x,p.y,Math.min(a.z,b.z,c.z)-1)
     if(ray.intersectTriangle(a,b,c,false,hit))sample.depths.push(hit.z)
    }
   }
  })
  for(const sample of samples){
   if(sample.inside)continue
   const {p,depths}=sample
   let below=0,above=0,last=-Infinity
   for(const z of depths.sort((a,b)=>a-b)){
    if(z-last<eps)continue
    if(z<p.z-eps)below++
    if(z>p.z+eps)above++
    last=z
   }
   sample.inside=!!(below%2&&above%2)
   depths.length=0
  }
 }
 const areas=new Set()
 let intersections=0
 for(const {inside,p} of samples)if(inside){
  const y=(p.y-bounds.min.y)/Math.max(eps,size.y)
  areas.add(y<1/3?'Lower':y>2/3?'Upper':'Middle')
  intersections++
 }
 return {sampled:samples.length,intersections,areas:[...areas],targets}
}

export async function garmentGLB(group){
 const root=new Group()
 const inverse=group.parent?.matrixWorld.clone().invert()??new Matrix4()
 for(const {mesh,ranges,index} of visibleMeshes(group)){
  if(mesh.isInstancedMesh)throw Error('Flatten garment instances before exporting.')
  const geometry=mesh.geometry.clone()
  const pos=geometry.attributes.position,point=vector()
  const xyz=new Float32BufferAttribute(pos.count*3,3)
  const transform=inverse.clone().multiply(mesh.matrixWorld)
  for(let i=0;i<pos.count;i++)mesh.getVertexPosition(i,point).applyMatrix4(transform).toArray(xyz.array,i*3)
  geometry.setAttribute('position',xyz)
  geometry.morphAttributes={}
  for(const key of ['skinIndex','skinWeight','tangent'])geometry.deleteAttribute(key)
  const ids=[],mats=[]
  geometry.clearGroups()
  const mirrored=transform.determinant()<0
  for(const {start,count,materialIndex} of ranges){
   const source=materials(mesh)[materialIndex],m=source.isMeshStandardMaterial?source.clone():
    new MeshStandardMaterial({color:source.color,map:source.map??null,metalness:0,side:source.side,
     roughness:Math.min(1,Math.sqrt(2/((source.shininess??1)+2))),vertexColors:source.vertexColors,
     transparent:source.transparent,opacity:source.opacity})
   m.wireframe=false
   m.userData={}
   geometry.addGroup(ids.length,count,mats.length)
   mats.push(m)
   for(let i=start;i<start+count;i+=3){
    const a=index?index.getX(i):i,b=index?index.getX(i+1):i+1,c=index?index.getX(i+2):i+2
    ids.push(a,mirrored?c:b,mirrored?b:c)
   }
  }
  geometry.setIndex(ids)
  geometry.computeVertexNormals()
  const copy=new Mesh(geometry,mats.length===1?mats[0]:mats)
  copy.name=mesh.name||'Garment'
  root.add(copy)
 }
 if(!root.children.length)throw Error('Show a garment layer before exporting.')
 const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js')
 try{return await new GLTFExporter().parseAsync(root,{binary:true})}
 finally{for(const mesh of root.children){mesh.geometry.dispose();for(const m of materials(mesh))m.dispose()}}
}
