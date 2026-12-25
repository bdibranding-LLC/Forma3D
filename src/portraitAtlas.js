import {BufferAttribute,DataTexture,SRGBColorSpace,LinearMipmapLinearFilter,LinearFilter,Vector3} from 'three'
import {columns,rows,skinMaps,tintDiffuse} from './skinMaps.js'
import {noseSamples,noseUV} from './noseMesh.js'
import {complexionRecord} from './portraitOptions.js'
import {portraitPreviewSize} from './bodyOptions.js'

// Project the moving lids onto the neutral head grid. The cheek and the
// outer edge of the lid then see the same pigment, pores and roughness.
// Work from the generated rings so this also follows the narrower presets.
function fitMargins(head){
 const {position:p,normal:n}=head.geometry.attributes
 const skin=new Vector3(),local=new Vector3(),point=new Vector3()
 const index=(row,col)=>row*columns+(col+columns)%columns
 function interval(lo,hi,at,value){
  while(hi-lo>1){
   const mid=Math.floor((lo+hi)/2)
   if(at(mid)<value)lo=mid
   else hi=mid
  }
  return lo+(value-at(lo))/(at(hi)-at(lo))
 }
 for(const mesh of head.parent?.children??[]){
  const lid=mesh.name.endsWith(' eyelid')
  if(!lid&&!mesh.name.endsWith(' lip'))continue
  const g=mesh.geometry,{position,normal}=g.attributes
  const uv=lid||mesh.material.userData.formaLipSurface?new BufferAttribute(new Float32Array(position.count*2),2):null
  for(let i=0;i<position.count;i++){
   const row=interval(0,rows,j=>p.getY(index(j,0)),position.getY(i))
   const j=Math.floor(row),v=row-j
   const col=interval(-columns/4,columns/4,k=>
    (1-v)*p.getX(index(j,k))+v*p.getX(index(j+1,k)),position.getX(i))
   uv?.setXY(i,.5+col/columns,1-row/rows)
   // Keep the rolled edge and crease. Blend the last few rows into
   // the surrounding skin to avoid a second highlight at the join.
   const fraction=lid?Math.floor(i/37)/12:Math.floor(i/61)/8
   const t=Math.min(1,Math.max(0,(fraction-.51)/.32))
   if(!t)continue
   const k=Math.floor(col),u=col-k
   skin.set(0,0,0)
   for(const dx of [0,1])for(const dy of [0,1])
    skin.addScaledVector(point.fromBufferAttribute(n,index(j+dy,k+dx)),(dx?u:1-u)*(dy?v:1-v))
   local.fromBufferAttribute(normal,i).lerp(skin,t*t*(3-2*t)).normalize()
   normal.setXYZ(i,local.x,local.y,local.z)
  }
  if(uv)g.setAttribute('uv',uv)
  if(lid){
   mesh.material=head.material
   g.deleteAttribute('color')
  }
 }
}

// The seam runs down the back of the head. Duplicate exactly one column so
// no triangle interpolates from the right edge of the texture to the left.
export function unwrapHead(head,height){
 const g=head.geometry,{position,color}=g.attributes
 const count=(rows+1)*columns,seam=columns/2
 const extra=noseUV(g)
 if(position.count!==count+2+(extra?.length??0)/2||!color||!g.index||!Number.isFinite(height)||height<1.5||height>2.1)
  throw Error('Generate a new Portrait body before mapping the skin.')
 const nasal=noseSamples(g,1780/height)
 const points=new Float32Array(count*6)
 const uv=new Float32Array((position.count+rows+1)*2)
 for(let i=0;i<count;i++){
  const k=i*6
  for(let j=0;j<3;j++){
   points[k+j]=position.getComponent(i,j)*1780/height
   points[k+j+3]=color.getComponent(i,j)
  }
  uv[2*i]=(i+seam)%columns/columns
  uv[2*i+1]=1-Math.floor(i/columns)/rows
 }
 for(let i=0;i<2;i++)uv.set([.5,1-i],(count+i)*2)
 if(extra)uv.set(extra,2*(count+2))
 for(const key of ['position','normal','_forma_sss']){
  const old=g.attributes[key]
  if(!old)continue
  const next=new BufferAttribute(new Float32Array(uv.length/2*old.itemSize),old.itemSize)
  for(let i=0;i<next.count;i++){
   const src=i<position.count?i:seam+(i-position.count)*columns
   next.copyAt(i,old,src)
   if(i>=position.count)uv.set([1,uv[2*src+1]],2*i)
  }
  g.setAttribute(key,next)
 }
 const indices=g.index.array
 for(let i=0;i<indices.length;i+=3){
  if(![indices[i],indices[i+1],indices[i+2]].some(k=>k<count&&k%columns===seam-1))continue
  for(let j=i;j<i+3;j++){
   const k=indices[j]
   if(k<count&&k%columns===seam)indices[j]=position.count+Math.floor(k/columns)
  }
 }
 g.setAttribute('uv',new BufferAttribute(uv,2))
 // Pigment is baked into base color. Do not multiply it again on import.
 g.deleteAttribute('color')
 const mat=head.material=head.material.clone()
 const base=mat.color.toArray()
 mat.name='FaceSkin'
 mat.userData.formaAtlas=1
 if(nasal)mat.userData.formaNasalCavity=1
 mat.vertexColors=false
 mat.color.setRGB(1,1,1)
 mat.roughness=1
 // Preserve the authored lids and lip normals on older imported GLBs.
 if(head.name==='Head sculpt')fitMargins(head)
 const lips=head.parent?.getObjectByName('Lower lip')?.material
 if(lips?.userData.formaLipSurface){
  lips.userData.formaLipBase=base.slice()
  lips.color.setRGB(1,1,1)
  lips.roughness=1
 }
 const film=head.userData.formaSkin
 const complexion=head.userData.formaComplexion
 const lipTilt=head.parent?.getObjectByName('Lower lip')?.material.userData.formaLipTilt??0
 return {points,base,...film&&{film},...nasal&&{nasal},...complexion&&{complexion,lipTilt,...lips?.userData.formaFeatures&&{features:lips.userData.formaFeatures}}}
}

