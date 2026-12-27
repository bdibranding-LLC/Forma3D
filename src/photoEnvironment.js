import {
  DataTexture, DataUtils, EquirectangularReflectionMapping, HalfFloatType,
  LinearFilter, LinearSRGBColorSpace, MathUtils, RepeatWrapping, RGBAFormat, Vector3,
} from 'three'

const width = 512, height = width / 2

// A rectangle facing the subject, with half-extents at unit distance.
// Sample rays on its tangent plane so the edges stay straight in reflections.
function panel(x, y, z, halfWidth, halfHeight, feather) {
  const normal = new Vector3(x, y, z).normalize()
  const right = new Vector3(z, 0, -x).normalize()
  const up = new Vector3().crossVectors(normal, right)
  right.divideScalar(halfWidth)
  up.divideScalar(halfHeight)
  return ray => {
    const depth = ray.dot(normal)
    if (depth <= 0) return 0
    const edge = Math.max(Math.abs(ray.dot(right)), Math.abs(ray.dot(up))) / depth
    return 1 - MathUtils.smoothstep(edge, 1 - feather, 1 + feather)
  }
}

// Camera space: +Z towards the lens, +Y up. Flags block the surrounding
// bounce, giving polished metals dark bands between the softboxes.
const key = panel(-1.5, 1.65, 1.15, .41, .29, .12)
const fill = panel(1.35, .32, 1.55, .47, .44, .24)
const rim = panel(1.4, .4, -1.08, .085, .62, .16)
const leftFlag = panel(-1, 0, .12, .24, .8, .18)
const rightFlag = panel(1, 0, -.07, .18, .75, .16)

export function createPhotoEnvironment(renderer) {
  // WebGPU always supports this size and half-float targets.
  if (!renderer?.isWebGPURenderer) {
    const caps = renderer?.capabilities
    if (!renderer?.isWebGLRenderer || !(caps?.maxTextureSize >= width && caps.maxCubemapSize >= width / 4)) return null
    const extensions = renderer.extensions
    if (!extensions?.has?.('EXT_color_buffer_float') && !extensions?.has?.('EXT_color_buffer_half_float')) return null
  }

  const data = new Uint16Array(width * height * 4)
  const ray = new Vector3()
  const half = DataUtils.toHalfFloat
  // Invert Three's equirectUv at texel centers. DataTexture has flipY off.
  for (let row = 0, i = 0; row < height; row++) {
    const latitude = Math.PI * ((row + .5) / height - .5)
    const y = Math.sin(latitude), radius = Math.cos(latitude)
    const ceiling = Math.max(0, y) ** 2
    const floor = MathUtils.smoothstep(-y, 0, .65)
    const r = .052 + .10 * ceiling + .045 * floor
    const g = .058 + .12 * ceiling + .024 * floor
    const b = .069 + .14 * ceiling + .003 * floor
    for (let column = 0; column < width; column++) {
      const longitude = 2 * Math.PI * ((column + .5) / width - .5)
      ray.set(radius * Math.cos(longitude), y, radius * Math.sin(longitude))
      const bounce = 1 - .88 * (leftFlag(ray) + rightFlag(ray))
      const k = key(ray), f = fill(ray), e = rim(ray)
      data[i++] = half(r * bounce + 3.40 * k + .55 * f + 2.50 * e)
      data[i++] = half(g * bounce + 3.02 * k + .62 * f + 3.12 * e)
      data[i++] = half(b * bounce + 2.62 * k + .72 * f + 3.95 * e)
      data[i++] = half(1)
    }
  }
  // WebGLRenderer prefilters this once for roughness and releases the
  // derived cubemap when the owning viewer disposes the source texture.
  const map = new DataTexture(data, width, height, RGBAFormat, HalfFloatType)
  map.mapping = EquirectangularReflectionMapping
  map.colorSpace = LinearSRGBColorSpace
  map.wrapS = RepeatWrapping
  map.minFilter = map.magFilter = LinearFilter
  map.needsUpdate = true
  return map
}
