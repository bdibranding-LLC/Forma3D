import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import * as THREE from 'three'
import {addNodeEdit,removeNodeEdit,nodeEdits,copyNodeEdits,sourceMaterial} from '../src/nodeEdits.js'
import {polish,discFinish,cutStone} from '../src/piercingPreview.js'
import {previewOptics,setEyeColor} from '../src/portraitOptics.js'
import {surfaceWeather} from '../src/weatherSurfaces.js'
import {previewDiffusion} from '../src/portraitDiffusion.js'
import {createHairDye} from '../src/strandColor.js'
import {lightUniforms,prepareLighting} from '../src/studioLighting.js'
import {prepareMeshyReference} from '../src/meshyReferenceMaterial.js'
import {scalpShading} from '../src/scalpShading.js'

const standard=options=>new THREE.MeshStandardMaterial(options)

test('node edits are listed per material, copied to clones on request, and need a known stage',()=>{
 const a=standard(),b=standard(),edit={stage:'map',color:(t,rgb)=>rgb}
 assert.deepEqual(nodeEdits(a),[])
 addNodeEdit(a,edit)
 assert.deepEqual(nodeEdits(a),[edit])
 assert.deepEqual(nodeEdits(a.clone()),[],'clone() alone does not carry the list')
 copyNodeEdits(a,b)
 addNodeEdit(b,{stage:'dye'})
 assert.equal(nodeEdits(b).length,2)
 assert.equal(nodeEdits(a).length,1,'the copy is independent')
 assert.throws(()=>addNodeEdit(a,{stage:'late'}),/Unknown shader stage/)
})

test('the builder runs edits in shader order: by stage, newest first within a stage',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const source=standard({name:'Head',map:new THREE.Texture(),vertexColors:true}),order=[]
 const mark=(stage,name,parts)=>addNodeEdit(source,{stage,
  ...(parts.includes('c')&&{color:(t,rgb,shared)=>{order.push('color '+name);shared.seen=name;return rgb}}),
  ...(parts.includes('r')&&{roughness:(t,value,shared)=>{order.push('rough '+name+' shared '+shared.seen);return value}}),
  ...(parts.includes('n')&&{normal:(t,mapped,surface)=>{order.push('normal '+name);return t.mix(mapped,surface,.5)}})})
 mark('color','hairline','cr');mark('map','cheek','crn');mark('dye','dye','c');mark('map','lip','crn')
 const material=nodeMaterial(source)
 assert.deepEqual(order,['color lip','color cheek','color hairline','color dye',
  'rough lip shared lip','rough cheek shared cheek','rough hairline shared hairline','normal lip','normal cheek'])
 assert.equal(material.isMeshStandardNodeMaterial,true)
 assert.equal(material.name,'Head')
 assert.equal(material.map,source.map)
 assert.ok(material.colorNode&&material.roughnessNode&&material.normalNode)
 assert.equal(material.vertexColors,false,'vertex colours are multiplied inside the colour node instead')
 assert.equal(source.vertexColors,true,'the WebGL material is untouched')
})

test('a material with no edits becomes a plain node material, and cloth keeps its sheen',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const plain=nodeMaterial(standard({name:'Shoe',vertexColors:true}))
 assert.equal(plain.colorNode,null)
 assert.equal(plain.vertexColors,true)
 const cloth=nodeMaterial(new THREE.MeshPhysicalMaterial({sheen:.025}))
 assert.equal(cloth.isMeshPhysicalNodeMaterial,true)
 assert.equal(cloth.sheen,.025)
})

