// The studio eye for WebGPU. WebGPU ignores the shader edits the WebGL path
// makes in studioLighting.js (cornea) and irisColor.js (tint), so the same two
// effects are written here as nodes. Keep the numbers in step with those files.
// Loaded only when WebGPU is in use.
import {Vector4} from 'three'
import {MeshStandardNodeMaterial} from 'three/webgpu'
import {uniform,uv,vec2,vec3,float,dot,mix,distance,smoothstep,reflect,materialColor,materialEmissive,normalView,positionViewDirection} from 'three/tsl'

const luma=vec3(.2126,.7152,.0722)

export function eyeMaterial(source,lights){
 const material=new MeshStandardNodeMaterial()
 // Takes the maps, colour and surface settings of the original.
 material.copy(source)
 material.name=source.name
 material.roughness=.31

 // Iris tint: w is 0 until a colour is chosen. Same masks as irisColor.js.
 const tint=uniform(new Vector4(0,0,0,0))
 const radial=distance(uv(),vec2(.5))
 const lightness=dot(materialColor.rgb,luma)
 const mask=smoothstep(.061,.076,radial)
  .mul(float(1).sub(smoothstep(.217,.239,radial)))
  .mul(float(1).sub(smoothstep(.32,.60,lightness)))
 const fibers=tint.xyz.mul(lightness.div(.115))
 material.colorNode=mix(materialColor.rgb,fibers,mask.mul(.92).mul(tint.w))

 // The two softboxes seen in the cornea. The light values are shared with the
 // WebGL path, so a lighting change reaches both.
 const ray=reflect(positionViewDirection.negate(),normalView)
 const keySpot=smoothstep(.965,.989,dot(ray,uniform(lights.keyDirection.value)))
 const fillSpot=smoothstep(.954,.99,dot(ray,uniform(lights.fillDirection.value)))
 material.emissiveNode=materialEmissive
  .add(uniform(lights.keyLight.value).mul(keySpot).mul(.58))
  .add(uniform(lights.fillLight.value).mul(fillSpot).mul(.28))

 // applyIrisColor() writes the tint here, as it does for the WebGL material.
 material.formaIrisTint=tint
 return material
}
