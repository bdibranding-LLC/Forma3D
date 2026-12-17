import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createReadStream,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {character} from '../src/model.js'
import {bodyFile,poseOptions} from '../src/poses.js'
import {pinHead,referencePath,supported,templateRevision,verifyHead} from '../src/headLock.js'
import {activeProject,addVersion,deleteVersion,editProject,makeVersion,restoreVersion,timeline,travel,variantOf,versionsFor} from '../src/versions.js'
import {alignEyes,faceFrame,frameHeight} from '../src/compareMath.js'

test('[library] locked Meshy comparison matches the registered read-only reference',async()=>{
 const bytes=readFileSync(new URL('../public'+referencePath,import.meta.url))
 await verifyHead(bytes,'original')
 assert.ok(bytes.length>1000000)
 const doc=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)))
 assert.ok(doc.nodes.some(n=>n.name==='Head_Meshy'))
 assert.equal(doc.images.length,8)
 await assert.rejects(verifyHead(bytes,'a'),/protected head/i)
})

function start(){
 const a=pinHead(character('Brandon','brandon',true)),b=character('Other')
 a.files.push({key:'shoe.glb',shoeFit:{scale:1}})
 return {version:1,current:a.id,projects:[a,b]}
}

test('undo and redo stay local to each character and never enter workspace or checkpoint JSON',()=>{
 let db=start()
 const [a,b]=db.projects
 db=editProject(db,a.id,{beard:'goatee'},10)
 db=editProject(db,b.id,{brief:'Keep this character separate'},20)
 const entry=makeVersion(activeProject(db),'  Saved style  ')
 db=addVersion(db,entry)
 db=travel(db)
 assert.deepEqual(activeProject(db),a)
 assert.equal(timeline(db).future[0].beard,'goatee')
 assert.equal(timeline(db,b.id).past.length,1)
 assert.equal(activeProject(db,b.id).brief,'Keep this character separate')
 assert.equal(versionsFor(db,b.id).length,0)
 assert.equal(entry.name,'Saved style')
 assert.ok(Object.getOwnPropertySymbols(db).length>0)
 const saved=JSON.parse(JSON.stringify(db))
 assert.deepEqual(Object.keys(saved).sort(),['current','projects','version','versions'])
 assert.equal(saved.current,a.id)
 assert.deepEqual(saved.versions,{[a.id]:[entry]})
 assert.equal(activeProject(saved,b.id).brief,'Keep this character separate')
 assert.deepEqual(timeline(saved),{past:[],future:[]})
 assert.equal(travel(saved,true),saved)
 assert.deepEqual(activeProject(travel(db,true)),entry.project)
 const branch=editProject(db,a.id,p=>({hair:p.hair+1}),30)
 assert.equal(travel(branch,true),branch)
 assert.equal(activeProject(travel({...branch,current:b.id})).brief,'')
 assert.equal(versionsFor(deleteVersion({...branch,current:b.id},entry.id),a.id).length,1)
 assert.equal(versionsFor(deleteVersion(branch,entry.id)).length,0)
})

test('navigation leaves undo alone, nearby slider changes coalesce and a version ends the gesture',()=>{
 let db=start()
 const id=db.current
 assert.equal(editProject(db,id,{hair:2},0),db)
 db=editProject(db,id,{stage:3,active:'shoe.glb',partLabel:'Footwear'},10)
 assert.equal(travel(db),db)
 db=editProject(db,id,{shirt:'#101010'},100)
 db=editProject(db,id,{shirt:'#202020'},600)
 assert.equal(timeline(db).past.length,1)
 db=addVersion(db,makeVersion(activeProject(db),'Middle color'))
 db=editProject(db,id,{shirt:'#303030'},700)
 assert.equal(activeProject(travel(db)).shirt,'#202020')
 db=editProject(db,id,{shirt:'#404040'},1400)
 assert.equal(activeProject(travel(db)).shirt,'#303030')
 for(let i=0;i<80;i++)db=editProject(db,id,{hair:i%4},2000+i)
 assert.equal(timeline(db).past.length,50)
})

test('a restore keeps the character identity, checkpoints the prior look, and supports undo',()=>{
 let db=start()
 const original=activeProject(db)
 const saved=makeVersion(original,'First')
 db=addVersion(db,saved)
 db=editProject(db,db.current,{name:'Renamed',hair:4,files:[]},20)
 const before=makeVersion(activeProject(db),'Before restore','automatic')
 const restored=restoreVersion(db,saved,before)
 assert.deepEqual(activeProject(restored),{...original,name:'Renamed'})
 assert.deepEqual(versionsFor(restored),[before,saved])
 assert.deepEqual(activeProject(travel(restored)),before.project)
 assert.deepEqual(activeProject(travel(travel(restored),true)),activeProject(restored))
 activeProject(restored).files[0].shoeFit.scale=2
 assert.equal(saved.project.files[0].shoeFit.scale,1)
 assert.equal(original.files[0].shoeFit.scale,1)
 for(const patch of [{id:db.projects[1].id},{source:'import'},{headRevision:'unknown'}]){
  const incompatible={...saved,project:{...saved.project,...patch}}
  assert.equal(restoreVersion(db,incompatible,before),db)
 }
})

