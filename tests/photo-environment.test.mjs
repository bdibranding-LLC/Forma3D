import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {createPhotoEnvironment} from '../src/photoEnvironment.js'

const renderer = {
  isWebGLRenderer: true,
  capabilities: {maxTextureSize: 2048, maxCubemapSize: 1024},
  extensions: {has: name => name === 'EXT_color_buffer_float'},
}

test('Photo reflections fall back without a suitable renderer or renderable half-float targets', () => {
  for (const invalid of [
    undefined, {}, {...renderer, isWebGLRenderer:false}, {...renderer, extensions:{}},
    {...renderer, extensions:{has:()=>false}},
    {...renderer, capabilities:{maxTextureSize:256, maxCubemapSize:128}},
    {...renderer, capabilities:{maxTextureSize:512, maxCubemapSize:64}},
  ]) assert.equal(createPhotoEnvironment(invalid), null)
  const map = createPhotoEnvironment({...renderer, extensions:{has:key=>key==='EXT_color_buffer_half_float'}})
  assert.equal(map.mapping, THREE.EquirectangularReflectionMapping)
  assert.equal(map.type, THREE.HalfFloatType)
  assert.equal(map.colorSpace, THREE.LinearSRGBColorSpace)
  assert.equal(map.flipY, false)
  assert.equal(map.wrapS, THREE.RepeatWrapping)
  assert.equal(map.minFilter, THREE.LinearFilter)
  assert.ok(map.version > 0)
  map.dispose()
})

test('Photo map places a warm softbox, cooler edge strip and dark flags in camera space', () => {
  const map = createPhotoEnvironment(renderer)
  const {data,width,height} = map.image
  function sample(x,y,z) {
    const lon = Math.atan2(z,x), lat = Math.atan2(y,Math.hypot(x,z))
    const i = Math.floor((lon / (2*Math.PI) + .5) * width) % width
    const j = Math.min(height - 1, Math.floor((lat / Math.PI + .5) * height))
    return [0,1,2].map(c=>THREE.DataUtils.fromHalfFloat(data[4*(width*j+i)+c]))
  }
  const key = sample(-1.5,1.65,1.15), fill = sample(1.35,.32,1.55), rim = sample(1.4,.4,-1.08)
  assert.ok(key[0]>3 && key[0]>key[1] && key[1]>key[2])
  assert.ok(fill[2]>fill[0] && fill[0]>.4 && fill[0]<key[0]/2)
  assert.ok(rim[2]>3 && rim[2]>rim[1] && rim[1]>rim[0])
  const front = sample(0,0,1)[1]
  for (const side of [-1,1]) assert.ok(sample(side,0,0)[1]<front/3)
  assert.ok(sample(0,1,0)[1]>sample(0,-1,0)[1])
  map.dispose()
})

test('Photo radiance stays balanced across the sphere, with finite opaque half-float texels', () => {
  const map = createPhotoEnvironment(renderer)
  const {data,width,height} = map.image
  assert.equal(data.length, width*height*4)
  const sum = [0,0,0]
  let area = 0
  for (let row=0;row<height;row++) {
    // Equirectangular pixels near the poles cover less solid angle.
    const weight = Math.sin(Math.PI*(row+.5)/height)
    area += width*weight
    for (let i=4*width*row;i<4*width*(row+1);i+=4) {
      assert.equal(THREE.DataUtils.fromHalfFloat(data[i+3]),1)
      for (let c=0;c<3;c++) {
        const value=THREE.DataUtils.fromHalfFloat(data[i+c])
        assert.ok(value>=0 && Number.isFinite(value))
        sum[c]+=value*weight
      }
    }
  }
  for (const channel of sum) assert.ok(channel/area>.22 && channel/area<.30)
  map.dispose()
})
