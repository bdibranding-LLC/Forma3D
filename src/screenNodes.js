// The two full-screen effects for WebGPU: the film finish (filmFinish.js) and
// the portrait depth of field (scanFocus.js). Same interfaces as those files,
// same numbers: keep them in step. Loaded only when WebGPU is in use.
import {AgXToneMapping,DepthTexture,FramebufferTexture,HalfFloatType,LinearFilter,LinearSRGBColorSpace,Matrix3,NoBlending,NoToneMapping,SRGBColorSpace,Vector2,Vector3,Vector4} from 'three'
import {MeshBasicNodeMaterial,QuadMesh,RenderTarget} from 'three/webgpu'
import * as t from 'three/tsl'
import {focusLens} from './scanFocus.js'

const luma=t.vec3(.2126,.7152,.0722)
// WebGL counts pixel rows from the bottom. The noise patterns use that count.
const pixelFromBottom=()=>t.vec2(t.screenCoordinate.x,t.screenSize.y.sub(t.screenCoordinate.y))
// Writes its colour and alpha straight to the target, like the WebGL shaders.
function screenMaterial(colorNode){
 const material=new MeshBasicNodeMaterial({depthTest:false,depthWrite:false,transparent:true,blending:NoBlending})
 material.colorNode=colorNode
 return material
}

export function filmFinish(renderer){
 const size=new Vector2()
 const values={clock:{value:0},grain:{value:0},vig:{value:0},bend:{value:0},mono:{value:0}}
 const number=name=>t.reference('value','float',values[name])
 const tint=new Vector3(1,1,1)
 let frame=new FramebufferTexture(1,1),material,quad,mapping
 const source=t.texture(frame)
 // Three's WebGPU renderer hands back the frame as it was before tone mapping.
 // The effect works on display colours, so the same transform is applied here.
 function build(){
 const d=t.uv().sub(.5),r2=t.dot(d,d),bend=number('bend')
 const at=d.mul(bend.mul(r2).add(1)).div(t.max(0,bend).mul(.5).add(1)).add(.5)
 // WebGL blends neighbouring display pixels when the lens bends the frame.
 // Blending before the transform would brighten every hard edge instead.
 const texels=t.vec2(t.textureSize(source)),spot=at.mul(texels).sub(.5),part=t.fract(spot)
 const shown=(x,y)=>t.renderOutput(source.sample(t.floor(spot).add(t.vec2(x+.5,y+.5)).div(texels)),
  renderer.toneMapping,renderer.outputColorSpace)
 const px=t.mix(t.mix(shown(0,0),shown(1,0),part.x),t.mix(shown(0,1),shown(1,1),part.x),part.y)
 let rgb=t.mix(px.rgb,t.vec3(t.dot(px.rgb,luma)),number('mono'))
 rgb=rgb.mul(t.uniform(tint)).mul(t.float(1).sub(number('vig').mul(r2)))
 const q0=t.fract(t.vec3(pixelFromBottom(),number('clock')).mul(t.vec3(.1031,.1030,.0973)))
 const q=q0.add(t.dot(q0,q0.yzx.add(33.33)))
 const n=t.fract(q.x.add(q.y).mul(q.z)).sub(.5)
 rgb=rgb.add(number('grain').mul(.13).mul(n).mul(px.a))
 return screenMaterial(t.vec4(t.clamp(rgb,t.vec3(0),t.vec3(px.a)),px.a))
 }
 function apply(c,seconds){
  if(!c?.enabled)return
  renderer.getDrawingBufferSize(size)
  if(frame.image.width!==size.x||frame.image.height!==size.y){
   frame.dispose()
   frame=source.value=new FramebufferTexture(size.x,size.y)
   frame.magFilter=frame.minFilter=LinearFilter
  }
  renderer.copyFramebufferToTexture(frame)
  tint.fromArray(({amber:[1.075,1,.91],blue:[.91,.99,1.08],silver:[.97,.99,1.02]})[c.grade]??[1,1,1])
  values.mono.value=c.grade==='silver'?.84:0
  values.clock.value=Math.floor(seconds*24)
  values.grain.value=c.grain
  values.bend.value=c.distortion*.36
  values.vig.value=c.vignette
  const {toneMapping,outputColorSpace}=renderer
  if(!material||mapping!==toneMapping+'|'+outputColorSpace){
   material?.dispose()
   material=build()
   quad=new QuadMesh(material)
   mapping=toneMapping+'|'+outputColorSpace
  }
  // The shader's result is already tone mapped and encoded for the display.
  renderer.toneMapping=NoToneMapping
  renderer.outputColorSpace=LinearSRGBColorSpace
  try{quad.render(renderer)}
  finally{renderer.toneMapping=toneMapping;renderer.outputColorSpace=outputColorSpace}
 }
 return {apply,dispose(){frame.dispose();material?.dispose()}}
}