test('named versions survive automatic rotation and variants have independent edits and names',()=>{
 let db=start()
 const p=activeProject(db),named=makeVersion(p,'Keep me')
 db=addVersion(db,named)
 for(let i=0;i<25;i++)db=addVersion(db,makeVersion(p,'Auto '+i,'automatic'))
 assert.equal(versionsFor(db).length,21)
 assert.equal(versionsFor(db).at(-1),named)
 assert.equal(versionsFor(db).at(-2).name,'Auto 5')
 const first=variantOf(db,p)
 db={...db,projects:[...db.projects,first],current:first.id}
 const second=variantOf(db,p)
 assert.notEqual(first.id,p.id)
 assert.notEqual(second.name.toLowerCase(),first.name.toLowerCase())
 assert.equal(first.headRevision,templateRevision)
 assert.deepEqual(versionsFor(db),[])
 first.files[0].shoeFit.scale=4
 assert.equal(p.files[0].shoeFit.scale,1)
})

test('legacy Brandon pins the verified revision, imported characters stay independent',()=>{
 const legacy=character('Legacy','brandon'),imported=character('Other')
 assert.ok(supported(legacy))
 assert.equal(pinHead(legacy).headRevision,templateRevision)
 assert.equal(makeVersion(legacy,'Pinned').project.headRevision,templateRevision)
 assert.equal(legacy.headRevision,undefined)
 assert.equal(pinHead(imported),imported)
 const unknown={...legacy,headRevision:'other-build'}
 assert.equal(supported(pinHead(unknown)),false)
 const db=start()
 const patched=editProject(db,db.current,{id:'wrong',source:'import',headRevision:'other-build',hair:4},0)
 assert.deepEqual(activeProject(patched),{...activeProject(db),hair:4})
 assert.equal(referencePath,'/reference/meshy-original.glb')
})

test('[library] the locked v48 preview set matches the installed poses and rejects changed or misplaced data',async()=>{
 const manifest=JSON.parse(readFileSync(new URL('../public/studio/poses.json',import.meta.url)))
 assert.deepEqual(Object.keys(manifest).sort(),poseOptions.map(([pose])=>pose).sort())
 for(const [pose] of poseOptions){
  const bytes=readFileSync(new URL('../public'+bodyFile(pose),import.meta.url))
  const doc=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)))
  assert.deepEqual(doc.scenes[0].extras,manifest[pose])
  await verifyHead(bytes,pose)
  if(pose==='a'){
   await assert.rejects(verifyHead(bytes,'t'),/protected head/i)
   bytes[bytes.length-1]^=1
   await assert.rejects(verifyHead(bytes,'a'),/protected head/i)
  }
 }
 await assert.rejects(verifyHead(new Uint8Array(1),'missing'),/protected head/i)
})

test('[library] the v48 Blender export lock matches the approved template on disk',async()=>{
 assert.equal(templateRevision,'brandon-v48-meshy-restore-1')
 const expected='f51d4b63f06acf2bd2d950045de443891ba95a7ccf36d5adab02074b0965ff66'
 const source=new URL('../studio/Brandon-Hair-v48/Brandon-hair-v48.blend',import.meta.url)
 const hash=createHash('sha256')
 for await(const chunk of createReadStream(source))hash.update(chunk)
 assert.equal(hash.digest('hex'),expected)
 assert.ok(readFileSync(new URL('../worker/build.py',import.meta.url),'utf8').includes(expected))
})

test('eye matching maps both clicks onto the v48 pupils regardless of order, tilt or viewport shape',()=>{
 const a={x:-.21,y:.09},b={x:.13,y:.15}
 for(const aspect of [.58,1,1.9]){
  const transform=alignEyes(a,b,aspect)
  assert.deepEqual(alignEyes(b,a,aspect),transform)
  const {x,y,scale,angle}=transform
  const rad=angle*Math.PI/180
  const projected=faceFrame.distance/(faceFrame.distance+faceFrame.target[2]-.10007)/frameHeight(faceFrame,aspect)
  for(const [point,sign] of [[a,-1],[b,1]]){
   const px=x+scale*(point.x*Math.cos(rad)-point.y*Math.sin(rad))
   const py=y+scale*(point.y*Math.cos(rad)+point.x*Math.sin(rad))
   assert.ok(Math.abs(px-sign*.03091*projected)<1e-6)
   assert.ok(Math.abs(py+(1.65006-faceFrame.target[1])*projected)<1e-6)
  }
 }
 assert.equal(frameHeight(faceFrame,2),faceFrame.height)
 assert.equal(frameHeight(faceFrame,.5),faceFrame.width*2)
 assert.throws(()=>alignEyes(a,a,1),/distinct eyes/)
 assert.throws(()=>alignEyes(a,{...a,y:.4},1),/distinct eyes/)
 assert.throws(()=>alignEyes(a,{x:5,y:1},1))
})
