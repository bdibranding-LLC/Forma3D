import * as THREE from 'three'
import {assetURL} from './workspaceSession.js'
import {siteNames} from './piercings.js'
import {buildPiercing,pickPiercing} from './piercingMesh.js'
import {parsePiercingMesh,mountImportedPiece} from './piercingImport.js'
import {prepareLighting} from './studioLighting.js'
import {preparePiercingGroom,withPiercingGroom} from './piercingGroom.js'
import {prepareEarClearance} from './earClearance.js'
import {addNodeEdit} from './nodeEdits.js'

function surfaces(entry){
  return {head:entry.head,body:entry.group.getObjectByName('Torso')}
}

// The WebGPU versions of the three finishes below. Keep the numbers in step
// with the shaders. They share the view direction, blur and light panels.
const studioLights=new WeakMap()
function studioNodes(t,material,surface){
  const u=studioLights.get(material),light=name=>t.uniform(u[name].value)
  const eye=t.positionViewDirection,normal=t.normalView
  const blur=surface.roughness.mul(surface.roughness)
  function panel(reflected,dir,size,blurred){
    const tangent=t.cross(t.vec3(0,1,0),dir).normalize(),bitangent=t.cross(dir,tangent)
    const xy=t.vec2(t.dot(reflected,tangent),t.dot(reflected,bitangent)).abs()
    const edge=t.smoothstep(size.sub(.04),size.add(.04).add(blurred),xy)
    return edge.x.oneMinus().mul(edge.y.oneMinus()).mul(t.smoothstep(.4,.8,t.dot(reflected,dir)))
  }
  return {light,eye,normal,blur,panel}
}
function polishNodes(material,uniforms){
  studioLights.set(material,uniforms)
  addNodeEdit(material,{stage:'surface',light(t,lit,surface){
    const {light,eye,normal,blur,panel}=studioNodes(t,material,surface)
    const reflected=t.reflect(eye.negate(),normal)
    let spec=t.mix(t.vec3(.11),surface.rgb,surface.metalness)
    spec=t.mix(spec,t.vec3(1),t.dot(normal,eye).clamp(0,1).oneMinus().pow(5))
    const studio=t.mix(light('groundLight'),light('skyLight'),reflected.y.mul(.5).add(.5))
    const highlights=light('keyLight').mul(panel(reflected,light('keyDirection'),t.vec2(.33,.48),blur))
      .add(light('fillLight').mul(1.7).mul(panel(reflected,light('fillDirection'),t.vec2(.16,.49),blur)))
      .add(light('rimLight').mul(panel(reflected,light('rimDirection'),t.vec2(.19,.57),blur)))
    return lit.add(spec.mul(studio.add(highlights.mul(2.3).div(blur.mul(10).add(1)))))
  }})
}
function discNodes(material,diameter){
  addNodeEdit(material,{stage:'surface',light(t,lit,surface){
    const {light,eye,normal,blur}=studioNodes(t,material,surface)
    // normalMatrix * offset, without the normalising that transformNormalToView adds.
    const flat=t.vec3(t.positionGeometry.xy.div(diameter*.0005),0)
    const offset=t.cameraViewMatrix.mul(t.vec4(t.modelNormalMatrix.mul(flat),0)).xyz
    const rolled=t.reflect(eye.negate(),normal.add(offset.mul(.16)).normalize())
    const stripe=t.dot(rolled,t.vec3(-.6,.8,0))
    const box=t.smoothstep(.01,blur.add(.19),stripe.sub(.56).abs()).oneMinus()
    return lit.add(box.mul(.18).add(.036).mul(light('keyLight').mul(.4).add(light('fillLight')))
      .mul(t.smoothstep(0,.6,rolled.z)).div(blur.mul(8).add(1)))
  }})
}
function gemNodes(material){
  addNodeEdit(material,{stage:'surface',light(t,lit,surface){
    const {light,eye,normal,panel}=studioNodes(t,material,surface)
    const local=t.attribute('gemPoint','vec3')
    const right=t.modelViewMatrix.mul(t.vec4(1,0,0,0)).xyz.normalize()
    const up=t.modelViewMatrix.mul(t.vec4(0,1,0,0)).xyz.normalize()
    const ray=t.refract(eye.negate(),normal,1/2.42)
    const hit=local.xy.add(t.vec2(t.dot(ray,right),t.dot(ray,up)).mul(local.z.add(.46)))
    const sector=Math.PI/8
    const index=t.atan(hit.y,hit.x.add(1e-6)).div(sector).floor()
    const a=index.add(.5).mul(sector)
    const facet=right.mul(a.cos()).add(up.mul(a.sin()))
    const beam=facet.add(eye.mul(t.mod(index,2).mul(.76).add(.32))).normalize()
    const lights=light('keyLight').mul(panel(beam,light('keyDirection'),t.vec2(.42,.53),.03))
      .add(light('fillLight').mul(panel(beam,light('fillDirection'),t.vec2(.42,.62),.03)))
      .add(light('rimLight').mul(panel(beam,light('rimDirection'),t.vec2(.29,.52),.03)))
    const bounce=t.mix(light('groundLight'),light('skyLight').mul(2),beam.y.mul(.5).add(.5)).add(lights.mul(2.6))
    return lit.mul(.68).add(surface.rgb.mul(bounce))
  }})
}

