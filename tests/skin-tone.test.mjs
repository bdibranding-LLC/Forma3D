import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Mesh,BufferGeometry,Float32BufferAttribute,Uint8BufferAttribute,MeshStandardMaterial} from 'three'
import {skinPalette,skinName,applySkinTone} from '../src/skinTone.js'
import {faceSettings,sculptFor,validSculpt} from '../src/sculpt.js'
import {character,initialView} from '../src/model.js'
import {makeVersion,restoreVersion,activeProject,editProject,travel} from '../src/versions.js'

test('skin tones round-trip through saved versions, export settings and undo',()=>{
 const p=character('Skin test','brandon',true)
 assert.equal(sculptFor(p).skinTone,null)
 assert.equal(skinName(null),'Original')
 assert.equal(skinName('#ab4532'),'Custom')
 for(const [label,skinTone] of skinPalette){
  assert.equal(skinName(skinTone.toUpperCase()),label)
  assert.ok(validSculpt({skinTone}))
 }
 for(const skinTone of [42,'#123','red','#acdd0020',[]])assert.equal(validSculpt({skinTone}),false)
 assert.ok(validSculpt({skinTone:null}))
 const input={sculpt:{skinTone:'#975C42',browArch:33,eyeColor:'#cc4488'}}
 const first=editProject({projects:[p],current:p.id},p.id,input,100)
 const saved=activeProject(first)
 assert.equal(initialView(saved),'3D model')
 assert.equal(faceSettings(saved).sculpt.skinTone,'#975c42')
 const restored=restoreVersion(first,makeVersion(p,'Original'),makeVersion(saved,'Before restore'))
 assert.equal(sculptFor(activeProject(restored)).skinTone,null)
 assert.deepEqual(faceSettings(activeProject(travel(restored))),faceSettings(saved))
 assert.deepEqual(faceSettings({...saved,source:'import'}),{})
})

test('skin recolors both heads and exposed limbs from neutral, protects lips, preserves maps and resets exactly',()=>{
 const group=new Group()
 const uncolored=['Eye_R','Eye_L','Mouth','InnerEyelids','Shirt','Nails','Beard','Hair_2','Bracelet']
 const body=['Eyelids','Arms','Torso'],heads=['Head','BareHead']
 const byName=name=>group.getObjectByName(name)
 const original={}
 for(const name of [...heads,...body,...uncolored]){
  const geometry=new BufferGeometry()
  if(heads.includes(name)){
   // Cheek and lower lip. The edited positions should not drive the mask.
   geometry.setAttribute('scalpPosition',new Float32BufferAttribute([.04,1.62,.09, 0,1.585,.106],3))
   geometry.setAttribute('position',new Float32BufferAttribute([0,0,0, 0,0,0],3))
   original[name]=new Uint8BufferAttribute([255,243,235,255,255,243,235,127],4,true)
   geometry.setAttribute('color',original[name])
  }
  const node=new Mesh(geometry,new MeshStandardMaterial())
  node.name=name
  group.add(node)
 }
 assert.equal(applySkinTone(group,null),false)
 assert.equal(applySkinTone(group,'#975c42'),true)
 assert.equal(applySkinTone(group,'#975C42'),false)
 const arm=byName('Arms').material.color.clone()
 assert.ok(arm.r<.6&&arm.b>0)
 for(const name of body)assert.ok(byName(name).material.color.equals(arm))
 for(const name of uncolored)assert.equal(byName(name).material.color.getHex(),0xffffff)
 for(const name of heads){
  const color=byName(name).geometry.attributes.color
  assert.ok(Math.abs(color.getX(0)-arm.r)<1e-6)
  assert.ok(color.getX(1)>color.getX(0))
  assert.ok(Math.abs(color.getW(1)-127/255)<1e-6)
 }
 const first=byName('Head').geometry.attributes.color.array.slice()
 applySkinTone(group,'#f8dfd0')
 assert.ok(byName('Head').geometry.attributes.color.getX(0)>1)
 applySkinTone(group,'#975c42')
 assert.deepEqual(byName('Head').geometry.attributes.color.array,first)
 applySkinTone(group,null)
 for(const name of heads)assert.equal(byName(name).geometry.attributes.color,original[name])
 for(const name of body)assert.equal(byName(name).material.color.getHex(),0xffffff)
})
