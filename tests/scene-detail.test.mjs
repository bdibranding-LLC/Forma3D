import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {HEAVY,LEVELS,levelFor,lighten,pixelSize,triangleCount} from '../src/lightGeometry.js'
import {sceneBatches} from '../src/sceneBatches.js'
import {createSceneObjectPool} from '../src/sceneObjects.js'

const dense=()=>new THREE.SphereGeometry(1,400,200) // 159,200 triangles

test('a dense mesh shrinks to a fraction and keeps its shape, normals and texture coordinates',()=>{
 const full=dense(),light=lighten(full,64)
 assert.ok(triangleCount(light)<triangleCount(full)/5,triangleCount(light)+' triangles')
 assert.ok(triangleCount(light)>2000,'still a sphere, not a handful of triangles')
 assert.deepEqual(Object.keys(light.attributes).sort(),['normal','position','uv'])
 const p=light.attributes.position,n=light.attributes.normal,uv=light.attributes.uv
 let worst=0
 for(let i=0;i<p.count;i++){
  const r=Math.hypot(p.getX(i),p.getY(i),p.getZ(i))
  worst=Math.max(worst,Math.abs(r-1))
  assert.ok(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<1e-4,'unit normal')
  assert.ok(uv.getX(i)>=-.01&&uv.getX(i)<=1.01&&uv.getY(i)>=0&&uv.getY(i)<=1,'texture coordinates stay in the range the sphere uses')
 }
 assert.ok(worst<2/64,'no vertex moves more than one cell: '+worst)
 const index=light.index
 for(let i=0;i<index.count;i+=3){
  const [a,b,c]=[index.getX(i),index.getX(i+1),index.getX(i+2)]
  assert.ok(a!==b&&b!==c&&a!==c&&Math.max(a,b,c)<p.count)
 }
 assert.ok(Math.abs(light.boundingSphere.radius-1)<.05)
 assert.equal(full.attributes.position.count,80601,'the original is untouched')
})

test('texture coordinates come from a real vertex, never an average across a seam',()=>{
 // Two coincident squares that use opposite ends of the texture.
 const g=new THREE.BufferGeometry(),n=120,pos=[],uv=[],idx=[]
 for(const base of [0,.9])for(let y=0;y<=n;y++)for(let x=0;x<=n;x++){pos.push(x/n,y/n,0);uv.push(base+x/n*.1,y/n)}
 for(const offset of [0,(n+1)**2])for(let y=0;y<n;y++)for(let x=0;x<n;x++){const a=offset+y*(n+1)+x,b=a+n+1;idx.push(a,a+1,b,a+1,b+1,b)}
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx)
 const light=lighten(g,16)
 for(let i=0;i<light.attributes.uv.count;i++){
  const u=light.attributes.uv.getX(i)
  assert.ok(u<=.1001||u>=.8999,'u '+u+' lies in one of the two texture regions')
 }
})

test('meshes that cannot be lightened safely, or would not shrink, are left alone',()=>{
 assert.equal(lighten(new THREE.BoxGeometry(),64),null,'six groups')
 const morph=dense();morph.morphAttributes.position=[morph.attributes.position.clone()]
 assert.equal(lighten(morph,64),null)
 const ranged=dense();ranged.setDrawRange(0,300)
 assert.equal(lighten(ranged,64),null)
 assert.equal(lighten(new THREE.SphereGeometry(1,16,8),64),null,'already coarser than the grid')
 assert.equal(lighten(new THREE.BufferGeometry(),64),null)
 const flat=new THREE.BufferGeometry();flat.setAttribute('position',new THREE.Float32BufferAttribute(new Array(9).fill(0),3))
 assert.equal(lighten(flat,64),null)
 const soup=dense().toNonIndexed()
 assert.ok(triangleCount(lighten(soup,64))<triangleCount(soup)/5,'a mesh without an index works too')
})

