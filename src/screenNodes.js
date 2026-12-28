// The two full-screen effects for WebGPU: the film finish (filmFinish.js) and
// the portrait depth of field (scanFocus.js). Same interfaces as those files,
// same numbers: keep them in step. Loaded only when WebGPU is in use.
import {DepthTexture,FramebufferTexture,HalfFloatType,LinearFilter,LinearSRGBColorSpace,NoBlending,NoToneMapping,Vector2,Vector3,Vector4} from 'three'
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
