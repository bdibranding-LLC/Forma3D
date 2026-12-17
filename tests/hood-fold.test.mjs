import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {fitHoodFold} from '../src/standaloneShirt.js'

const fitter=fileURLToPath(new URL('../tools/fit_garment.mjs',import.meta.url))

// The v48 panels contain both mirrored halves of the hood, their turned
// facings and the separate tube running down the back. No upload required.
function fixture() {
  const points=new Float32Array((8856+13752)*3)
  const hood=points.subarray(0,8856*3), seams=points.subarray(8856*3)
  for (const base of [0,4428]) for (let r=0;r<54;r++) {
    for (let c=0;c<72;c++) {
      const i=3*(base+r*72+c)
      hood.set([(base?-1:1)*.12*(1-c/71),1.458+.045*c/71+.003*r,.112-.188*c/71+.001*r],i)
    }
    for(let j=0;j<10;j++) {
      const k=3*(base+r*72)
      hood.set([hood[k],hood[k+1],hood[k+2]-.001*j],3*(base+3888+r*10+j))
    }
    for(let j=0;j<9;j++) seams.set([0,1.503+.003*r,-.076+.001*r-.0001*j],3*(6633+r*9+j))
  }
  return {points,hood,seams}
}

test('the fitted hood clears the collar without detaching the facing or center stitching',()=>{
  const {points,hood,seams}=fixture()
  const original=points.slice()
  fitHoodFold(hood,seams)
  assert.ok(hood[1]>original[1])
  assert.ok(hood[71*3+2]<original[71*3+2])
  for (const base of [0,4428]) {
    const pin=3*(base+22*72)
    assert.deepEqual(hood.subarray(pin,pin+144),original.subarray(pin,pin+144))
    const rear=pin+71*3
    const stitch=3*((base===0?5985:13104)+71*9)
    assert.ok(hood[rear+1]<original[rear+1])
    assert.ok(Math.abs(hood[rear+1]-original[rear+1]-seams[stitch+1])<1e-6)
    for (let r=0;r<54;r++) {
      const rim=3*(base+3888+r*10)
      const edge=3*(base+r*72)
      assert.ok(Math.abs(hood[rim+2+9*3]-hood[edge+2]+.009)<1e-6)
      assert.ok(Math.abs(seams[3*(6633+r*9+8)+2]-hood[edge+3*71+2]+.0008)<1e-6)
    }
  }
  assert.ok(points.every(Number.isFinite))
  const check=spawnSync(process.execPath,[fitter,'hood-fold','rest'],{input:Buffer.from(original.buffer)})
  assert.equal(check.status,0,check.stderr.toString())
  assert.deepEqual(check.stdout,Buffer.from(points.buffer))
})

test('the correction leaves foreign seams and a different hood vertex order untouched',()=>{
  const {points,hood,seams}=fixture()
  hood[3*71]=.05
  const original=points.slice()
  fitHoodFold(hood,seams)
  assert.deepEqual(points,original)
  hood[3*71]=0
  seams[3*6633+1]=1.35
  const reordered=points.slice()
  fitHoodFold(hood,seams)
  assert.deepEqual(points,reordered)
})