export function scanFocus(renderer){
 const size=new Vector2(),pixel=new Vector2(),lens=new Vector4()
 let target,material,quad
 function build(){
  const color=t.texture(target.texture),depth=t.texture(target.depthTexture)
  const px=t.uniform(pixel),l=t.uniform(lens)
  // Sampled at a fixed level so the lookups can sit inside the branches below.
  const read=uv=>color.sample(uv).level(0)
  const coc=uv=>{
   const z=depth.sample(uv).level(0).r
   return t.float(1).sub(z).mul(l.x).add(z.mul(l.y)).sub(l.z).mul(l.w)
  }
  return t.Fn(()=>{
   const st=t.uv()
   const center=read(st).toVar()
   const blur=coc(st).toVar(),radius=t.min(blur.abs(),18).toVar()
   // Resolve high-frequency hair highlights with a small tent filter.
   t.If(radius.lessThan(1.5),()=>{
    const sum=center.mul(1.6).toVar(),norm=t.float(1.6).toVar()
    for(let j=0;j<4;j++){
     const tap=st.add(px.mul(t.vec2(j<2?-.68:.68,j===0||j===2?-.68:.68)))
     const matchDepth=t.float(1).sub(t.smoothstep(.6,1.5,coc(tap).sub(blur).abs()))
     sum.addAssign(read(tap).mul(matchDepth))
     norm.addAssign(matchDepth)
    }
    center.assign(t.mix(center,sum.div(norm),t.float(1).sub(t.smoothstep(.08,.46,t.dot(center.rgb,luma)))))
   })
   const result=center.toVar()
   t.If(radius.greaterThan(.65),()=>{
    // Rotate a sunflower disk per pixel to break up repeated highlights.
    const angle=t.fract(t.fract(t.dot(pixelFromBottom(),t.vec2(.06711,.005837))).mul(52.982)).mul(6.2831853)
    const axis=t.vec2(t.cos(angle),t.sin(angle)).toVar()
    const total=center.toVar(),count=t.float(1).toVar()
    for(let i=0;i<24;i++){
     const span=radius.mul(Math.sqrt((i+.5)/24))
     const tap=st.add(axis.mul(px).mul(span))
     axis.assign(t.vec2(axis.x.mul(-.737369).sub(axis.y.mul(.67549)),axis.x.mul(.67549).sub(axis.y.mul(.737369))))
     // A sample has to be on this side of focus and its own blur disk
     // must reach the destination.
     const support=t.sign(blur).mul(coc(tap))
     const weight=t.smoothstep(t.max(.5,span.sub(.75)),span.add(.75),support)
     total.addAssign(read(tap).mul(weight))
     count.addAssign(weight)
    }
    result.assign(t.mix(center,total.div(count),t.smoothstep(.65,1.5,radius)))
   })
   return result
  })()
 }
 function render(camera,pose,draw){
  renderer.getDrawingBufferSize(size)
  if(!size.x||!size.y||renderer.getRenderTarget())return draw()
  const scale=size.x*size.y<=540000&&Math.max(size.x,size.y)*2<=8192?2:1
  if(!target||target.width!==size.x*scale||target.height!==size.y*scale){
   target?.dispose()
   material?.dispose()
   target=new RenderTarget(size.x*scale,size.y*scale,{type:HalfFloatType,samples:4,
    magFilter:LinearFilter,minFilter:LinearFilter,
    depthTexture:new DepthTexture(size.x*scale,size.y*scale)})
   // The renderer tone maps and encodes this pass itself on the way to the screen.
   material=screenMaterial(build())
   quad=new QuadMesh(material)
  }
  pixel.set(1/size.x,1/size.y)
  focusLens(camera,pose,size.y,lens)
  renderer.setRenderTarget(target)
  try{draw()}finally{renderer.setRenderTarget(null)}
  quad.render(renderer)
 }
 return {render,dispose(){target?.dispose();material?.dispose()}}
}

