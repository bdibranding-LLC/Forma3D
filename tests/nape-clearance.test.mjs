import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { displayPose } from '../src/poses.js'
import { adaptDrape } from '../src/poseDrape.js'

const poses = JSON.parse(readFileSync(new URL('../public/studio/poses.json', import.meta.url)))

// Measured on evaluated Blender 5.2 curves with the matching neutral v48
// head and Nape clearance modifiers. Millimetres in the local skull frame.
// The pose catalog shares its shoulder anchor across the three arm poses.
const styles = [
  ['Dreadlocks 35', '0c24d4d891bb88bc', 85382, [
    [326223, -2.520, 101.170, 1591.740],
    [302966, -64.794, 96.275, 1611.827],
    [297051, -65.010, 98.486, 1626.930],
  ]],
  ['Box braids 03', 'dd6c6f3a01eeb4f6', 101569, [
    [273891, -25.410, 106.157, 1610.262],
    [266801, -42.455, 105.099, 1617.994],
    [274171, -7.188, 113.615, 1623.516],
    [229166, 27.583, 115.707, 1672.829],
  ]],
]

function read(key) {
  const data = readFileSync(new URL('../public/hair/dense/' + key + '.hair', import.meta.url))
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}

function pointAt(buffer, strands) {
  const [x,y,z,sx,sy,sz] = new Float32Array(buffer,12,6)
  const xyz = new Uint16Array(buffer,36+4*strands,3*new DataView(buffer).getUint32(8,true))
  return k => [x + sx*xyz[3*k], y + sy*xyz[3*k+1], z + sz*xyz[3*k+2]]
}

for (const [name, key, count, examples] of styles) {
  test(name + ' matches the Blender nape fit in every studio pose without shifting roots', () => {
    const source = read(key)
    assert.equal(new DataView(source).getUint32(4,true),count)
    const meta = new Uint8Array(source,36,4*count)
    const before = pointAt(source,count)
    for (const pose of ['a','t','relaxed']) {
      const { drape } = poses[displayPose({source:'brandon',pose})]
      const adapted = adaptDrape(source.slice(0), drape, key)
      const after = pointAt(adapted,count)
      for (const [k, ...expected] of examples) {
        const [x,y,z] = after(k)
        const error = drape.rest.map(([a,b,c,d],i) => 1000*(a*x+b*y+c*z+d)-expected[i])
        assert.ok(Math.hypot(...error) < .01, pose + ' knot ' + k)
      }
      for (let i=0,k=0; i<count; k+=meta[4*i],i++) {
        const p = before(k), q = after(k)
        if (Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]) > .00001)
          assert.fail('Moved ' + pose + ' root ' + i)
      }
      assert.deepEqual(new Uint8Array(adapted,36,4*count),meta)
    }
  })

  test(name + ' stays in its source pose on an imported character', () => {
    const data = read(key)
    const pose = displayPose({source:'import',pose:'a'})
    assert.equal(pose,null)
    assert.deepEqual(adaptDrape(data.slice(0),poses[pose]?.drape,key),data)
  })
}
