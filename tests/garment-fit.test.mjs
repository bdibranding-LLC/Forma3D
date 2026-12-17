import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readGarmentReference,fitGarment} from '../src/garmentFit.js'

const reference = readFileSync(new URL('../public/studio/garment-reference.bin',import.meta.url))
const ref = readGarmentReference(reference.buffer.slice(reference.byteOffset,reference.byteOffset+reference.byteLength))
const poses=['a','t','relaxed','rest']
const displaced=p=>p.map((x,i)=>x*[42,116,53][i%3]+[5,-85,130][i%3])

function extents(p) {
  const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<p.length;i++) {
    lo[i%3]=Math.min(lo[i%3],p[i])
    hi[i%3]=Math.max(hi[i%3],p[i])
  }
  return [...lo,...hi]
}
for(const source of poses.slice(0,3)){
  test('an off-center '+source+' shirt follows the shoulders in every pose',()=>{
    const input=displaced(ref.shirt[source]),saved=input.slice()
    const result=fitGarment(input,'top',poses,ref)
    assert.equal(result.sourcePose,source)
    assert.equal(result.sleeve,0)
    assert.deepEqual(input,saved)
    for(const pose of poses){
      const logical=extents(ref.shirt[pose]), actual=extents(result[pose])
      assert.equal(result[pose].length,input.length)
      assert.ok(result[pose].every(Number.isFinite))
      assert.ok(actual.every((v,i)=>Math.abs(v-logical[i])<.013),pose+' bounds '+actual)
      const close=[]
      for(let i=0;i<input.length;i+=3) {
        const expected=ref.shirt[pose],xyz=result[pose]
        close.push(Math.hypot(xyz[i]-expected[i],xyz[i+1]-expected[i+1],xyz[i+2]-expected[i+2]))
      }
      close.sort((a,b)=>a-b)
      assert.ok(close[Math.floor(.95*close.length)]<.012,pose+' garment registration')
    }
  })
}

test('the forearms carry extended sleeves to the wrists',()=>{
  const long=new Float32Array([...ref.shirt.t,...ref.arms.t])
  const fit=fitGarment(long,'top',poses,ref)
  assert.ok(fit.sleeve>.4)
  assert.equal(fit.sourcePose,'t')
  for(const [pose,wrist] of [['a',[.556,1.059]],['t',[.709,1.427]],['relaxed',[.255,.915]]]){
    const p=fit[pose]
    let left=0,right=0
    for(let i=0;i<p.length;i+=3){
      if(Math.hypot(Math.abs(p[i])-wrist[0],p[i+1]-wrist[1])<.06){
        if(p[i]>0)left++
        else right++
      }
    }
    assert.ok(Math.min(left,right)>20,pose+' missing cuff')
  }
})

test('a narrow stance centers both trouser cuffs over the shoes and preserves the waistband',()=>{
  const input=ref.pants.a.slice()
  for(let i=0;i<input.length;i+=3){
    if(input[i+1]<.75)input[i]-=Math.sign(input[i])*.095*(1-input[i+1]/.75)
  }
  const result=fitGarment(displaced(input),'trousers',poses,ref)
  assert.deepEqual(result.a,result.t)
  assert.deepEqual(result.a,result.relaxed)
  for(const p of [result.a,result.rest]){
    const range=extents(p)
    assert.ok(Math.abs(range[1]-.067)<.002 && Math.abs(range[4]-1.049)<.003)
    for(const side of [-1,1]){
      let min=Infinity,max=-Infinity
      for(let i=0;i<p.length;i+=3)if(p[i+1]<.115 && side*p[i]>0){
        min=Math.min(min,side*p[i]); max=Math.max(max,side*p[i])
      }
      assert.ok(Math.abs((min+max)/2-.1844)<.005)
    }
  }
})

test('Blender bridge produces identical rest-space geometry',()=>{
  const input=displaced(ref.pants.a)
  const {status,stdout,stderr}=spawnSync(process.execPath,
    [fileURLToPath(new URL('../tools/fit_garment.mjs',import.meta.url)),'trousers','rest'],
    {input:Buffer.from(input.buffer),windowsHide:true})
  assert.equal(status,0,stderr.toString())
  assert.deepEqual(stdout,Buffer.from(fitGarment(input,'trousers',['rest'],ref).rest.buffer))
})

test('reject invalid geometry and damaged calibration',()=>{
  assert.throws(()=>readGarmentReference(new ArrayBuffer(16)),/reference/)
  for(const bad of [[0,1,0,1,2,0],[0,1,0,1,2,NaN]])
    assert.throws(()=>fitGarment(new Float32Array(bad),'top',['a'],ref),/three-dimensional/)
})
