// One GLB can contain several layers. Match the actual fabric, independently
// of the file's current tint. The Blender importer uses the same naming rules.
const outer=/jacket|hoodie|coat|layer/i
const inner=/shirt|tee/i
const metal=/zipper|button|hardware|buckle/i
const valid=/^#[0-9a-f]{6}$/i

function topDefault(part) {
  return outer.test(part.name)&&!inner.test(part.name)?'jacket':'shirt'
}
export function outfitChannel(part,meshName='',materialName='') {
  if (part?.kind==='Footwear')return 'shoes'
  const name=meshName+' '+materialName
  if (metal.test(name))return null
  if (part?.kind==='Trousers')return 'pants'
  if (part?.kind!=='Top')return null
  if (inner.test(name))return 'shirt'
  if (outer.test(name))return 'jacket'
  return topDefault(part)
}

export function outfitChannels(part) {
  if (!part?.enabled||!['obj','glb'].includes(part.type))return []
  if (part.kind==='Top') {
    if (Array.isArray(part.topLayers)) {
      const layers=['jacket','shirt'].filter(c=>part.topLayers.includes(c))
      if (layers.length)return layers
    }
    // Older uploads only have a display name.
    return outer.test(part.name)&&inner.test(part.name)?['jacket','shirt']:[topDefault(part)]
  }
  const channel=outfitChannel(part)
  return channel?[channel]:[]
}

export function withOutfitColor(part,channel,value) {
  if (!outfitChannels(part).includes(channel))return part
  if (value!==null&&!(typeof value==='string'&&valid.test(value)))return part
  const {outfitColors={},...rest}=part
  if ((outfitColors[channel]??null)===value)return part
  const next={...outfitColors}
  if(value===null)delete next[channel]
  else next[channel]=value
  return Object.keys(next).length?{...rest,outfitColors:next}:rest
}

// Read just the JSON header. Geometry and images stay in the original blob.
export async function topLayers(file) {
  try {
    const header=new DataView(await file.slice(0,20).arrayBuffer())
    const size=header.getUint32(12,true)
    if (header.getUint32(16,true)!==0x4e4f534a||size>file.size-20||size>8*1024*1024)return
    const doc=JSON.parse(await file.slice(20,20+size).text())
    const channels=new Set()
    for(const node of doc.nodes??[]) {
      const mesh=doc.meshes?.[node.mesh]
      if (!mesh)continue
      for(const primitive of mesh.primitives){
        const channel=outfitChannel({kind:'Top',name:file.name},node.name||mesh.name||'',doc.materials?.[primitive.material]?.name)
        if(channel)channels.add(channel)
      }
    }
    if(channels.size)return [...channels]
  } catch {
    // Optional metadata never prevents an otherwise valid file import.
  }
}
