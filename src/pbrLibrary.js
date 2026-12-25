// Local material swatches. No file system or browser dependencies so the
// editor, headless export worker and scene packager can share one sampler.
// Each row specifies the default tile width in metres and surface roughness.
const surfaces = {
  wood:     [1.20, .55, /\b(wood|wooden|hardwood|oak|timber|pine|bark|walnut|veneer|planks?|boards?|millwork|door leaf)\b/],
  plaster:  [ .64, .84, /\b(plaster|drywall|stucco|gypsum)\b/],
  metal:    [ .42, .34, /\b(metal|metallic|steel|iron|bronze|chrome|copper|brass|alumini?um|hardware|zipper|buckle|hinges?)\b/],
  denim:    [ .12, .78, /\b(denim|jeans)\b/],
  leather:  [ .24, .51, /\b(leather|suede|hide)\b/],
  cloth:    [ .14, .82, /\b(cloth|knit|jersey|fabric|ribbed|linen|cotton|wool|shirt|tee|hoodie|canvas|sweater)\b/],
  rock:     [1.55, .77, /\b(rocks?|stones?|granite|marble|slate|sandstone|limestone)\b/],
  concrete: [1.12, .83, /\b(concrete|cement|foundation|pavement)\b/],
  grass:    [ .84, .86, /\b(grass|grasses|meadow|lawn|firs?|foliage)\b/],
  soil:     [1.20, .91, /\b(soil|earth|dirt|ground|mud|sand)\b/],
  skin:     [ .06, .49, /\b(skin|head|face|scalp|body|torso)\b/]
}

export const pbrKinds = Object.freeze(Object.keys(surfaces))

// Dedicated optical, hair and mouth shaders must survive e.g. "Head_Iris".
const protectedSlot = /\b(glass|window|transparent|eyes?|eyeballs?|eyelids?|eyelash(es)?|eyebrows?|lash(es)?|iris|pupils?|cornea|sclera|tear|waterline|lid|hair|brows?|beard|moustache|mustache|lips?|teeth|tooth|gums?|tongue|oral|mouth)\b/
const priority = ['metal','denim','leather','cloth','wood','plaster','concrete','rock','soil','grass','skin']
const words = text => typeof text === 'string'
  ? text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z]+/g,' ').trim()
  : ''

export function materialKind(slot) {
  const label = words(slot)
  if (!label || protectedSlot.test(label)) return null
  return priority.find(kind => surfaces[kind][2].test(label)) ?? null
}

// RGB base colour is sRGB. Normal is RGB tangent-space (+Y), while AO and
// roughness are single-channel linear bytes. Never interpret alpha as AO.
export function validTile(tile) {
  if (!tile || !pbrKinds.includes(tile.kind) || typeof tile.name !== 'string' || !tile.name.trim() ||
      !Number.isInteger(tile.size) || tile.size < 1 || tile.size > 4096 ||
      !Number.isFinite(tile.scale) || tile.scale < .001 || tile.scale > 1000) return false
  const valid = (map, channels) =>
    (map instanceof Uint8Array || map instanceof Uint8ClampedArray) && map.length === channels * tile.size ** 2
  return valid(tile.color,3) && (tile.normal == null || valid(tile.normal,3)) &&
    (tile.roughness == null || valid(tile.roughness,1)) && (tile.ao == null || valid(tile.ao,1))
}

export function matchMaterial(slot, library = []) {
  const kind = materialKind(slot)
  if (!kind || !Array.isArray(library)) return null
  const label = words(slot)
  let first = null
  for (const tile of library) {
    if (tile?.kind !== kind || !validTile(tile)) continue
    if (words(tile.name) === label) return tile
    first ??= tile
  }
  return first
}

const clamp = x => Math.max(0, Math.min(1,x))
const byte = x => Math.round(clamp(x) * 255)
const linear = Float32Array.from({length:256}, (_,i) => {
  const c = i/255
  return c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4
})

function hash(x,y) {
  let h = Math.imul(x,0x1f123bb5) ^ Math.imul(y,0x5f356495)
  h = Math.imul(h ^ (h >>> 16),0x45d9f3b)
  return ((h ^ (h >>> 16)) >>> 0)/4294967296 - .5
}

function noise(u,v,periodX,periodY=periodX) {
  const px = Math.floor(u), py = Math.floor(v)
  const dx = u-px, dy = v-py
  const tx = dx*dx*(3-2*dx), ty = dy*dy*(3-2*dy)
  const a = px & (periodX-1), b = py & (periodY-1)
  const c = (px+1) & (periodX-1), d = (py+1) & (periodY-1)
  return (hash(a,b)*(1-tx) + hash(c,b)*tx)*(1-ty) + (hash(a,d)*(1-tx) + hash(c,d)*tx)*ty
}

