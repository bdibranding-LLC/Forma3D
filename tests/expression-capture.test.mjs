import test from 'node:test'
import assert from 'node:assert/strict'
import {expressionSample} from '../src/expressionCapture.js'
import {finishDetails} from '../src/detailCapture.js'
import {lipAperture} from '../src/mouthMotion.js'

function sample(scores,{width=640,height=480,size=60,gap=.003,left=.35,right=.35}={}){
 const points=[]
 const at=(id,x,y)=>{points[id]={x:.5+size*x/width,y:.5+size*y/height}}
 at(61,-.5,0);at(291,.5,0);at(13,0,0);at(14,0,-gap)
 at(33,-1,1);at(133,-.4,1);at(159,-.7,1);at(145,-.7,1-.6*right)
 at(263,1,1);at(362,.4,1);at(386,.7,1);at(374,.7,1-.6*left)
 return expressionSample(scores,points,{width,height})
}

test('eyelid spacing confirms single-frame winks without closing the other eye or doubling squint',()=>{
 const face=sample({eyeBlinkLeft:.46,eyeBlinkRight:.1,eyeSquintLeft:.8,eyeWideLeft:.3},{left:.06})
 const neutral=sample({})
 const {face:take}=finishDetails([{face:neutral},{face},{face:neutral}],{face:true})
 assert.equal(take[1].eyeBlinkLeft,1)
 assert.equal(take[1].eyeBlinkRight,0)
 assert.equal(take[1].eyeSquintLeft+take[1].eyeWideLeft,0)
 assert.equal(sample({eyeBlinkLeft:.035},{left:.055}).eyeBlinkLeft,0)
})

test('a closed smile lifts the cheeks without showing teeth, and preserves side differences',()=>{
 const face=sample({mouthSmileLeft:.58,mouthSmileRight:.27,mouthUpperUpLeft:.22,mouthFrownLeft:.09})
 assert.ok(face.mouthSmileLeft>face.mouthSmileRight)
 assert.ok(face.cheekSquintLeft>face.cheekSquintRight)
 assert.ok(face.eyeSquintLeft>0)
 assert.equal(face.mouthFrownLeft,0)
 assert.equal(lipAperture(face),0)
})

test('lip separation drives prompt speech in landscape and portrait and weakens noise on small faces',()=>{
 const first=sample({jawOpen:.04},{gap:.16})
 const portrait=sample({jawOpen:.04},{gap:.16,width:480,height:640})
 assert.ok(first.jawOpen>.2)
 assert.ok(Math.abs(first.jawOpen-portrait.jawOpen)<1e-6)
 const open=sample({jawOpen:.4,mouthSmileLeft:.5},{gap:.34})
 assert.ok(open.jawOpen>.6&&open.jawOpen<.8)
 assert.ok(open.mouthUpperUpLeft>.3)
 assert.equal(lipAperture(open),1)
 const distant=sample({mouthPucker:.72,eyeSquintLeft:.4,browOuterUpLeft:.2},{size:11})
 assert.ok(Math.max(distant.mouthPucker,distant.eyeSquintLeft,distant.browOuterUpLeft)<.05)
 assert.ok(sample({mouthPucker:.72}).mouthPucker>.5)
})