// Compare the actual inputs to skinMaps. New presets can change the head
// without adding another setting to a cache key.
function sameSamples(a,b){
 if(!a||a.lipTilt!==b.lipTilt||a.points.length!==b.points.length||!a.base.every((c,i)=>c===b.base[i]))return false
 if(JSON.stringify(a.features)!==JSON.stringify(b.features))return false
 if(JSON.stringify(a.complexion)!==JSON.stringify(b.complexion)||!!a.nasal!==!!b.nasal)return false
 if(a.nasal)for(let i=0;i<a.nasal.points.length;i++)if(a.nasal.points[i]!==b.nasal.points[i])return false
 if(a.nasal)for(let i=0;i<a.nasal.visibility.length;i++)if(a.nasal.visibility[i]!==b.nasal.visibility[i])return false
 if(!!a.film!==!!b.film||a.film&&Object.keys(a.film).some(key=>a.film[key]!==b.film[key]))return false
 for(let i=0;i<a.points.length;i++)if(a.points[i]!==b.points[i])return false
 return true
}

// Keep the preview-only fields out of the samples posted to the 4K worker.
const pigmentByTexture=new WeakMap()
export function retintPreviewSkin(model,samples,skin){
 const map=model.getObjectByName('Head sculpt').material.map
 samples.base=skin.toArray()
 tintDiffuse(map.image.data,samples.base,pigmentByTexture.get(map))
 map.needsUpdate=true
}

export function mapTexture(pixels,width,height,srgb=false){
 const t=new DataTexture(pixels,width,height)
 t.generateMipmaps=true
 t.minFilter=LinearMipmapLinearFilter
 t.magFilter=LinearFilter
 if(srgb)t.colorSpace=SRGBColorSpace
 t.needsUpdate=true
 return t
}

// Pigment edits do not move vertices. Preserve the mesh, prepared rig and
// three GPU textures. The neutral and posed materials share those textures.
export function refreshComplexion(model,samples,settings,skin){
 const complexion=complexionRecord(settings)
 const head=model.getObjectByName('Head sculpt')
 const previous=samples.complexion
 const next={...samples,complexion}
 if(skin)next.base=skin.toArray()
 if(Object.keys(complexion).some(key=>key!=='undertone'&&previous[key]!==complexion[key])){
  const maps=skinMaps(next,portraitPreviewSize,{cacheTint:true})
  const {map,normalMap,roughnessMap}=head.material
  for(const [texture,data] of [[map,maps.diffuse],[normalMap,maps.normal],[roughnessMap,maps.surface]]){
   texture.image.data.set(data)
   texture.needsUpdate=true
  }
  pigmentByTexture.set(map,maps.factors)
 }else if(skin)retintPreviewSkin(model,next,skin)
 head.userData.formaComplexion=complexion
 return next
}

function linkLipSurface(model,{map,normalMap,roughnessMap}){
 const lips=model.getObjectByName('Lower lip')?.material
 if(lips?.userData.formaLipSurface)Object.assign(lips,{map,normalMap,roughnessMap,roughness:1})
}

export function previewSkin(model,height,previous){
 const head=model.getObjectByName('Head sculpt')
 // UVs and lid normals belong to this geometry, even on a texture hit.
 const samples=unwrapHead(head,height)
 if(sameSamples(previous?.samples,samples)){
  const {map,normalMap,roughnessMap}=previous.model.getObjectByName('Head sculpt').material
  Object.assign(head.material,{map,normalMap,roughnessMap})
  linkLipSurface(model,head.material)
  return previous.samples
 }
 const maps=skinMaps(samples,portraitPreviewSize,{cacheTint:true})
 const mat=head.material
 mat.map=mapTexture(maps.diffuse,maps.size,maps.size,true)
 pigmentByTexture.set(mat.map,maps.factors)
 mat.map.addEventListener('dispose',event=>pigmentByTexture.delete(event.target))
 mat.normalMap=mapTexture(maps.normal,maps.size,maps.size)
 mat.roughnessMap=mapTexture(maps.surface,maps.size,maps.size)
 linkLipSurface(model,mat)
 return samples
}