test('hair, beard, reference skin and scalp shading each describe a WebGPU version that builds',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const mesh=(name,options={})=>{const m=new THREE.Mesh(new THREE.SphereGeometry(1,8,6),standard({name,...options}));m.name=name;return m}
 const dye=createHairDye(),hair=mesh('Hair_1',{vertexColors:true})
 dye.attach('brandon',hair)
 dye.attach('upload.glb',mesh('Hair_2'))
 assert.equal(nodeEdits(hair.material).length,1)
 assert.ok(nodeMaterial(hair.material).colorNode)

 const group=new THREE.Group(),beard=mesh('Beard',{vertexColors:true}),under=mesh('BeardUndercoat')
 group.add(beard,under)
 prepareLighting(group,true,lightUniforms(),createHairDye())
 assert.deepEqual(nodeEdits(beard.material).map(e=>e.stage),['color','dye'])
 assert.deepEqual(nodeEdits(under.material).map(e=>e.stage),['dye'])
 assert.ok(nodeMaterial(beard.material).colorNode)

 const reference=mesh('Head_Meshy',{map:new THREE.Texture(),normalMap:new THREE.Texture()}),holder=new THREE.Group()
 reference.geometry.setAttribute('_skin_cleanup',new THREE.BufferAttribute(new Float32Array(reference.geometry.attributes.position.count*2),2))
 holder.add(reference)
 prepareMeshyReference(holder)
 const skin=nodeMaterial(reference.material)
 assert.ok(skin.colorNode&&skin.normalNode)
 assert.equal(skin.roughnessNode,null)

 const head=mesh('Head',{map:new THREE.Texture()}),original=head.material
 addNodeEdit(original,{stage:'map',color:(t,rgb)=>rgb})
 const scalp=scalpShading(head,dye,new THREE.Matrix4())
 scalp.apply(new Float32Array([0,1.6,0]))
 assert.notEqual(head.material,original)
 assert.deepEqual(nodeEdits(head.material).map(e=>e.stage),['map','color'],'the shaded copy keeps the edits of the original')
 const shaded=nodeMaterial(head.material)
 assert.ok(shaded.colorNode&&shaded.roughnessNode)
 scalp.dispose()
 assert.equal(head.material,original)
})

test('surface edits run last, can change position, opacity and the lit colour, and can be removed',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const source=standard({name:'Glass',transparent:true,opacity:.4}),order=[]
 const rain=addNodeEdit(source,{stage:'surface',
  position:(t,local)=>{order.push('position');return local},
  alpha:(t,value)=>{order.push('alpha');return value},
  roughness:(t,value)=>{order.push('rough rain');return value},
  light:(t,lit,surface)=>{order.push('light rain '+Object.keys(surface));return lit}})
 addNodeEdit(source,{stage:'map',roughness:(t,value)=>{order.push('rough skin');return value},light:(t,lit)=>{order.push('light skin');return lit.mul(.5)}})
 const material=nodeMaterial(source)
 assert.deepEqual(order,['position','alpha','rough skin','rough rain','light rain rgb,roughness,metalness','light skin'])
 assert.ok(material.positionNode&&material.colorNode&&material.outputNode&&material.opacityNode)
 assert.equal(sourceMaterial(material),source)
 assert.equal(sourceMaterial(source),source)
 removeNodeEdit(source,rain)
 assert.equal(nodeEdits(source).length,1)
 const dry=nodeMaterial(source)
 assert.equal(dry.positionNode,null)
 assert.equal(dry.opacityNode,null)
})

