import test from 'node:test'
import assert from 'node:assert/strict'
import {createSampler,matchMaterial,materialKind,pbrKinds,validTile} from '../src/pbrLibrary.js'

function tile(name='Oak planks') {
  return {
    kind:'wood', name, scale:2, size:2,
    color:new Uint8Array([0,0,0, 255,255,255, 255,0,0, 0,255,0]),
    normal:new Uint8Array([128,128,255, 128,255,255, 255,128,255, 128,128,255]),
    roughness:new Uint8Array([0,255,128,64]),
    ao:new Uint8Array([255,64,128,96])
  }
}

function read(sampler,u,v,edge=0,crevice=0,wear=0) {
  const vector = new Float64Array(8)
  assert.equal(sampler.sample(vector,u,v,edge,crevice,wear),vector)
  assert(vector.every(Number.isFinite))
  assert(Math.abs(Math.hypot(...vector.slice(3,6))-1) < 1e-6)
  assert(vector[5] > 0 && vector[6] >= 0 && vector[6] <= 1 && vector[7] >= 0 && vector[7] <= 1)
  return vector
}

test('slot names match complete words and leave specialist or unknown materials alone',()=>{
  for (const [kind, names] of Object.entries({
    wood:['Oak planks','DoorLeaf','M_Millwork.002','Bark'], plaster:['Plaster'],
    metal:['Door hardware','Leather_Zipper','Denim buckle'], concrete:['Foundation'],
    grass:['Meadow','Meadow grasses','Firs'], rock:['Granite'], soil:['Soil strata'],
    skin:['Forma3D_head_01','Skin'], denim:['Blue jeans'], cloth:['Jersey','Ribbed_edges'],
    leather:['Leather jacket']
  })) for (const name of names) assert.equal(materialKind(name),kind,name)
  for (const name of ['Window glass','Head_Iris','Left lid margins','Skin_Eye','Skin_Brows',
    'Skin_Lips','Hair metal','Tongue','Surface','RockingChair','Material.003','',undefined])
    assert.equal(createSampler(name,[tile()]),null)
})

test('ignore malformed scans and prioritise the matching slot within its material kind',()=>{
  const exact = tile(), first = tile('Walnut')
  assert.equal(validTile(exact),true)
  const invalid = [{name:' '},{kind:'silk'},{size:3},{scale:NaN},{scale:0},
    {color:new Uint8Array(16)},{normal:new Uint16Array(12)},{ao:new Uint8Array(12)},
    {roughness:new Uint8Array(3)}].map(diff=>({...exact,...diff}))
  assert(!invalid.some(validTile))
  assert.equal(matchMaterial('Oak_planks.001',[...invalid,first,exact]),exact)
  assert.equal(matchMaterial('Door leaf',[first,exact]),first)
  assert.equal(matchMaterial('Plaster',[first,exact]),null)
  assert.equal(matchMaterial('Oak planks',[{...exact,kind:'skin'}]),null)
  assert.equal(createSampler('Oak planks',invalid).tile,null)
})

test('bilinear samples use linear colour, signed unit normals, independent roughness and AO',()=>{
  const scan=tile(), snapshot=structuredClone(scan)
  const sampler=createSampler('Oak planks',[scan])
  assert.equal(sampler.tile,scan)
  const left=read(sampler,.5,.5), right=read(sampler,1.5,.5)
  assert.deepEqual([...left],[0,0,0,0,0,1,0,1])
  assert(right[4]>0 && right[3]===0)
  assert.equal(right[6],1)
  assert.equal(right[7],64/255)
  assert(read(sampler,.5,1.5)[3]>0)
  const middle=read(sampler,1,.5)
  assert.equal(middle[0],right[0]/2)
  assert.equal(middle[6],.5)
  assert.deepEqual(read(sampler,-.5,-1.5),right)
  assert.deepEqual(read(sampler,2,.5),middle)
  assert.deepEqual(scan,snapshot)
})

test('a flat colour-only scan preserves tint and has a neutral normal',()=>{
  const simple={kind:'wood',name:'Beech',scale:1,size:1,color:new Uint8ClampedArray([120,120,120])}
  const sampler=createSampler('Millwork',[simple])
  const v=read(sampler,-.125,.25)
  assert(Math.abs(v[0]-1)<1e-6)
  assert.deepEqual([...v.slice(3)],[0,0,1,sampler.roughness,1])
})

test('uncoloured models can take the natural scan colour in linear light',()=>{
  const scan={kind:'metal',name:'Bronze',scale:.5,size:1,color:new Uint8Array([255,128,0])}
  const sampler=createSampler('Hardware',[scan],{rawAlbedo:true})
  const result=read(sampler,.25,.25)
  assert.equal(result[0],1)
  assert(Math.abs(result[1]-.21586)<.00001)
  assert.equal(result[2],0)
})

test('generated finishes repeat deterministically, while worn corners react to geometry',()=>{
  for(const kind of pbrKinds) {
    const sampler=createSampler(kind)
    const at=(x,y)=>read(sampler,x*sampler.scale,y*sampler.scale)
    const a=at(.25,.75)
    assert.deepEqual(at(-.75,.75),a)
    assert.notDeepEqual(at(.79,.28),a)
    assert.equal(sampler.tile,null)
  }
  const metal=createSampler('Door hardware')
  assert.equal(metal.metallic,1)
  const base=read(metal,.2,.3,0,0,1)
  const edge=read(metal,.2,.3,1,0,1)
  const recess=read(metal,.2,.3,0,1,1)
  assert(edge[0]>base[0] && edge[6]<base[6])
  assert(recess[0]<base[0] && recess[6]>base[6] && recess[7]<base[7])
  assert.deepEqual(read(metal,.2,.3,1,0,0),read(metal,.2,.3))
  const skin=createSampler('Skin')
  assert.deepEqual(read(skin,.2,.3,1,0,1),read(skin,.2,.3))
})
