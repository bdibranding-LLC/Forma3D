import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Raycaster,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {environmentDefaults,normalizeEnvironment} from '../src/environmentSettings.js'
import {createEnvironment} from '../src/environmentGeometry.js'
import {environmentGLB} from '../src/environmentExport.js'

const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-5,actual+' != '+expected)
const cast=(root,x,y,z,dx=0,dy=-1,dz=0)=>{
  root.updateMatrixWorld(true)
  return new Raycaster(new Vector3(x,y,z),new Vector3(dx,dy,dz)).intersectObject(root)
}

test('environment recipes bound dimensions and costs and discard unexpected keys',()=>{
  assert.deepEqual(normalizeEnvironment(),environmentDefaults.room)
  assert.deepEqual(normalizeEnvironment({kind:'unknown',seed:5,width:Infinity,height:1,
    wallColor:'#abcdef',window:false,door:'false',trimColor:'lime'}),
    {...environmentDefaults.room,height:2.4,wallColor:'#ABCDEF',window:false})
  assert.deepEqual(normalizeEnvironment({kind:'terrain',depth:500,width:-20,seed:2.7,
    trees:1e8,relief:NaN,rocks:false}),
    {...environmentDefaults.terrain,depth:80,width:10,seed:3,trees:120,rocks:false})
})

test('room dimensions are exact, the openings are real, and the planks form one level floor',()=>{
  for(const settings of [{},{width:3,depth:3,height:2.4},{width:16,depth:16,height:6}]){
    const {width,depth,height}=normalizeEnvironment(settings)
    const room=createEnvironment(settings)
    const box=new Box3().setFromObject(room)
    close(box.max.x-box.min.x,width)
    close(box.max.z-box.min.z,depth)
    close(box.max.y,height)
    const doorZ=depth/2-.38*(depth-.15)
    assert.equal(cast(room,0,1,doorZ,-1,0,0).length,0)
    assert(cast(room,0,1,0,0,0,-1).some(hit=>hit.object.material.transparent))
    for(let i=0;i<27;i++){
      const x=width*(i/26-.5)*.72,z=depth*(Math.sin(i)*.32)
      const hit=cast(room,x,2,z)[0]
      assert.equal(hit.object.userData.ground,true)
      close(hit.point.y,0)
    }
    const closed=createEnvironment({...settings,door:false,window:false})
    assert(cast(closed,0,1,doorZ,-1,0,0).length>0)
    assert(!cast(closed,0,1,0,0,0,-1)[0].object.material.transparent)
  }
})

test('door leaf and hardware swing inwards on one jamb without blocking the open doorway',()=>{
  assert(!createEnvironment({door:true}).getObjectByName('Door'))
  assert(!createEnvironment({door:false,doorLeaf:true}).getObjectByName('Door'))
  for(const [width,depth,height] of [[3,3,2.4],[6,5,3],[16,16,6]]){
    const recipe={width,depth,height,door:true,doorLeaf:true}
    const doorZ=depth/2-.38*(depth-.15)
    const hinge=new Vector3(-width/2+.15+.041,0,doorZ+.487)
    for(const [doorAngle,angle] of [[-10,0],[3,3],[45,45],[100,90]]){
      const room=createEnvironment({...recipe,doorAngle})
      const door=room.getObjectByName('Door')
      assert.equal(door.parent.name,'Side wall')
      assert.deepEqual(door.children.map(child=>child.name),['Door leaf','Door hardware'])
      close(door.getWorldPosition(new Vector3()).distanceTo(hinge),0)
      close(door.rotation.y,-angle*Math.PI/180)
      const box=new Box3().setFromObject(room,true)
      close(box.max.x-box.min.x,width)
      close(box.max.z-box.min.z,depth)
      // The trailing latch corner comes closest to the jamb at about 3°.
      // Anything inside the wall depth must fit within the clear opening.
      const point=new Vector3()
      for(const part of door.children){
        const positions=part.geometry.attributes.position
        for(let i=0;i<positions.count;i++){
          point.fromBufferAttribute(positions,i).applyMatrix4(part.matrixWorld)
          if(point.x<-width/2+.15+.036)assert(Math.abs(point.z-doorZ)<.487)
        }
      }
      const across=cast(room,0,1,doorZ,-1,0,0)
      if(angle===0){
        assert.equal(across[0].object.name,'Door leaf')
        // Both handles project beyond the panel faces and face outwards.
        for(const [x,dx] of [[0,-1],[-width/2-1,1]]){
          const handle=cast(room,x,1.01,doorZ-.35,dx,0,0)[0]
          assert.equal(handle.object.name,'Door hardware')
          close(handle.point.x,-width/2+.15+.014-dx*.092)
        }
      }
      if(angle===90){
        assert.equal(across.length,0)
        const along=cast(room,hinge.x+.48,1,doorZ,0,0,1)
        assert.equal(along[0].object.name,'Door leaf')
        assert.equal(cast(room,hinge.x+.48,1,doorZ)[0].object.userData.ground,true)
      }
    }
  }
})