// Directional lights give tiny facets a point highlight. Reflect the
// footprint of the studio softboxes as well, using the live light preset.
export function polish(material,uniforms){
  polishNodes(material,uniforms)
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms)
    shader.fragmentShader=`
      uniform vec3 keyDirection,keyLight,fillDirection,fillLight,rimDirection,rimLight,skyLight,groundLight;
      float panel(vec3 reflected,vec3 dir,vec2 size,float blur){
        vec3 tangent=normalize(cross(vec3(0.,1.,0.),dir));
        vec3 bitangent=cross(dir,tangent);
        vec2 xy=abs(vec2(dot(reflected,tangent),dot(reflected,bitangent)));
        vec2 edge=smoothstep(size-0.04,size+0.04+blur,xy);
        return (1.-edge.x)*(1.-edge.y)*smoothstep(.4,.8,dot(reflected,dir));
      }
    `+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 eye=normalize(vViewPosition);
      vec3 reflected=reflect(-eye,normal);
      float blur=roughnessFactor*roughnessFactor;
      vec3 spec=mix(vec3(.11),diffuseColor.rgb,metalnessFactor);
      spec=mix(spec,vec3(1.),pow(1.-clamp(dot(normal,eye),0.,1.),5.));
      vec3 studio=mix(groundLight,skyLight,.5+.5*reflected.y);
      vec3 highlights=keyLight*panel(reflected,keyDirection,vec2(.33,.48),blur)
        +1.7*fillLight*panel(reflected,fillDirection,vec2(.16,.49),blur)
        +rimLight*panel(reflected,rimDirection,vec2(.19,.57),blur);
      outgoingLight+=spec*(studio+highlights*2.3/(1.+10.*blur));
      #include <opaque_fragment>
    `)
  }
}

// Even a black polished disc reflects the strip light across its face.
// The small radial change models the roll of the polish at the outer rim.
export function discFinish(material,diameter){
  discNodes(material,diameter)
  const applyPolish=material.onBeforeCompile
  material.customProgramCacheKey=()=>'forma-disc-finish'
  material.onBeforeCompile=shader=>{
    applyPolish(shader)
    shader.uniforms.discRadius={value:diameter*.0005}
    const varying='varying vec3 discOffset;\n'
    shader.vertexShader=varying+'uniform float discRadius;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      discOffset=normalMatrix*vec3(position.xy/discRadius,0.);
    `)
    shader.fragmentShader=varying+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 rolled=reflect(-eye,normalize(normal+.16*discOffset));
      float stripe=dot(rolled,vec3(-.6,.8,0.));
      float box=1.-smoothstep(.01,.19+blur,abs(stripe-.56));
      outgoingLight+=(.036+.18*box)*(.4*keyLight+fillLight)*smoothstep(0.,.6,rolled.z)/(1.+8.*blur);
      #include <opaque_fragment>
    `)
  }
}

// Approximate the return from the facets below the flat table. A refracted
// view ray selects a pavilion facet and samples the same studio lights as the
// metal. The highlights follow the camera, even on a sub-millimetre stone.
export function cutStone(material){
  gemNodes(material)
  const applyPolish=material.onBeforeCompile
  material.customProgramCacheKey=()=>'forma-cut-stone'
  material.onBeforeCompile=shader=>{
    applyPolish(shader)
    const varyings='varying vec3 gemLocal,gemRight,gemUp;\n'
    shader.vertexShader=varyings+'attribute vec3 gemPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      gemLocal=gemPoint;
      gemRight=normalize(modelViewMatrix[0].xyz);
      gemUp=normalize(modelViewMatrix[1].xyz);
    `)
    shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 ray=refract(-eye,normal,1./2.42);
      vec2 hit=gemLocal.xy+vec2(dot(ray,gemRight),dot(ray,gemUp))*(.46+gemLocal.z);
      float sector=PI/8.;
      float index=floor(atan(hit.y,hit.x+1.e-6)/sector);
      float a=sector*(index+.5);
      vec3 facet=cos(a)*gemRight+sin(a)*gemUp;
      vec3 beam=normalize(facet+eye*(.32+.76*mod(index,2.)));
      vec3 light=keyLight*panel(beam,keyDirection,vec2(.42,.53),.03)
                +fillLight*panel(beam,fillDirection,vec2(.42,.62),.03)
                +rimLight*panel(beam,rimDirection,vec2(.29,.52),.03);
      vec3 bounce=mix(groundLight,skyLight*2.,.5+.5*beam.y)+2.6*light;
      outgoingLight=.68*outgoingLight+diffuseColor.rgb*bounce;
      #include <opaque_fragment>
    `)
  }
}

// Orbit around the contact point rather than the entire character. A
// mirrored pair needs both attachment sites in view from the front.
export function piercingFrame(piece,entry,aspect){
  if(!piece||!entry?.head)return null
  const mounts=buildPiercing({...piece,style:'import'},surfaces(entry)).children
  const target=mounts[0].position.clone()
  const paired=mounts.length===2, ear=['helix','lobe'].includes(piece.site)
  const span=paired?target.distanceTo(mounts[1].position):0
  if(paired)target.lerp(mounts[1].position,.5)
  // Leave room below the lobe for the full charm, even at maximum length.
  if(piece.style==='cross')target.y-=(piece.size+piece.drop)*.00032
  const angle=paired?0:({lobe:63,helix:77,nostril:36,brow:21,lip:15}[piece.site]||0)
  const yaw=THREE.MathUtils.degToRad(angle)*(piece.side==='right'?-1:1)
  const direction=new THREE.Vector3(Math.sin(yaw),piece.site==='septum' ? -.08 : 0,Math.cos(yaw)).normalize()
  const height=Math.max(piece.site==='navel' ? .15 : ear ? .123 : .108,piece.size*.004)
  const width=Math.max(ear ? .096 : .084,span+.052,piece.size*.0035)
  return {target,direction,span:Math.max(height,width/aspect)}
}

// Temporary visibility is scoped to this frame. Never touch material state,
// the user's clothing flags, hair, or the source surfaces for attachment.
export function inspectPiercing(control,entry,entries,groom,render){
  if(!control?.showSkin||!entry?.group)return withPiercingGroom(entry,render)
  const {site}=control.piece
  const hidden=[]
  function hide(object){
    if(object?.visible){hidden.push(object);object.visible=false}
  }
  const find=name=>entry.group.getObjectByName(name)
  if(site==='navel'){
    hide(find('Shirt'))
    for(const e of entries.values())if(e.part?.kind==='Top')hide(e.group)
  }else if(site==='lobe'||site==='helix'){
    hide(groom)
    for(let i=1;i<=4;i++)hide(find('Hair_'+i))
  }else if(site==='lip'){
    hide(entry.fibers)
    hide(find('Beard'))
    hide(find('BeardUndercoat'))
  }
  try{return withPiercingGroom(entry,render)}finally{for(const obj of hidden)obj.visible=true}
}

export function createPiercingPreview({canvas,camera,models,studio,disposeModel,draw,notice}){
  const pieces=new Map(), imports=new Map(), ray=new THREE.Raycaster()
  let control,base,pressed,miss=''
  function drop(id){
    const record=pieces.get(id)
    if(record?.group){
      models.remove(record.group)
      disposeModel(record.group)
      studio.invalidate()
    }
    pieces.delete(id)
  }
  function release(key){
    const resource=imports.get(key)
    resource.controller.abort()
    resource.geo?.dispose()
    imports.delete(key)
  }
  function request(key){
    const controller=new AbortController()
    const resource={controller}
    imports.set(key,resource)
    fetch(assetURL(key),{signal:controller.signal}).then(async response=>{
      if(!response.ok)throw Error('The imported piercing could not be opened.')
      const geo=await parsePiercingMesh(await response.arrayBuffer(),key.split('.').at(-1))
      if(controller.signal.aborted)return geo.dispose()
      resource.geo=geo
    }).catch(error=>{resource.error=error.message}).finally(()=>{
      if(!controller.signal.aborted)draw()
    })
    return resource
  }

  function samePoint(){
    const selected=pieces.get(control?.piece.id)?.group
    if(!selected)return false
    for(const {group} of pieces.values()){
      if(!group||group===selected)continue
      for(const a of group.children)for(const b of selected.children){
        if(a.position.distanceToSquared(b.position)<.0003**2)return true
      }
    }
    return false
  }
  function sync(state,entry,groom){
    const next=state.piercingControl
    if(control?.piece?.id!==next?.piece?.id||control?.picking!==next?.picking||
        control?.piece?.site!==next?.piece?.site||entry!==base){
      pressed=null
      miss=''
    }
    if(control?.showSkin!==next?.showSkin||control?.piece?.site!==next?.piece?.site)studio.invalidate()
    control=next
    base=entry
    if(control?.picking)canvas.style.cursor='crosshair'
    else if(canvas.style.cursor==='crosshair')canvas.style.cursor='grab'
    const list=state.piercings
    for(const id of pieces.keys())if(!entry?.head||!list.some(p=>p.id===id))drop(id)
    for(const key of imports.keys())if(!list.some(p=>p.piercingKey===key))release(key)
    let error='',loading=false
    if(entry?.head&&list.length){
      const skin=surfaces(entry)
      for(const piece of list){
        const surface=piece.site==='navel'?skin.body:skin.head
        const stamp=JSON.stringify([piece,surface?.id,surface?.geometry.attributes.position.version,state.wire])
        let rec=pieces.get(piece.id)
        if(rec?.stamp!==stamp){
          drop(piece.id)
          rec={stamp}
          pieces.set(piece.id,rec)
        }
        if(!rec.group&&!rec.error){
          try{
            let custom
            if(piece.style==='import'){
              const resource=imports.get(piece.piercingKey)||request(piece.piercingKey)
              if(resource.error)throw Error(resource.error)
              if(!resource.geo){loading=true;continue}
              custom=resource.geo
            }
            const group=buildPiercing(piece,skin)
            if(custom)mountImportedPiece(group,piece,custom)
            prepareLighting(group,false,studio.uniforms)
            group.traverse(node=>{
              if(!node.isMesh)return
              node.material.wireframe=!!state.wire
              polish(node.material,studio.uniforms)
              if(node.geometry.hasAttribute('gemPoint'))cutStone(node.material)
            })
            if(piece.style==='disc'||piece.style==='bezel'){
              for(const side of group.children)discFinish(side.getObjectByName('Metal').material,piece.size)
            }
            rec.group=group
            models.add(group)
            studio.invalidate()
          }catch(e){rec.error=e.message}
        }
        if(rec.error)error=rec.error
      }
    }
    if(preparePiercingGroom(entry,pieces))studio.invalidate()
    if(prepareEarClearance(groom,pieces))studio.invalidate()
    if(list.length)canvas.dataset.piercings=error?'error':loading||!entry?.head?'loading':'ready'
    else delete canvas.dataset.piercings
    notice(error||miss||(loading?'Loading piercing…':
      !control?.picking&&samePoint()?'Two pieces share this point. Use Position to separate them.':''))
  }
  // OrbitControls still handles drags and zoom. Only a deliberate tap
  // while placing is allowed to replace the saved surface location.
  function down(e){
    pressed=control?.picking&&e.isPrimary&&e.button===0?{x:e.clientX,y:e.clientY,id:e.pointerId}:null
  }
  function move(e){
    if(pressed&&Math.hypot(e.clientX-pressed.x,e.clientY-pressed.y)>5)pressed=null
  }
  function up(e){
    move(e)
    if(!pressed||pressed.id!==e.pointerId||!control?.picking||!base?.head)return
    pressed=null
    const r=canvas.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height),camera)
    const patch=pickPiercing(control.piece,surfaces(base),ray)
    if(patch){miss='';control.onPick?.(patch)}
    else miss='Choose a point closer to the '+siteNames[control.piece.site].toLowerCase()+'.'
    draw()
  }
  function escape(e){
    if(e.key==='Escape'&&control?.picking){e.preventDefault();control.onCancel?.()}
  }
  const events={pointerdown:down,pointermove:move,pointerup:up,pointercancel:()=>{pressed=null}}
  for(const [key,fn] of Object.entries(events))canvas.addEventListener(key,fn,true)
  window.addEventListener('keydown',escape,true)
  function dispose(){
    for(const [key,fn] of Object.entries(events))canvas.removeEventListener(key,fn,true)
    window.removeEventListener('keydown',escape,true)
    for(const id of pieces.keys())drop(id)
    for(const key of imports.keys())release(key)
  }
  return {sync,dispose}
}
