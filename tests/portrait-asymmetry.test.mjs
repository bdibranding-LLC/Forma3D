import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyModel} from '../src/bodyModel.js'
import {bodyChoices} from '../src/bodyOptions.js'
import {localEyes} from '../src/eyeMotion.js'
import {columns} from '../src/skinMaps.js'

const position=(model,name)=>model.getObjectByName(name).geometry.attributes.position
const portrait={detail:'portrait',hair:'bald'}

test('Portrait asymmetry is subtle, varies per preset and preserves lip contact',()=>{
 const profiles=new Set()
 for(const head of Object.keys(bodyChoices.head)){
  const model=bodyModel({...portrait,head,height:1.78})
  const face=position(model,'Head sculpt')
  // Compare mirrored columns near the nasal tip, cheekbone and orbital ridge.
  const delta=(row,col)=>1000*(face.getZ(row*columns+col)-face.getZ((row+1)*columns-col))
  const nose=delta(89,6),cheek=delta(105,43),brow=delta(140,34)
  profiles.add([nose,cheek,brow].map(Math.sign).join())
  for(const offset of [nose,cheek,brow])assert.ok(Math.abs(offset)>.4&&Math.abs(offset)<3.5,head)
  const chin=1000*face.getX(0)
  assert.ok(Math.abs(chin)>.5&&Math.abs(chin)<2)
  const upper=position(model,'Upper lip'),lower=position(model,'Lower lip')
  const corners=1000*(upper.getY(60)-upper.getY(0))
  assert.ok(Math.abs(corners)>.5&&Math.abs(corners)<1.1)
  assert.ok(Math.abs(corners-model.getObjectByName('Upper lip').material.userData.formaLipTilt)<.001)
  for(let i=0;i<=60;i++){
   for(let j=0;j<3;j++)assert.equal(upper.getComponent(i,j),lower.getComponent(i,j))
  }
  for(const side of ['Left','Right']){
   const hairs=position(model,side+' brow')
   // The shared Brow material includes lashes. Even the lower eyebrow
   // must remain out of the lash band when the eyelid rolls forward.
   for(let i=0;i<3850;i++){
    const x=hairs.getX(i)*1000,y=hairs.getY(i)*1000
    localEyes(key=>assert.ok(!key.startsWith('eyeBlink')),'Brows',x,y,true,'cornea-v3')
   }
  }
 }
 assert.equal(profiles.size,Object.keys(bodyChoices.head).length)
})

test('the same face retains its proportions through height, build and palette changes',()=>{
 const original=bodyModel({...portrait,height:1.5})
 const resized=bodyModel({...portrait,height:2.1,build:1.2,skin:'#5c382b',eyes:'#5a809a'})
 for(const name of ['Head sculpt','Left ear','Right brow','Left upper eyelid','Upper lip','Lower lip']){
  const a=position(original,name).array,b=position(resized,name).array
  assert.equal(a.length,b.length)
  for(let i=0;i<a.length;i++)if(Math.abs(a[i]/1.5-b[i]/2.1)>1e-6)assert.fail(name+' changed at '+i)
 }
 for(const detail of ['game','detailed']){
  const model=bodyModel({detail,hair:'bald'})
  const p=position(model,'Upper lip')
  assert.equal(p.getY(0),p.getY(60))
  assert.equal(model.getObjectByName('Upper lip').material.userData.formaLipTilt,undefined)
 }
})