test('the level follows the size on screen and does not flicker at a boundary',()=>{
 const camera=new THREE.PerspectiveCamera(30,1,.1,100)
 const near=pixelSize(1,5,camera,1000),far=pixelSize(1,50,camera,1000)
 assert.ok(Math.abs(far*10-near)<1e-6&&Math.abs(near-2/5/Math.tan(Math.PI/12)*500)<1e-9)
 assert.equal(pixelSize(1,.5,camera,1000),Infinity,'the camera is inside the model')
 assert.equal(pixelSize(1,5,new THREE.OrthographicCamera(),1000),Infinity)
 assert.deepEqual([1000,400,200,100].map(size=>levelFor(size)),[0,0,1,2])
 const [mid,coarse]=LEVELS.map(level=>level.below)
 assert.equal(levelFor(mid*.95,0),0,'a full-detail mesh waits until it is clearly smaller')
 assert.equal(levelFor(mid*.95,1),1,'and a lightened one waits until it is clearly larger')
 assert.equal(levelFor(mid*1.15,1),0)
 assert.equal(levelFor(coarse*1.05,2),2)
 assert.equal(levelFor(coarse*1.15,2),1)
})

// Props in a row leading away from the camera, loaded through the scene's own pool.
async function crowd(t,count,sources){
 const scene=new THREE.Scene(),entries=new Map(),batches=sceneBatches(scene)
 const pools=sources.map(geometry=>createSceneObjectPool(async()=>new THREE.Group().add(new THREE.Mesh(geometry,new THREE.MeshStandardMaterial()))))
 for(let i=0;i<count;i++){
  const {ready,release}=pools[i%pools.length]('prop.glb',new AbortController().signal)
  const model=await ready,root=new THREE.Group().add(model)
  root.position.z=-i*10
  scene.add(root)
  entries.set(i,{root,mesh:model.children[0],item:{project:{source:'import',mode:'object',files:[{enabled:true}]}},assembly:{loaded:()=>true},dispose(){release(model)}})
 }
 const camera=new THREE.PerspectiveCamera(30,1,.1,1000)
 camera.position.set(0,0,6);camera.updateMatrixWorld()
 batches.invalidate()
 t.after(()=>{batches.dispose();for(const entry of entries.values())entry.dispose()})
 return {scene,entries,batches,camera,render(view){
  const seen=[]
  batches.render(entries,()=>scene.traverseVisible(m=>{if(m.isMesh)seen.push(m)}),view)
  return seen
 }}
}
const total=meshes=>meshes.reduce((sum,m)=>sum+triangleCount(m.geometry)*(m.isInstancedMesh?m.count:1),0)

test('copies of one dense prop are drawn at full detail up close and lighter far away',async t=>{
 const geometry=dense(),{render,camera,batches,entries}=await crowd(t,12,[geometry])
 const full=render(),fullTotal=total(full)
 assert.equal(full.length,1)
 assert.deepEqual([full[0].count,full[0].geometry],[12,geometry],'no view means full detail, as a final render needs')
 const view={camera,height:1000}
 const mixed=render(view)
 assert.equal(mixed.reduce((sum,m)=>sum+m.count,0),12,'every placement is drawn exactly once')
 // This sphere is too coarse for the middle level to help, so those copies stay full.
 assert.equal(mixed.find(m=>m.geometry===geometry).count,3,'the three nearest keep every triangle')
 assert.ok(mixed.length===2&&total(mixed)<fullTotal/2,total(mixed)+' of '+fullTotal)
 assert.deepEqual(batches.detail.light,9)
 assert.equal(batches.detail.saved,fullTotal-total(mixed))
 // Each instance sits where its placement is.
 const placed=new Set([...entries.values()].map(e=>e.root.position.z)),matrix=new THREE.Matrix4(),at=new THREE.Vector3()
 for(const m of mixed)for(let i=0;i<m.count;i++){m.getMatrixAt(i,matrix);assert.ok(placed.delete(at.setFromMatrixPosition(matrix).z))}
 assert.equal(placed.size,0)
 // Moving the camera to the far end swaps which copies are light.
 camera.position.set(0,0,-116);camera.updateMatrixWorld()
 const turned=render(view)
 const near=turned.find(m=>m.geometry===geometry)
 const kept=[]
 for(let i=0;i<near.count;i++){near.getMatrixAt(i,matrix);kept.push(at.setFromMatrixPosition(matrix).z)}
 assert.deepEqual(kept.sort((a,b)=>a-b),[-110,-100,-90])
 assert.equal(render().length,1,'and a final render goes back to one full-detail batch')
 for(const entry of entries.values())assert.equal(entry.mesh.visible,true,'originals stay available for picking')
})