// Periodic, neutral detail for a material with no local scan. Compute
// height once per swatch and differentiate across the repeating borders.
const fallback = new Map()
function generatedTile(kind) {
  if (fallback.has(kind)) return fallback.get(kind)
  const [scale,base] = surfaces[kind], size = 256, n = size*size
  const color = new Uint8Array(n*3), normal = new Uint8Array(n*3)
  const roughness = new Uint8Array(n), height = new Float32Array(n)
  const tau = 2*Math.PI
  for (let i=0; i<n; ++i) {
    const x = i%size, y = Math.floor(i/size), u = x/size, v = y/size
    const broad = noise(u*4,v*4,4), grain = noise(u*64,v*64,64), fine = hash(x,y)
    const weave = Math.sin(tau*64*u)*Math.sin(tau*64*v)
    let h
    switch (kind) {
      case 'wood': {
        const phase = tau*(17*v + broad + .5*noise(u*4,v*16,4,16))
        h = .14*Math.sin(phase) - .24*Math.max(0,Math.cos(phase))**10 +
            .39*noise(u*4,v*128,4,128) + .08*fine
        break
      }
      case 'metal': h = .22*noise(u*4,v*128,4,128) + .05*fine; break
      case 'denim': h = .21*Math.sin(tau*(32*u+64*v)) + .17*weave + .16*fine; break
      case 'cloth': h = .28*weave + .14*fine; break
      case 'leather': h = .36*grain - .6*Math.max(0,.23-Math.abs(noise(u*32,v*32,32))) + .14*fine; break
      case 'skin': h = .07*grain - .20*Math.max(0,.3-fine)**5; break
      case 'rock': h = .5*noise(u*16,v*16,16) + .57*grain + .25*fine; break
      case 'grass': h = .8*noise(u*128,v*32,128,32) + .24*fine; break
      case 'soil': h = .48*grain + .51*fine; break
      case 'concrete': h = .28*grain + .27*fine - (fine < -.47 ? .26 : 0); break
      default: h = .34*grain + .17*fine
    }
    height[i] = h
    const tone = byte(.68 + .19*h + (kind==='skin' ? .025 : .061)*broad)
    color[i*3] = color[i*3+1] = color[i*3+2] = tone
    roughness[i] = byte(base - .14*h + .043*broad)
  }
  for (let i=0; i<n; ++i) {
    const x = i%size, row = i-x
    const dx = .56*(height[row+(x+size-1)%size]-height[row+(x+1)%size])
    const dy = .56*(height[(i+size)%n]-height[(i+n-size)%n])
    const length = Math.sqrt(1 + dx*dx + dy*dy)
    normal[i*3] = byte(.5 + .5*dx/length)
    normal[i*3+1] = byte(.5 + .5*dy/length)
    normal[i*3+2] = byte(.5 + .5/length)
  }
  const result = {scale,size,color,normal,roughness}
  fallback.set(kind,result)
  return result
}

// Normalise in linear light so applying a scan to a tinted material does
// not multiply in the scan's average darkness a second time.
function tintGain(color,size) {
  const stride = Math.max(1,Math.floor(size/96))
  let r=0, g=0, b=0, n=0
  for (let y=0; y<size; y+=stride) for (let x=0; x<size; x+=stride) {
    const i=(y*size+x)*3
    r+=linear[color[i]]
    g+=linear[color[i+1]]
    b+=linear[color[i+2]]
    n++
  }
  const mean = (.2126*r+.7152*g+.0722*b)/n
  return [r,g,b].map(value => 1/Math.max(.002,.7*value/n+.3*mean))
}

// Output is RGB linear tint, tangent unit normal XYZ, roughness and AO.
// u,v are surface distances in metres with v down, following glTF images.
// Use rawAlbedo for uncoloured white surfaces to retain the original scan.
export function createSampler(slot, library = [], {rawAlbedo=false} = {}) {
  const kind = materialKind(slot)
  if (!kind) return null
  const tile = matchMaterial(slot,library)
  const {size,scale,color,normal,roughness,ao} = tile ?? generatedTile(kind)
  const gain = tile && rawAlbedo ? [1,1,1] : tintGain(color,size)
  const base = surfaces[kind][1], metallic = kind==='metal' ? 1 : 0
  const skin = kind==='skin'
  function sample(out,u,v,edge=0,crevice=0,wear=1) {
    // Wrap all four neighbours, including for negative positions.
    const x = u/scale, y = v/scale
    const s = (x-Math.floor(x))*size-.5, t = (y-Math.floor(y))*size-.5
    const i = Math.floor(s), j = Math.floor(t), fx = s-i, fy = t-j
    const left = i<0 ? size-1 : i, right = (i+1)%size
    const top = (j<0 ? size-1 : j)*size, bottom = ((j+1)%size)*size
    const a = top+left, b = top+right, c = bottom+left, d = bottom+right
    const wa = (1-fx)*(1-fy), wb = fx*(1-fy), wc = (1-fx)*fy, wd = fx*fy
    const amount = skin ? 0 : clamp(wear)
    const patch = amount ? noise(u*3,v*3,1024) : 0
    const dirt = amount*clamp(crevice)*(.86+.28*patch)
    const polish = amount*clamp(edge)*(1-dirt)*(.82-.36*patch)
    const tone = 1 + .085*patch*amount + .17*polish - .26*dirt
    let lengthSq = 0
    for (let k=0; k<3; ++k) {
      const value = wa*linear[color[3*a+k]] + wb*linear[color[3*b+k]] +
                    wc*linear[color[3*c+k]] + wd*linear[color[3*d+k]]
      out[k] = tone*Math.min(2.5,value*gain[k])
      if (normal) {
        const n = wa*normal[3*a+k] + wb*normal[3*b+k] + wc*normal[3*c+k] + wd*normal[3*d+k]
        const axis = (n-128)/127
        out[3+k] = k===2 ? Math.max(.001,axis) : axis*(1-.42*polish)
        lengthSq += out[3+k]**2
      }
    }
    if (normal) {
      const norm = 1/Math.sqrt(lengthSq)
      out[3]*=norm
      out[4]*=norm
      out[5]*=norm
    } else {
      out[3]=out[4]=0
      out[5]=1
    }
    const r = roughness ? (wa*roughness[a]+wb*roughness[b]+wc*roughness[c]+wd*roughness[d])/255 : base
    const ambient = ao ? (wa*ao[a]+wb*ao[b]+wc*ao[c]+wd*ao[d])/255 : 1
    out[6] = clamp(r + .14*dirt - .17*polish)
    out[7] = ambient*(1-.54*clamp(crevice))
    return out
  }
  return {kind,tile,sample,scale,metallic,roughness:base}
}
