import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {copyScene,parseOnce,sharedModel,sharedTexture} from '../src/sharedModel.js'
import {disposeModel} from '../src/sceneObjects.js'

function source(){
 const image={closed:0,close(){this.closed++}}
 const map=new T.Texture(image),skin=new T.MeshStandardMaterial({name:'Skin',map})
 const geometry=new T.BoxGeometry()
 const bone=new T.Bone(),head=new T.SkinnedMesh(geometry,skin)
 head.name='Head';head.add(bone);head.bind(new T.Skeleton([bone]))
 const second=new T.Mesh(geometry,[skin,new T.MeshStandardMaterial({name:'Lip'})])
 second.name='Second'
 const scene=new T.Group().add(head,second),bare=new T.Group()
 scene.userData={pose:'a',hairMatrix:[1,2,3]}
 bare.name='BareLip'
 return {scene,scenes:[scene,bare],animations:[new T.AnimationClip('walk',1,[])],parser:{associations:new Map()},image,map,geometry,skin}
}

test('characters loading the same bytes parse once and each gets its own editable copy',async()=>{
 const bytes=new ArrayBuffer(8),model=source()
 let parses=0
 const parse=async()=>{parses++;return model}
 const [a,b]=await Promise.all([sharedModel(bytes,parse),sharedModel(bytes,parse)])
 const c=await sharedModel(bytes,parse)
 assert.equal(parses,1)
 assert.equal((await sharedModel(new ArrayBuffer(8),parse)).scene!==a.scene,true)
 assert.equal(parses,2,'different bytes are a different model')
 for(const copy of [a,b,c]){
  assert.notEqual(copy.scene,model.scene)
  assert.equal(copy.scenes[1].name,'BareLip')
  assert.equal(copy.animations,model.animations)
  assert.deepEqual(copy.scene.userData,{pose:'a',hairMatrix:[1,2,3]})
  const head=copy.scene.getObjectByName('Head'),second=copy.scene.getObjectByName('Second')
  assert.notEqual(head.geometry,model.geometry)
  assert.equal(head.geometry,second.geometry,'meshes that shared a geometry still share one')
  assert.notEqual(head.material,model.skin)
  assert.equal(head.material,second.material[0])
  assert.equal(head.material.map,model.map,'decoded textures are shared')
  assert.notEqual(head.skeleton.bones[0],model.scene.getObjectByName('Head').skeleton.bones[0])
  assert.equal(head.skeleton.bones[0].parent,head)
 }
 // Sculpting or recolouring one character leaves the others and the source alone.
 a.scene.getObjectByName('Head').geometry.attributes.position.setX(0,99)
 a.scene.getObjectByName('Head').material.color.set('#ff0000')
 assert.notEqual(b.scene.getObjectByName('Head').geometry.attributes.position.getX(0),99)
 assert.notEqual(model.geometry.attributes.position.getX(0),99)
 assert.notEqual(b.scene.getObjectByName('Head').material.color.getHexString(),'ff0000')
})

test('removing one character never closes an image the others still draw',async()=>{
 const bytes=new ArrayBuffer(8),model=source()
 const a=await sharedModel(bytes,async()=>model),b=await sharedModel(bytes,async()=>model)
 assert.equal(sharedTexture(model.map),true)
 let disposed=0
 model.map.addEventListener('dispose',()=>disposed++)
 disposeModel(a.scene)
 assert.equal(model.image.closed,0)
 assert.equal(disposed,1,'its graphics memory is still released')
 assert.equal(b.scene.getObjectByName('Head').material.map.image,model.image)
 // A model that is not shared keeps closing its images.
 const alone=source()
 disposeModel(alone.scene)
 assert.equal(alone.image.closed,1)
 assert.equal(sharedTexture(alone.map),false)
})

test('a failed parse is not remembered',async()=>{
 const bytes=new ArrayBuffer(8)
 let attempts=0
 const parse=async()=>{if(!attempts++)throw Error('Bad file');return source()}
 await assert.rejects(parseOnce(bytes,parse),/Bad file/)
 assert.ok((await parseOnce(bytes,parse)).scene)
 assert.equal(attempts,2)
 assert.ok(copyScene(new T.Group()).isGroup)
})