test('jewelry finishes, eye optics and rain each describe a WebGPU version that builds',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const metal=standard({name:'Metal',metalness:1}),gem=standard({name:'Gem'}),lights=lightUniforms()
 polish(metal,lights);discFinish(metal,8)
 polish(gem,lights);cutStone(gem)
 assert.equal(nodeEdits(metal).length,2)
 assert.ok(nodeMaterial(metal).outputNode)
 assert.ok(nodeMaterial(gem).outputNode)

 const eye=new THREE.Group()
 for(const name of ['Pupil','Sclera']){
  const material=standard({name});material.userData={formaOptics:'eye-v1',formaIrisTint:[.3,.2,.1]}
  eye.add(new THREE.Mesh(new THREE.SphereGeometry(1,8,6),material))
 }
 previewOptics(eye)
 const [pupil,sclera]=eye.children.map(mesh=>mesh.material)
 const seen=nodeMaterial(pupil)
 assert.ok(seen.colorNode)
 assert.ok(nodeMaterial(sclera).roughnessNode)
 // The colour reaches the shared tint when the mesh carries the WebGPU material.
 eye.children[0].material=seen
 previewOptics(eye)
 assert.equal(nodeEdits(seen).length,0,'the WebGPU material is not prepared a second time')
 setEyeColor(eye,'#204060')
 setEyeColor(new THREE.Group().add(new THREE.Mesh(new THREE.SphereGeometry(1,8,6),pupil)),'#204060')
 assert.deepEqual(seen.userData.formaIrisTint,new THREE.Color('#204060').toArray())

 const scene=new THREE.Group(),names={glass:'Window glass',ground:'Asphalt road',leaf:'Tree leaves',cloth:'Denim jacket'}
 for(const name of Object.values(names)){const mesh=new THREE.Mesh(new THREE.SphereGeometry(1,8,6),standard({name}));mesh.name=name;scene.add(mesh)}
 const weather=surfaceWeather(),rain={enabled:true,response:true,weather:'rain',amount:1,seconds:2,breeze:.4}
 weather.update(scene,rain,3)
 const built=Object.fromEntries(Object.entries(names).map(([kind,name])=>[kind,nodeMaterial(scene.getObjectByName(name).material)]))
 assert.ok(built.glass.colorNode&&built.glass.normalNode&&built.glass.roughnessNode&&built.glass.opacityNode)
 assert.ok(built.ground.colorNode&&built.ground.normalNode&&built.ground.roughnessNode)
 assert.ok(built.leaf.positionNode&&built.leaf.colorNode)
 assert.equal(built.cloth.normalNode,null)
 weather.update(scene,{...rain,enabled:false},3)
 for(const mesh of scene.children)assert.equal(nodeEdits(mesh.material).length,0,mesh.name+' is dry again')
})

test('skin lighting wraps the lighting model for WebGPU, with cavity light and scan roughness when asked',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const head=(portrait,extra={})=>{
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(1,8,6),standard({name:'Head sculpt',...extra}))
  const count=mesh.geometry.attributes.position.count,values=()=>new THREE.BufferAttribute(new Float32Array(count).fill(.5),1)
  mesh.material.userData.formaPortrait=portrait
  mesh.geometry.setAttribute(portrait==='scan-v1'?'_forma_skin':'_forma_sss',values())
  if(portrait==='scan-v1')mesh.geometry.setAttribute('_forma_roughness',values())
  return mesh
 }
 const skin=head('skin-v1'),scan=head('scan-v1'),nose=head('skin-v1',{roughnessMap:new THREE.Texture()}),plain=head('other')
 nose.material.userData.formaNasalCavity=1
 const root=new THREE.Group().add(skin,scan,nose,plain)
 previewDiffusion(root)
 previewDiffusion(root)
 assert.deepEqual([skin,scan,nose,plain].map(mesh=>nodeEdits(mesh.material).length),[1,1,1,0],'prepared once each')
 assert.equal(nodeEdits(skin.material)[0].roughness,undefined)
 assert.equal(typeof nodeEdits(scan.material)[0].roughness,'function')

 // The edit changes direct light always, and the occlusion step only for a cavity map.
 const calls=[],fake=()=>({direct(){calls.push('direct')},indirect(){calls.push('indirect')}})
 const wrapped=material=>{const model=fake(),{direct,indirect}=model;nodeEdits(material)[0].lighting({},model,{});return [model.direct!==direct,model.indirect!==indirect]}
 assert.deepEqual(wrapped(skin.material),[true,false])
 assert.deepEqual(wrapped(nose.material),[true,true])

 const built=nodeMaterial(skin.material)
 assert.notEqual(built.setupLightingModel,Object.getPrototypeOf(built).setupLightingModel)
 assert.equal(built.roughnessNode,null)
 assert.ok(nodeMaterial(scan.material).roughnessNode)
 const model=built.setupLightingModel({})
 assert.equal(typeof model.direct,'function')
 assert.ok(Object.hasOwn(model,'direct'),'the model built for this material carries the skin response')
})

