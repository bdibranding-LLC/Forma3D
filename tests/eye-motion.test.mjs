import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyModel} from '../src/bodyModel.js'
import {localEyes,studioEyes} from '../src/eyeMotion.js'

function sample(apply,part,x,y,z){
 const deltas={}
 apply((name,...values)=>{deltas[name]=values},part,x,y,z)
 return deltas
}

test('local blinks meet along the lash line without flattening either lid sheet',()=>{
 const body=bodyModel()
 for(const side of ['Left','Right']){
  const opposite=side==='Left'?'Right':'Left'
  const sheet=name=>{
   const p=body.getObjectByName(side+' '+name+' eyelid').geometry.attributes.position
   return Array.from({length:p.count},(_,i)=>{
    const x=p.getX(i)*1000,y=p.getY(i)*1000,z=p.getZ(i)*1000
    const delta=sample(localEyes,'Skin',x,y,z)
    assert.equal(delta['eyeBlink'+opposite],undefined)
    return (blink,wide=0,smile=0)=>y+blink*delta['eyeBlink'+side][1]+wide*delta['eyeWide'+side][1]
       +smile*(delta['cheekSquint'+side]?.[1]??0)
   })
  }
  const upper=sheet('upper'),lower=sheet('lower')
  for(let i=0;i<37;i++){
   const gap=blink=>upper[i](blink)-lower[i](blink)
   assert.ok(gap(1)<=0&&gap(1)>-.11)
   assert.ok(gap(.5)>.48*gap(0)&&gap(.5)<.5*gap(0))
  }
  for(const pose of [[1],[.5],[0,1],[1,0,1]]){
   for(let i=37;i<upper.length;i++){
    assert.ok(upper[i](...pose)>upper[i-37](...pose))
    assert.ok(lower[i](...pose)<lower[i-37](...pose))
   }
  }
 }
})

test('Studio lids and lashes move together across the eye while the inner and outer corners stay pinned',()=>{
 for(const [sign,side,y] of [[1,'Left',1650.15],[-1,'Right',1649.98]]){
  const point=(part,v,u=0)=>sample(studioEyes,part,sign*(30.91+u),y+v,99)
  const up=point('Head',3.8),down=point('Head',-5.2),blink='eyeBlink'+side
  assert.deepEqual(up[blink],point('Upper lashes',3.8)[blink])
  assert.deepEqual(down[blink],point('Lower lashes',-5.2)[blink])
  const cheek='cheekSquint'+side
  assert.deepEqual(up[cheek],point('Upper lashes',3.8)[cheek])
  assert.deepEqual(down[cheek],point('Lower lashes',-5.2)[cheek])
  assert.ok(up[blink][1]<-6&&down[blink][1]>2)
  assert.ok(up[blink][2]>0&&down[blink][2]>0)
  for(const u of [-14,14])assert.equal(point('Head',0,u)[blink],undefined)
  const gap=key=>9+up[key+side][1]-down[key+side][1]
  assert.ok(gap('eyeBlink')<0&&gap('eyeBlink')>-.5)
  assert.ok(gap('eyeWide')>11)
  assert.ok(gap('eyeSquint')>4&&gap('eyeSquint')<7)
  assert.ok(point('Head',-9)['cheekSquint'+side][1]>1)
 }
})

test('brow lifts blend from inner to outer, and furrowing draws the inner ends together',()=>{
 for(const [apply,part,y] of [[localEyes,'Brows',1677],[studioEyes,'Eyebrows',1665]]){
  const inner=sample(apply,part,15,y,96),outer=sample(apply,part,47,y,96)
  assert.ok(inner.browInnerUp[1]>6&&inner.browOuterUpLeft[1]<1)
  assert.ok(outer.browOuterUpLeft[1]>6&&outer.browInnerUp[1]<1)
  assert.ok(inner.browDownLeft[0]<outer.browDownLeft[0]&&inner.browDownLeft[1]<outer.browDownLeft[1])
  assert.equal(inner.browDownRight,undefined)
  assert.equal(sample(apply,part,20,y-4,96).eyeBlinkLeft,undefined)
 }
})
