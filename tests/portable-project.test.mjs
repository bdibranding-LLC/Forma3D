import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createApp,checkAsset} from '../server/app.mjs'
import {importPortable} from '../server/portable.mjs'
import {portableBlob,portableContent,readPortable,previewPortable} from '../src/portableProject.js'
import {objectProject} from '../src/objectModel.js'
import {character} from '../src/model.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {environmentProject} from '../src/environmentModel.js'
import {AnimationClip,BoxGeometry,Mesh,MeshStandardMaterial,NumberKeyframeTrack} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {rigBody} from '../src/bodyRig.js'
import {walkClip} from '../src/bodyWalk.js'
import {makeTakeClip} from '../src/choreography.js'

if(!globalThis.FileReader){
 globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
 test.after(()=>{delete globalThis.FileReader})
}

const model=await readFile(new URL('../examples/Scout.glb',import.meta.url))
function file(type='glb'){
 return {key:randomUUID()+'.'+type,name:'Scout.'+type,kind:'Prop',type,enabled:true,
  stage:4,position:[0,1,0],rotation:[0,90,0],scale:2}
}
function prop(){
 const first=file(),copy={...file(),originalKey:first.key,objectEdits:{materials:{0:{color:'#FF723A',intensity:2}}}}
 const ref={...file('jpg'),kind:'Reference',name:'private.jpg'}
 return {...objectProject('Scout'),files:[{...first,enabled:false},copy,ref],active:copy.key,brief:'secret',apiKey:'secret'}
}
const pack=async p=>Buffer.from(await (await portableBlob(portableContent(p),()=>model)).arrayBuffer())
test('portable projects omit private references, history and disabled originals unless explicitly selected',async()=>{
 const p=prop()
 p.photoAlignment={[p.files[2].key]:{x:.1,y:.2,scale:1.3,angle:2,full:true,orbit:{zoom:2},unrelated:'secret'}}
 const result=portableContent(p)
 assert.equal(result.files.size,1)
 assert.equal(result.project.photoAlignment,undefined)
 const {photoAlignment}=portableContent(p,{references:true}).project
 assert.equal(photoAlignment[p.files[2].key].orbit.zoom,2)
 assert.doesNotMatch(JSON.stringify(photoAlignment),/secret/)
 assert.equal(result.project.files[0].originalKey,undefined)
 const blob=await portableBlob(result,()=>model),view=await previewPortable(blob)
 assert.doesNotMatch(JSON.stringify(view.project),/private|secret/)
 assert.equal(view.entries[0].bytes,model.length)
 assert.equal(portableContent(p,{hidden:true,references:true}).files.size,3)
 assert.throws(()=>portableContent(character('Studio','brandon')),/template/)
 assert.throws(()=>portableContent({...p,hair:1}),/hairstyle/)
 assert.throws(()=>portableContent({...p,files:[{...file(),key:'../private.glb'}]}),/reference/)
 const bytes=Buffer.from(await blob.arrayBuffer())
 assert.throws(()=>readPortable(bytes,bytes.length-1),/Missing data/)
 const missing=await portableBlob({...result,files:new Map()},()=>model)
 await assert.rejects(previewPortable(missing),/Missing file/)
})
test('portable scene opens twice as editable independent copies, validates bytes, editor and revision before saving',async t=>{
 const data=await mkdtemp(join(tmpdir(),'forma-import-'))
 const server=createApp(data)
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(async()=>{await new Promise(r=>server.close(r));await rm(data,{recursive:true,force:true})})
 const origin='http://127.0.0.1:'+server.address().port
 const api=(path,body,headers={})=>fetch(origin+'/api/'+path,{method:body?'POST':'GET',body,
  headers:{origin,...server.access.editorHeaders(),...headers}})
 const {scope}=await (await api('health')).json()
 const existing=character('Plaza'),revision=randomUUID()
 assert.ok((await api('workspace',JSON.stringify({version:1,writeId:revision,projects:[existing],current:existing.id}))).ok)
 const source=prop(),scene=sceneProject('Plaza')
 const place=p=>Object.assign(scene,addInstance(scene,p))
 place(source);place(source);place(environmentProject('Hall'))
 const actor=character('Actor')
 actor.files=[{...file(),kind:'Body',walkCycle:true}]
 place(actor)
 const take=scene.instances.at(-1)
 scene.cameraViews=[{id:'wide',name:'Wide',width:1280,height:720,fov:35,position:[0,0,3],target:[0,0,0],quaternion:[0,0,0,1]}]
 scene.director={fps:24,shots:[{cameraId:'wide',trackId:take.id,move:'cut',seconds:3,focus:2,aperture:12}]}
 take.motion={original:structuredClone(take.project),duration:2,fps:12,samples:24,channels:{body:21}}
 take.project.files=[{...file(),kind:'Body',videoMotion:true}]
 take.performance={clips:[makeTakeClip(take.motion.original.files[0],1.1,2)],
  path:[{time:3,position:[0,0,3],yaw:90}],poses:[{time:1,joint:'Head',rotation:[20,0,0]}],ground:true}
 scene.instances[0].attachment={mode:'hand',actorId:take.id,side:'Right',start:0,end:2,
  offset:[.05,0,0],rotation:[0,0,0],pivot:[0,0,0],angle:0,blend:.2}
 const send=(b,rev=revision,s=scope)=>api('portable?revision='+rev,b,{'x-forma-scope':s})
 const fake=await send(await pack(scene))
 assert.equal(fake.status,400)
 assert.match((await fake.json()).error,/skeleton or clip/)
 const options={...bodyDefaults,detail:'game'}
 const {root:rig,bones}=rigBody(bodyModel(options),options)
 const walk=await new GLTFExporter().parseAsync(rig,{binary:true,animations:[walkClip(bones,options.height)]})
 const bytes=Buffer.from(await (await portableBlob(portableContent(scene),f=>f.kind==='Body'?new Uint8Array(walk):model)).arrayBuffer())
 assert.equal((await send(bytes,revision,'')).status,403)
 const damaged=Buffer.from(bytes);damaged[damaged.length-1]^=1
 assert.equal((await send(damaged)).status,400)
 assert.equal((await send(bytes,randomUUID())).status,409)
 const response=await send(bytes)
 const saved=await response.json()
 assert.equal(response.status,201,saved.error)
 const [root,copy,hall,body]=saved.projects
 assert.equal(root.id,saved.current)
 assert.notEqual(root.id,scene.id)
 assert.equal(root.name,'Plaza (2)')
 assert.equal(root.active,root.instances.at(-1).id)
 assert.equal(root.director.shots[0].trackId,root.instances.at(-1).id)
 assert.notEqual(root.director.shots[0].trackId,take.id)
 assert.equal(root.director.shots[0].aperture,12)
 assert.equal(copy.id,root.instances[1].sourceId)
 assert.equal(copy.id,root.instances[0].sourceId)
 assert.notEqual(source.id,copy.id)
 assert.equal(hall.environment.kind,'room')
 assert.deepEqual(copy.files[0].objectEdits,source.files[1].objectEdits)
 assert.equal(root.instances[3].motion.original.files[0].key,body.files[0].key)
 assert.equal(root.instances[3].performance.clips[0].file.key,body.files[0].key)
 assert.deepEqual(root.instances[3].performance.poses,take.performance.poses)
 assert.equal(root.instances[0].attachment.actorId,root.instances[3].id)
 assert.notEqual(root.instances[0].attachment.actorId,take.id)
 assert.notEqual(body.files[0].key,root.instances[3].project.files[0].key)
 assert.equal(root.instances[0].project.files[0].key,copy.files[0].key)
 assert.notEqual(copy.files[0].key,source.files[1].key)
 assert.deepEqual(await readFile(join(data,'assets',copy.files[0].key)),model)
 assert.equal((await readdir(join(data,'assets'))).length,3)
 assert.equal((await send(bytes)).status,409)
 const second=await (await send(bytes,saved.revision)).json()
 assert.equal(second.projects[0].name,'Plaza (3)')
 assert.notEqual(second.projects[1].files[0].key,copy.files[0].key)
 assert.deepEqual((await (await api('workspace')).json()).projects[0],existing)
 const photoProject=prop(),key=photoProject.files[2].key
 photoProject.photoAlignment={[key]:{scale:1.5,orbit:{yaw:20}}}
 const blob=await portableBlob(portableContent(photoProject,{references:true}),f=>f.type==='jpg'?Buffer.from('ffd8010203040506','hex'):model)
 const imported=await (await send(Buffer.from(await blob.arrayBuffer()),second.revision)).json()
 const withPhoto=imported.projects[0]
 assert.equal(withPhoto.photoAlignment[withPhoto.files[1].key].orbit.yaw,20)
 assert.equal(withPhoto.photoAlignment[key],undefined)
})
test('portable scenes reopen unrigged facial clips but require a skeleton for walks',async t=>{
 const data=await mkdtemp(join(tmpdir(),'forma-face-import-'))
 t.after(()=>rm(data,{recursive:true,force:true}))
 const revision=randomUUID(),state={data,workspace:{read:async()=>({revision,projects:[]}),save:async()=>{}}}
 const actor=character('Face'),scene=sceneProject('Close-up')
 actor.files=[{...file(),kind:'Body'}]
 Object.assign(scene,addInstance(scene,actor))
 const [item]=scene.instances
 item.motion={original:structuredClone(item.project),duration:1,fps:12,samples:12,channels:{face:12}}
 item.project.files=[{...file(),kind:'Body',videoMotion:true}]
 const geometry=new BoxGeometry()
 geometry.morphAttributes.position=[geometry.attributes.position.clone().setY(0,0)]
 const face=new Mesh(geometry,new MeshStandardMaterial())
 face.name='Face'
 face.morphTargetDictionary={jawOpen:0}
 const clip=new AnimationClip('Jaw',1,[new NumberKeyframeTrack('Face.morphTargetInfluences',[0,.5,1],[0,1,0])])
 const glb=await new GLTFExporter().parseAsync(face,{binary:true,animations:[clip]})
 async function reopen(){
  const blob=await portableBlob(portableContent(scene),f=>f.videoMotion||f.walkCycle?glb:model)
  return importPortable({bytes:Buffer.from(await blob.arrayBuffer()),state,settings:{active:state},revision,checkAsset})
 }
 const saved=await reopen()
 const take=saved.projects[0].instances[0]
 assert.equal(take.motion.channels.face,12)
 assert.deepEqual(await readFile(join(data,'assets',take.project.files[0].key)),Buffer.from(glb))
 delete item.motion
 delete item.project.files[0].videoMotion
 item.project.files[0].walkCycle=true
 await assert.rejects(reopen(),/Missing skeleton or clip/)
})
test('portable file writes roll back when a concurrent save wins',async t=>{
 const data=await mkdtemp(join(tmpdir(),'forma-rollback-'))
 t.after(()=>rm(data,{recursive:true,force:true}))
 const revision=randomUUID(),state={data,workspace:{read:async()=>({revision,projects:[]}),save:async()=>{throw Error('conflict')}}}
 await assert.rejects(importPortable({bytes:await pack(prop()),state,settings:{active:state},revision,checkAsset}),/conflict/)
 assert.deepEqual(await readdir(join(data,'assets')),[])
})