// A new onBeforeCompile on a studio material would silently do nothing under
// WebGPU. Each file that edits a shader must say how it is handled.
test('every file that edits a WebGL shader is either ported to nodes or listed as still to do',()=>{
 const ported=['cheekShading.js','lowerLip.js','meshyReferenceMaterial.js','strandColor.js','scalpShading.js','studioLighting.js','irisColor.js',
  'piercingPreview.js','portraitOptics.js','weatherSurfaces.js','portraitDiffusion.js','portraitInspect.js','Motion.jsx']
 const pending=[]
 const found=readdirSync(new URL('../src/',import.meta.url)).filter(name=>/\.jsx?$/.test(name)&&
  /\.onBeforeCompile\s*=/.test(readFileSync(new URL('../src/'+name,import.meta.url),'utf8')))
 assert.deepEqual(found.sort(),[...ported,...pending].sort())
 for(const name of ported.filter(name=>name!=='irisColor.js'))
  assert.match(readFileSync(new URL('../src/'+name,import.meta.url),'utf8'),name==='Motion.jsx'?/setNodeVersion\(grid\.material/:/addNodeEdit\(/,name)
})

test('a WebGPU frame swaps in node versions of edited materials and puts the originals back',async()=>{
 const {nodeSwap}=await import('../src/nodeSwap.js')
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const plain=standard(),edited=standard({color:0x804020})
 const edit=addNodeEdit(edited,{stage:'map',color:(t,rgb)=>rgb.mul(.5)})
 const root=new THREE.Group()
 const a=new THREE.Mesh(new THREE.BufferGeometry(),plain),b=new THREE.Mesh(new THREE.BufferGeometry(),[plain,edited])
 root.add(a,b)
 let built=0
 const swap=nodeSwap(source=>{built++;return nodeMaterial(source)})
 let seen
 assert.equal(swap.draw(root,()=>{seen=b.material[1]}),1,'only the mesh with an edited material changes')
 assert.ok(seen.isNodeMaterial&&seen.colorNode)
 assert.equal(a.material,plain)
 assert.equal(b.material[1],edited,'the WebGL material is back after the frame')
 edited.color.set(0x112233);edited.roughness=.2
 swap.draw(root,()=>{assert.equal(b.material[1],seen,'the same node material is reused')})
 assert.equal(built,1)
 assert.equal(seen.color.getHex(),0x112233)
 assert.equal(seen.roughness,.2)
 removeNodeEdit(edited,edit)
 addNodeEdit(edited,{stage:'dye',color:(t,rgb)=>rgb})
 swap.draw(root,()=>{assert.notEqual(b.material[1],seen,'a changed edit list builds a new material')})
 assert.equal(built,2)
 assert.throws(()=>swap.draw(root,()=>{throw Error('lost')}),/lost/)
 assert.equal(b.material[1],edited,'the originals return even when drawing fails')
 swap.dispose()
})

test('the studio eye reflections and iris tint have node versions',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const {applyIrisColor}=await import('../src/irisColor.js')
 const group=new THREE.Group()
 const eye=new THREE.Mesh(new THREE.BufferGeometry(),standard({name:'Eye_L',map:new THREE.Texture()}))
 eye.name='Eye_L'
 group.add(eye)
 prepareLighting(group,true,lightUniforms())
 assert.equal(nodeEdits(eye.material).length,1)
 assert.ok(nodeMaterial(eye.material).outputNode,'softbox reflections')
 applyIrisColor(group,'#3366aa')
 assert.equal(nodeEdits(eye.material).length,2)
 assert.ok(nodeMaterial(eye.material).colorNode,'iris tint')
})

test('hair and beard strands have a whole WebGPU version, with a variant for chunks bent around the ear',async()=>{
 const {makeGroom}=await import('../src/denseGroom.js')
 const {nodeSwap}=await import('../src/nodeSwap.js')
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const {nodeVersion}=await import('../src/nodeEdits.js')
 const chunk=()=>({positions:new Uint16Array(12),vectors:new Int8Array(16),colors:new Uint8Array(16),
  bindings:new Uint16Array(8),indices:new Uint16Array(6),motion:6})
 const data={low:[0,0,0],size:[1,1,1],roots:new Float32Array(3),strands:1,points:2,chunks:[chunk(),chunk()]}
 for(const key of ['hair:studio-1','BeardFibers']){
  const group=makeGroom(key,data,createHairDye())
  const [plain,bent]=group.children
  assert.ok(nodeVersion(plain.material),key)
  bent.geometry.setAttribute('earBend',new THREE.BufferAttribute(new Int16Array(8),2))
  const swap=nodeSwap(nodeMaterial)
  const seen=[]
  assert.equal(swap.draw(group,()=>seen.push(plain.material,bent.material)),2)
  const [a,b]=seen
  assert.ok(a.isMeshBasicNodeMaterial&&a.positionNode&&a.castShadowPositionNode&&a.colorNode,key)
  assert.equal(a.side,THREE.DoubleSide)
  // The beard shader has no ear bend, but a chunk that carries the attribute still gets its own material.
  assert.notEqual(a,b,'one material per variant')
  assert.equal(plain.material,bent.material,'the shared WebGL material is back')
  swap.draw(group,()=>assert.equal(plain.material,a,'reused on the next frame'))
  assert.equal(sourceMaterial(a),plain.material)
  swap.dispose()
 }
})

test('the floor shadow under the shoes has a WebGPU version',async()=>{
 const {createStudioLighting}=await import('../src/studioLighting.js')
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const {nodeVersion}=await import('../src/nodeEdits.js')
 const scene=new THREE.Scene()
 createStudioLighting(scene,{isWebGPURenderer:true,shadowMap:{}},true)
 const floor=scene.children.find(node=>node.isMesh&&node.material.isShadowMaterial)
 assert.ok(nodeVersion(floor.material))
 const node=nodeMaterial(floor.material,floor)
 assert.ok(node.isShadowNodeMaterial&&node.outputNode)
 assert.equal(node.opacity,floor.material.opacity)
 assert.equal(node.depthWrite,false)
 assert.equal(node.transparent,true)
})

test('with a shadow light, built materials take the shadow push from the plain vertex normal, as WebGL does',async()=>{
 const {nodeSwap}=await import('../src/nodeSwap.js')
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const edited=standard(),twoSided=standard({side:THREE.DoubleSide}),plain=standard()
 addNodeEdit(edited,{stage:'map',color:(t,rgb)=>rgb})
 const mesh=m=>new THREE.Mesh(new THREE.BufferGeometry(),m)
 const meshes=[mesh(edited),mesh(twoSided),mesh(plain)]
 const without=new THREE.Group().add(mesh(edited),mesh(twoSided))
 const unlit=nodeSwap(nodeMaterial)
 assert.equal(unlit.draw(without,()=>{
  assert.equal(without.children[0].material.receivedShadowPositionNode,null)
 }),1,'with no shadow light only the edited material is swapped')
 const light=new THREE.DirectionalLight()
 light.castShadow=true
 const root=new THREE.Group().add(light,...meshes)
 const swap=nodeSwap(nodeMaterial)
 assert.equal(swap.draw(root,()=>{
  assert.ok(meshes[0].material.receivedShadowPositionNode,'edited')
  assert.ok(meshes[1].material.isNodeMaterial&&meshes[1].material.receivedShadowPositionNode,'two-sided')
  assert.equal(meshes[2].material,plain,'a plain one-sided material is left to three')
 }),2)
 assert.equal(meshes[1].material,twoSided)
 unlit.dispose();swap.dispose()
})

test('the film finish and depth of field have WebGPU versions with the WebGL interfaces',async()=>{
 const fx=await import('../src/screenNodes.js')
 const calls=[]
 const renderer={toneMapping:THREE.AgXToneMapping,outputColorSpace:THREE.SRGBColorSpace,target:null,
  getDrawingBufferSize:size=>size.set(64,48),copyFramebufferToTexture:texture=>calls.push(['copy',texture.image.width,texture.image.height]),
  getRenderTarget(){return this.target},setRenderTarget(target){this.target=target;calls.push(['target',target?target.width:0,target?target.samples:0])},
  render(){calls.push(['quad',this.toneMapping,this.outputColorSpace])}}
 const finish=fx.filmFinish(renderer)
 finish.apply({enabled:false},1)
 assert.equal(calls.length,0,'off: nothing is drawn')
 finish.apply({enabled:true,grade:'silver',grain:.4,distortion:.5,vignette:.3},1)
 assert.deepEqual(calls,[['copy',64,48],['quad',THREE.NoToneMapping,THREE.LinearSRGBColorSpace]])
 assert.equal(renderer.toneMapping,THREE.AgXToneMapping,'the renderer settings are put back')
 assert.equal(renderer.outputColorSpace,THREE.SRGBColorSpace)
 finish.dispose()
 calls.length=0
 const focus=fx.scanFocus(renderer)
 const camera=new THREE.PerspectiveCamera(30,64/48,.1,50)
 let drawn=0
 focus.render(camera,{aperture:8,focus:2},()=>{drawn++;assert.ok(renderer.target,'the scene is drawn into the effect target')})
 assert.equal(drawn,1)
 // A small view is drawn at twice the size, with four samples per pixel.
 assert.deepEqual(calls,[['target',128,4],['target',0,0],['quad',THREE.AgXToneMapping,THREE.SRGBColorSpace]])
 renderer.target={}
 focus.render(camera,{aperture:8,focus:2},()=>drawn++)
 assert.equal(drawn,2,'inside another target the scene is drawn plainly')
 focus.dispose()
})

test('the scene sky and the walking foot shadow have WebGPU versions that build',async()=>{
 const {atmosphere}=await import('../src/atmosphere.js')
 const {nodeVersion}=await import('../src/nodeEdits.js')
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const scene=new THREE.Scene()
 const weather=atmosphere(scene,()=>{},null,new THREE.Vector3())
 let sky
 scene.traverse(node=>{if(node.material?.isShaderMaterial)sky=node})
 assert.ok(nodeVersion(sky.material))
 const built=nodeMaterial(sky.material,sky)
 assert.ok(built.isMeshBasicNodeMaterial&&built.vertexNode&&built.colorNode)
 assert.equal(built.side,THREE.BackSide)
 assert.equal(built.depthWrite,false)
 assert.equal(built.fog,false)
 weather.dispose()
 const source=readFileSync(new URL('../src/walkPlayback.js',import.meta.url),'utf8')
 assert.match(source,/setNodeVersion\(material,/)
 assert.match(readFileSync(new URL('../src/SceneCanvas.jsx',import.meta.url),'utf8'),/setNodeVersion\(material, /)
})

test('WebGPU fog is mixed the WebGL way for the editor look, and left to three otherwise',async()=>{
 const {displayFog}=await import('../src/screenNodes.js')
 const renderer={toneMapping:THREE.AgXToneMapping,outputColorSpace:THREE.SRGBColorSpace,toneMappingExposure:1}
 const fogNode=displayFog(renderer)
 const fog=new THREE.FogExp2('#aabbcc',.05),range=new THREE.Fog('#aabbcc',1,20)
 assert.equal(fogNode(null),null)
 const node=fogNode(fog)
 assert.ok(node?.isNode)
 assert.equal(fogNode(fog),node)
 assert.ok(fogNode(range)?.isNode)
 assert.notEqual(fogNode(range),node)
 renderer.toneMapping=THREE.ACESFilmicToneMapping
 assert.equal(fogNode(fog),null)
})

test('editor overlays drawn without tone mapping are swapped for WebGPU versions that undo it',async()=>{
 const {nodeMaterial,isOverlay}=await import('../src/nodeMaterials.js')
 const {nodeSwap}=await import('../src/nodeSwap.js')
 const handle=new THREE.MeshBasicMaterial({color:'#ff0000',toneMapped:false,transparent:true,opacity:.5,depthTest:false,fog:false})
 const edge=new THREE.LineBasicMaterial({color:'#00ff00',toneMapped:false})
 const plain=new THREE.MeshBasicMaterial({color:'#0000ff'})
 assert.ok(isOverlay(handle)&&isOverlay(edge)&&!isOverlay(plain))
 const scene=new THREE.Scene()
 const mesh=new THREE.Mesh(new THREE.BoxGeometry(),handle),line=new THREE.LineSegments(new THREE.BufferGeometry(),edge)
 const other=new THREE.Mesh(new THREE.BoxGeometry(),plain)
 scene.add(mesh,line,other)
 const swap=nodeSwap(nodeMaterial)
 let seen
 assert.equal(swap.draw(scene,()=>{seen=[mesh.material,line.material,other.material]}),2)
 assert.ok(seen[0].isMeshBasicNodeMaterial&&seen[0].outputNode&&seen[0].depthTest===false&&seen[0].fog===false)
 assert.ok(seen[1].isLineBasicNodeMaterial&&seen[1].outputNode)
 assert.equal(seen[2],plain)
 assert.equal(mesh.material,handle)
 handle.opacity=.9;handle.color.set('#ffff00')
 swap.draw(scene,()=>{assert.equal(mesh.material,seen[0])})
 assert.equal(seen[0].opacity,.9)
 assert.equal(seen[0].color.getHexString(),'ffff00')
 swap.dispose()
})

test('a sample edit replaces what the colour, bump and roughness lookups return, and the close-up uses it',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const {inspectionPreview}=await import('../src/portraitInspect.js')
 const pixel=()=>{const texture=new THREE.DataTexture(new Uint8Array([9,9,9,255]),1,1);texture.needsUpdate=true;return texture}
 const kinds=[]
 const plain=new THREE.MeshStandardMaterial({map:pixel(),normalMap:pixel(),roughnessMap:pixel()})
 addNodeEdit(plain,{stage:'map',sample(t,kind,texel,uv){kinds.push(kind);assert.ok(uv.isNode);return texel}})
 const built=nodeMaterial(plain,new THREE.Mesh(new THREE.BoxGeometry(),plain))
 assert.deepEqual(kinds.sort(),['map','normalMap','roughnessMap'])
 assert.ok(built.colorNode&&built.normalNode&&built.roughnessNode)
 const bare=new THREE.MeshStandardMaterial({map:pixel()})
 kinds.length=0
 addNodeEdit(bare,{stage:'map',sample(t,kind,texel){kinds.push(kind);return texel}})
 const light=nodeMaterial(bare,new THREE.Mesh(new THREE.BoxGeometry(),bare))
 assert.deepEqual(kinds,['map'])
 assert.ok(light.colorNode&&!light.normalNode&&!light.roughnessNode)

 // The close-up adds its edit to atlas materials only, once.
 const closeup=inspectionPreview(()=>{},()=>{})
 const skin=new THREE.MeshStandardMaterial({map:pixel(),normalMap:pixel(),roughnessMap:pixel()}),cloth=new THREE.MeshStandardMaterial({map:pixel()})
 skin.userData.formaAtlas=true
 const model=new THREE.Group()
 model.add(new THREE.Mesh(new THREE.BoxGeometry(),skin),new THREE.Mesh(new THREE.BoxGeometry(),cloth))
 const samples={base:{}}
 closeup.update(model,samples)
 closeup.update(model,samples)
 assert.equal(nodeEdits(skin).length,1)
 assert.equal(nodeEdits(cloth).length,0)
 const face=nodeMaterial(skin,model.children[0])
 assert.ok(face.colorNode&&face.normalNode&&face.roughnessNode)
 closeup.dispose()
})