test('room and terrain meshes identify their roles independently of their materials',()=>{
  const roles={
    Foundation:'Floor','Oak planks':'Floor',Plaster:'Walls',Millwork:'Walls','Window glass':'Window',
    'Door leaf':'Door','Door hardware':'Door',Meadow:'Ground','Soil strata':'Ground',
    Bark:'Trees',Firs:'Trees',Granite:'Rocks','Meadow grasses':'Grass'
  }
  const seen=new Set()
  for(const recipe of [{doorLeaf:true},{kind:'terrain'}]){
    createEnvironment(recipe).traverse(node=>{
      if(!node.isMesh)return
      seen.add(node.name)
      assert.equal(node.userData.role,roles[node.name])
    })
  }
  assert.deepEqual(seen,new Set(Object.keys(roles)))
})

test('a seed reproduces the terrain, while trees, rocks and tint can change independently',()=>{
  const settings={kind:'terrain',seed:358}
  const land=createEnvironment(settings), copy=createEnvironment(settings)
  const floor=g=>g.getObjectByProperty('name','Meadow').geometry.attributes
  for(const node of land.children){
    const replica=copy.getObjectByName(node.name)
    assert.deepEqual(replica.geometry.attributes.position.array,node.geometry.attributes.position.array)
    assert.deepEqual(replica.geometry.attributes.color.array,node.geometry.attributes.color.array)
  }
  assert.notDeepEqual(floor(land).position.array,floor(createEnvironment({...settings,seed:19})).position.array)
  const bare=createEnvironment({...settings,trees:0,rocks:false,groundColor:'#AD804F'})
  assert.deepEqual(floor(bare).position.array,floor(land).position.array)
  assert.notDeepEqual(floor(bare).color.array,floor(land).color.array)
  assert(!bare.getObjectByName('Bark'))
  assert(!bare.getObjectByName('Firs'))
  assert(!bare.getObjectByName('Granite'))
})

test('terrain stays within its footprint and leaves a level center even at high relief',()=>{
  for(const [width,depth,relief] of [[80,10,8],[10,10,0],[24,24,2.4],[10,80,8]]){
    const terrain=createEnvironment({kind:'terrain',width,depth,relief,trees:120})
    const box=new Box3().setFromObject(terrain)
    close(box.max.x-box.min.x,width)
    close(box.max.z-box.min.z,depth)
    for(const [x,z] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]]){
      const hit=cast(terrain,x,30,z)[0]
      assert.equal(hit.object.userData.ground,true)
      close(hit.point.y,0)
      close(hit.face.normal.y,1)
    }
  }
})

test('extreme settings produce finite unit normals and a bounded set of indexed meshes',()=>{
  for(const params of [{width:16,depth:16,height:6,doorLeaf:true,doorAngle:90},
    {kind:'terrain',width:80,depth:80,relief:8,trees:120,seed:9999},
    {kind:'terrain',width:10,depth:10,relief:8,trees:120,seed:1}]){
    let count=0, triangles=0, floors=0
    createEnvironment(params).traverse(mesh=>{
      if(!mesh.isMesh)return
      count++
      if(mesh.userData.ground)floors++
      const {position,normal,color}=mesh.geometry.attributes
      const indices=mesh.geometry.index.array
      assert.equal(normal.count,position.count)
      assert.equal(color.count,position.count)
      assert(position.array.every(Number.isFinite))
      assert(color.array.every(c=>Number.isFinite(c)&&c>=0&&c<=1))
      assert(indices.every(i=>i<position.count))
      for(let i=0;i<normal.count;i++)close(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i)),1)
      assert.equal(mesh.receiveShadow,true)
      assert.equal(mesh.castShadow,!mesh.material.transparent)
      triangles+=indices.length/3
    })
    assert.equal(floors,1)
    assert(count<=10)
    assert(triangles<45000)
  }
})

test('the self-contained binary export reopens with vertex colors and a pickable floor',async t=>{
  const original=globalThis.FileReader
  if(!original){
    globalThis.FileReader=class{
      async readAsArrayBuffer(blob){
        this.result=await blob.arrayBuffer()
        this.onloadend?.()
      }
    }
    t.after(()=>{delete globalThis.FileReader})
  }
  for(const settings of Object.values(environmentDefaults)){
    const bytes=await environmentGLB(settings)
    assert(bytes.length<2*1024**2)
    const {scene}=await new GLTFLoader().parseAsync(bytes.buffer,'')
    const hit=cast(scene,0,5,0)[0]
    assert.equal(hit.object.userData.ground,true)
    assert(hit.object.material.vertexColors)
    close(hit.point.y,0)
  }
})
