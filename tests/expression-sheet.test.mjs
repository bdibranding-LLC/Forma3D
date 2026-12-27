import assert from 'node:assert/strict'
import test from 'node:test'
import {sheetPoses,sheetLayout,capturePoses,paintSheet,tileSize} from '../src/expressionSheet.js'
import {translator} from '../src/languages.js'
import {portraitWeights} from '../src/portraitExpressions.js'

test('portrait comparison labels and renders the neutral reference and selected expressions at the same scale',()=>{
 const poses=sheetPoses(['smile','blink','blink','unknown'],50)
 const images={},labels=[],frames=[]
 const ctx={drawImage:(...args)=>frames.push(args),fillText:text=>labels.push(text),fillRect(){}}
 const target={getContext:()=>ctx}
 let active='focus'
 capturePoses(poses,(key,amount)=>{active=portraitWeights(key,amount)},key=>{images[key]=active},()=>{active='focus'})
 assert.equal(active,'focus')
 assert.equal(images.blink.eyeBlinkLeft,.5)
 assert.equal(images.smile.mouthSmileLeft,.425)
 assert.deepEqual(images.neutral,portraitWeights('neutral'))
 paintSheet(target,images,poses,translator('en'))
 assert.deepEqual(labels,['Neutral','0%','Smile','50%','Blink','50%'])
 assert.equal(frames.length,3)
 assert.equal(new Set(frames.map(f=>f[2])).size,1)
 for(const [,x,y,w,h] of frames){
  assert.equal(w,tileSize)
  assert.equal(h,tileSize)
  assert.ok(x+w<target.width&&y+h<target.height)
 }
})

test('every expression fits its sheet and a failed readback also restores the original pose',()=>{
 for(let count=1;count<=7;count++){
  const layout=sheetLayout(count)
  for(let i=0;i<count;i++){
   const {x,y}=layout.cell(i)
   assert.ok(x+tileSize<=layout.width&&y+tileSize+68<=layout.height)
  }
 }
 let restored=false
 assert.throws(()=>capturePoses(sheetPoses([],50),()=>{},()=>{throw Error('WebGL lost')},()=>{restored=true}),/WebGL lost/)
 assert.ok(restored)
})
