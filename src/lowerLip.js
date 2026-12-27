import {BufferAttribute,Vector3} from 'three'
import {addNodeEdit} from './nodeEdits.js'
import {repairCornerAtlas} from './cornerAtlas.js'
import {cornerWeight} from './mouthCorners.js'

// The two verified scans have identical triangle order but different atlas
// islands. Share the clean lower roll without replacing the upper whisker roots.
// Evaluate before capturing the rest positions, in the centered frame (mm).
function ramp(a,b,x){
 const t=Math.min(1,Math.max(0,(x-a)/(b-a)))
 return t*t*(3-2*t)
}
export function lowerLipWeight(x,y,z){
 const side=Math.abs(x)
 const stop=1581.5-3.8*ramp(11,23,side)
 return ramp(22,14,side)*ramp(95,104,z)*ramp(1565,1571,y)*ramp(stop,stop-4,y)
}

// Exported for the WebGL and WebGPU comparison.
export function blendAtlas(material,cleanMap){
 // The same blend for WebGPU. Keep the numbers in step with the shader below.
 const lip=t=>t.attribute('lipUV','vec3')
 addNodeEdit(material,{
  stage:'map',
  color:(t,rgb)=>t.mix(rgb,t.texture(cleanMap,lip(t).xy).rgb,lip(t).z),
  roughness:(t,value)=>t.mix(value,.62,lip(t).z),
  normal:(t,mapped,surface)=>t.mix(mapped,surface,lip(t).z).normalize()
 })
 const previous=material.onBeforeCompile
 const key=material.customProgramCacheKey()
 material.onBeforeCompile=function(shader,renderer){
   previous.call(this,shader,renderer)
   shader.uniforms.lowerLipAtlas={value:cleanMap}
   shader.vertexShader='attribute vec3 lipUV; varying vec3 vLipUV;\n'+shader.vertexShader
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvLipUV=lipUV;')
   // Blend the two albedos before multiplying by the user's skin tone.
   // Suppress the old normal-map fold in the same band as the clean shader.
   shader.fragmentShader='uniform sampler2D lowerLipAtlas; varying vec3 vLipUV;\n'+shader.fragmentShader
    .replace('#include <map_fragment>',`
      #include <map_fragment>
      if(vLipUV.z>0.) diffuseColor.rgb=mix(diffuseColor.rgb,
        texture2D(lowerLipAtlas,vLipUV.xy).rgb,vLipUV.z);
    `)
    .replace('#include <normal_fragment_maps>',`
      vec3 lipSurfaceNormal=normal;
      #include <normal_fragment_maps>
      normal=normalize(mix(normal,lipSurfaceNormal,vLipUV.z));
    `)
    .replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.62,vLipUV.z);
    `)
 }
 material.customProgramCacheKey=()=>key+'-lower-lip'
}

// Only the original-shape export predates the paired lip seam pass. The
// verified A, T and relaxed meshes share these exact face corners. Address
// corners rather than vertex numbers because the two UV layouts split them
// differently. Leave the true mouth opening and expression topology alone.
function repairOriginal(g,clean){
 const joins=[[198522,204806],[202706,199493],[205804,214780],[205771,209120],
   [206266,214783],[200928,207092],[214828,211048],[208597,214825]]
 const point=new Vector3(),other=new Vector3()
 for(const geo of [g,clean]){
   const p=geo.attributes.position
   for(const [i,j] of joins){
     const a=geo.index.getX(i),b=geo.index.getX(j)
     point.fromBufferAttribute(p,a)
     other.fromBufferAttribute(p,b)
     if(point.distanceTo(other)>.00016)throw Error('Unexpected original lip seam.')
     point.lerp(other,.5)
     p.setXYZ(a,point.x,point.y,point.z)
     p.copyAt(b,p,a)
   }
 }
 // Two thin triangles and four split edges sample unpainted atlas islands.
 // Their coincident neighbors have valid UVs in the continuous skin island.
 const {uv,position}=clean.attributes
 const islands=[
   [[45609,45608],[13670,13668],[45049,45048]],
   [[45784,45783],[45474,45471],[46967,46966]],
   [[45053,45052],[13578,13577],[47217,46805]],
   [[45596,45597],[13278,13279],[48059,45882]],
   [[45801,45800],[13979,13978],[48057,47071]],
   [[46186,46185],[46567,46565],[48147,47323]]
 ]
 for(const [a,b] of islands.flat()){
   if(!point.fromBufferAttribute(position,a).equals(other.fromBufferAttribute(position,b)))
     throw Error('Unexpected original lip texture coordinates.')
   uv.copyAt(a,uv,b)
 }
 // Two of the joined points still meet the middle of a long edge. Split
 // the neighboring triangle there and reuse the sliver on its other half,
 // so the skin stays closed even when viewed along the lip in profile.
 for(const geo of [g,clean]){
   const index=geo.index.array
   for(const [face,sliver,corner] of [[198549,204804,198522],[60339,202704,199493]]){
     const mid=index[corner]
     index[sliver]=mid
     index[sliver+1]=index[face+1]
     index[sliver+2]=index[face+2]
     index[face+1]=mid
   }
   geo.index.needsUpdate=true
 }
}

export function matchLowerLip(group,preset){
 const head=group.getObjectByName('Head'),bare=group.getObjectByName('BareHead')
 const g=head.geometry, clean=bare.geometry
 if(g.hasAttribute('lipUV'))return
 if(g.index.count!==clean.index.count)throw Error('The two Brandon face surfaces do not match.')
 repairCornerAtlas(g,clean,preset)
 if(preset==='previous')repairOriginal(g,clean)
 const {position}=g.attributes
 const weights=new Float32Array(position.count)
 for(let i=0;i<position.count;i++){
   const h=position.getY(i)
   if(h<=1.565||h>=1.600)continue
   const x=position.getX(i)*1000,y=h*1000,z=position.getZ(i)*1000
   weights[i]=Math.max(lowerLipWeight(x,y,z),cornerWeight(x,y,z))
 }

 // A vertex can correspond to several clean UVs, one per island. Duplicate
 // only the necessary corners and preserve the original index order.
 const indices=g.index.array.slice(),pairs=new Map(),extra=[]
 const assigned=new Int32Array(position.count).fill(-1)
 for(let i=0;i<indices.length;i+=3){
   if(!(weights[indices[i]]||weights[indices[i+1]]||weights[indices[i+2]]))continue
   for(let j=i;j<i+3;j++){
     const a=indices[j],b=clean.index.getX(j)
     if(assigned[a]===-1)assigned[a]=b
     if(assigned[a]===b)continue
     const pair=a*clean.attributes.position.count+b
     if(!pairs.has(pair)){
       pairs.set(pair,position.count+extra.length)
       extra.push([a,b])
     }
     indices[j]=pairs.get(pair)
   }
 }
 const count=position.count+extra.length
 if(count>=65535&&indices.BYTES_PER_ELEMENT===2)throw Error('Invalid Brandon lip indices.')
 for(const [name,attr] of Object.entries(g.attributes)){
   const array=new attr.array.constructor(count*attr.itemSize)
   array.set(attr.array)
   const copy=new BufferAttribute(array,attr.itemSize,attr.normalized)
   for(let k=0;k<extra.length;k++)copy.copyAt(position.count+k,attr,extra[k][0])
   g.setAttribute(name,copy)
 }
 const uv=new BufferAttribute(new Float32Array(count*3),3)
 const p=new Vector3(),n=new Vector3()
 for(let i=0;i<count;i++){
   const a=i<position.count?i:extra[i-position.count][0]
   const b=i<position.count?assigned[i]:extra[i-position.count][1]
   if(b===-1)continue
   const w=weights[a]
   uv.setXYZ(i,clean.attributes.uv.getX(b),clean.attributes.uv.getY(b),w)
   if(!w)continue
   for(const key of ['position','normal']){
     const target=g.attributes[key]
     p.fromBufferAttribute(target,i).lerp(n.fromBufferAttribute(clean.attributes[key],b),w)
     if(key==='normal')p.normalize()
     target.setXYZ(i,p.x,p.y,p.z)
   }
 }
 g.setIndex(new BufferAttribute(indices,1))
 g.setAttribute('lipUV',uv)
 g.computeBoundingSphere()
 g.computeBoundingBox()
 blendAtlas(head.material,bare.material.map)
}