test('a lone dense prop borrows a lighter mesh only while the frame is drawn',async t=>{
 const geometry=dense(),{render,camera,entries,batches}=await crowd(t,1,[geometry])
 const {mesh}=entries.get(0)
 camera.position.set(0,0,60);camera.updateMatrixWorld()
 const seen=render({camera,height:1000})
 assert.equal(seen.length,1)
 assert.equal(mesh.geometry,geometry,'restored after the frame')
 assert.equal(batches.detail.light,1)
 let during
 batches.render(entries,()=>{during=mesh.geometry},{camera,height:1000})
 assert.ok(during!==geometry&&triangleCount(during)<triangleCount(geometry)/5)
 assert.throws(()=>batches.render(entries,()=>{throw Error('lost context')},{camera,height:1000}),/lost context/)
 assert.equal(mesh.geometry,geometry,'restored even when drawing fails')
 batches.render(entries,()=>{during=mesh.geometry})
 assert.equal(during,geometry)
})

test('light props are never replaced, and lighter copies are released with their mesh',async t=>{
 const small=new THREE.SphereGeometry(1,60,40)
 assert.ok(triangleCount(small)<HEAVY)
 const {render,camera,batches}=await crowd(t,6,[small])
 camera.position.set(0,0,500);camera.updateMatrixWorld()
 const seen=render({camera,height:1000})
 assert.deepEqual([seen.length,seen[0].geometry,batches.detail.light],[1,small,0])
 const geometry=dense(),far=await crowd(t,3,[geometry])
 far.camera.position.set(0,0,400);far.camera.updateMatrixWorld()
 const copies=new Set(far.render({camera:far.camera,height:1000}).map(m=>m.geometry))
 copies.delete(geometry)
 assert.equal(copies.size,1)
 let released=0
 for(const copy of copies)copy.addEventListener('dispose',()=>released++)
 geometry.dispose()
 assert.equal(released,1)
})

test('a hard edge keeps both of its normals in the lighter copy',()=>{
 // A dense flat top with a dense side wall below one edge, as on a bevelled board.
 const n=150,pos=[],nor=[],idx=[]
 const grid=(place,normal)=>{const base=pos.length/3
  for(let y=0;y<=n;y++)for(let x=0;x<=n;x++){pos.push(...place(x/n,y/n));nor.push(...normal)}
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){const a=base+y*(n+1)+x,b=a+n+1;idx.push(a,a+1,b,a+1,b+1,b)}}
 grid((u,v)=>[u,0,v],[0,1,0])
 grid((u,v)=>[u,-v*.2,0],[0,0,-1])
 const g=new THREE.BufferGeometry()
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setIndex(idx)
 const light=lighten(g,32),normals=light.attributes.normal,seen=new Set()
 for(let i=0;i<normals.count;i++)seen.add([normals.getX(i),normals.getY(i),normals.getZ(i)].map(v=>Math.round(v*1000)/1000).join())
 assert.deepEqual([...seen].sort(),['0,0,-1','0,1,0'],'no blended normal along the edge')
 // The two faces still meet: edge vertices of both share positions.
 const at=new Map(),p=light.attributes.position
 for(let i=0;i<p.count;i++){const key=[p.getX(i),p.getY(i),p.getZ(i)].join();at.set(key,(at.get(key)??0)+1)}
 assert.ok([...at.values()].some(count=>count===2),'the edge is shared by position')
})