// WebGL mixes fog into the finished display colour, using the fog colour's
// stored numbers as they are. Three's WebGPU renderer mixes fog earlier, before
// tone mapping, which reads much thicker. This fog does the WebGL sum and then
// undoes the display transform, so the renderer's own transform lands on it.
// Only for AgX with sRGB output, the editor's look; otherwise three's fog stays.
const inset=[.856627153315983,.137318972929847,.11189821299995,.0951212405381588,.761241990602591,.0767994186031903,.0482516061458583,.101439036467562,.811302368396859]
const outset=[1.1271005818144368,-.1413297634984383,-.14132976349843826,-.11060664309660323,1.157823702216272,-.11060664309660294,-.016493938717834573,-.016493938717834257,1.2519364065950405]
const toWide=[.6274,.0691,.0164,.3293,.9195,.0880,.0433,.0113,.8956],toNarrow=[1.6605,-.1246,-.0182,-.5876,1.1329,-.1006,-.0728,-.0083,1.1187]
const matrix=e=>t.mat3(t.vec3(e[0],e[1],e[2]),t.vec3(e[3],e[4],e[5]),t.vec3(e[6],e[7],e[8]))
const inverse=e=>matrix(new Matrix3().fromArray(e).invert().elements)
const minEv=-12.47393,maxEv=4.026069
// AgX's contrast curve, as three writes it.
const curve=x=>{
 const x2=x.mul(x),x4=x2.mul(x2)
 return x4.mul(x2).mul(15.5).sub(x4.mul(x).mul(40.14)).add(x4.mul(31.96)).sub(x2.mul(x).mul(6.868)).add(x2.mul(.4298)).add(x.mul(.1191)).sub(.00232)
}
// The linear colour that AgX and the sRGB output will show as `shown`, which is
// the wanted display colour with its sRGB curve removed.
// A shader function: the loop below needs one around it to be written out.
export const undoAgx=t.Fn(([shown,exposure])=>{
 const y=inverse(outset).mul(inverse(toNarrow).mul(shown).max(0).pow(1/2.2)).toVar()
 // The curve only rises, so halving the range finds where it gives y.
 const low=t.vec3(0).toVar(),high=t.vec3(1).toVar()
 t.Loop(14,()=>{
  const middle=low.add(high).mul(.5).toVar()
  const under=curve(middle).lessThan(y)
  low.assign(t.select(under,middle,low))
  high.assign(t.select(under,high,middle))
 })
 const light=t.exp2(low.add(high).mul(.5).mul(maxEv-minEv).add(minEv))
 return inverse(toWide).mul(inverse(inset).mul(light)).div(exposure)
})
// WebGL clears the frame to a background colour as it is, without tone
// mapping. Three's WebGPU renderer tone maps the background with the rest, so
// the colour is prepared to come out unchanged. Null when nothing needs undoing.
export function displayColor(renderer,color){
 if(renderer.toneMapping!==AgXToneMapping||renderer.outputColorSpace!==SRGBColorSpace)return null
 return t.vec4(undoAgx(t.vec3(t.reference('color','color',{color})),t.reference('toneMappingExposure','float',renderer)),1)
}
export function displayFog(renderer){
 const made=new WeakMap()
 const exposure=t.reference('toneMappingExposure','float',renderer)
 function build(fog){
  const color=t.reference('color','color',fog)
  const factor=fog.isFogExp2?t.densityFogFactor(t.reference('density','float',fog))
   :t.rangeFogFactor(t.reference('near','float',fog),t.reference('far','float',fog))
  return t.Fn(()=>{
   const shown=t.sRGBTransferOETF(t.agxToneMapping(t.output.rgb,exposure))
   const mixed=t.sRGBTransferEOTF(t.mix(shown,t.vec3(color),factor.toFloat()).clamp(0,1))
   const linear=undoAgx(mixed,exposure)
   // Nothing to undo where there is no fog: keep the colour exactly.
   return t.vec4(t.select(factor.toFloat().lessThanEqual(0),t.output.rgb,linear),t.output.a)
  })()
 }
 return fog=>{
  if(!fog||renderer.toneMapping!==AgXToneMapping||renderer.outputColorSpace!==SRGBColorSpace)return null
  if(!made.has(fog))made.set(fog,build(fog))
  return made.get(fog)
 }
}
