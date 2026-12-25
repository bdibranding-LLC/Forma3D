import {createHash,randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {lstat,mkdir,readFile,rename,rmdir,unlink,writeFile} from 'node:fs/promises'
import {isDeepStrictEqual} from 'node:util'
import {gameAssets} from '../src/gameProfiles.js'
import {objectExportInfo} from '../src/objectExportInfo.js'
import {exportStem} from '../src/exportName.js'
import {companionFiles} from './modelCleanup.mjs'
import {bakeForGame} from './materialLibrary.mjs'

const localBones=['Root','Hips','Spine','Chest','Neck','Head',
 ...['Left','Right'].flatMap(side=>['Shoulder','UpperArm','LowerArm','Hand','UpperLeg','LowerLeg','Foot','Toes'].map(n=>side+n))]
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const safeId=value=>/^[\w-]{1,96}$/.test(value)?value:hash(String(value))
function ensure(ok,message,status=400){
 if(!ok)throw Object.assign(Error(message),{status})
}
function rigInfo(doc,item){
 const indices=new Set((doc.skins??[]).flatMap(s=>s.joints))
 const bones=[...indices].map(i=>doc.nodes?.[i]?.name).filter(name=>typeof name==='string'&&/^[\w. :|-]{1,96}$/.test(name))
 const names=doc.meshes.flatMap(m=>m.extras?.targetNames??[]).filter(n=>typeof n==='string')
 const faceSets=[]
 if(names.includes('eyeBlinkLeft')&&names.includes('jawOpen'))faceSets.push('arkit-subset')
 if(names.some(n=>n.startsWith('aio_')))faceSets.push('aio')
 if(!indices.size&&!names.length)return null
 const source=item.motion?.original??{files:[item.body]}
 const local=source.files?.some(f=>f.kind==='Body'&&f.enabled&&f.generatedBy==='local'&&!f.rigSource)
 const known=local&&localBones.every(n=>bones.includes(n))
 return {id:known?'forma-humanoid/1':null,version:known?1:null,bones,faceSets}
}

function animationInfo(doc,item,prop,rig){
 if(!doc.animations?.length)return null
 const motion=item.motion
 const imported=prop&&doc.animations.some(a=>a.extras?.forma3d?.source==='imported')
 const end=Math.max(0,...doc.animations.flatMap(a=>a.samplers.map(s=>doc.accessors?.[s.input]?.max?.[0]??0)))
 const samples=Number.isInteger(motion?.samples)?motion.samples:null
 const coverage={}
 if(motion)for(const key of ['body','face','lips','Left','Right']){
  const count=motion.channels?.[key]
  if(count===null||Number.isInteger(count)&&count>=0&&count<=samples)coverage[key]=count
 }
 // Only identify authored rates. Don't invent a frame rate for imported animation.
 let fps=imported?null:prop?.fps??null
 if(motion&&[12,24].includes(motion.fps))fps=motion.fps
 if(item.kind==='walk'&&rig?.id)fps=60
 return {fps,duration:Number.isFinite(motion?.duration)?motion.duration:Math.round(end*1e6)/1e6,loop:imported?null:item.kind!=='take',
  ...(item.body||imported?{resampled:false}:{}),
  rootMotion:imported?null:prop||motion||rig?.id?false:null,
  ...(motion?{samples,coverage}:{})}
}

function environmentInfo(doc){
 // Refer to the actual nodes by glTF index. Never copy arbitrary extras
 // or project notes into the handoff.
 const roles={}
 for(const role of ['Floor','Walls','Door','Window','Ground','Trees','Rocks','Grass']){
  const index=doc.nodes.findIndex(n=>n?.name===role&&n.extras?.role===role)
  if(index!==-1)roles[role]=index
 }
 const angle=doc.nodes[roles.Door]?.extras?.openingDegrees
 const door=Number.isInteger(angle)&&angle>=0&&angle<=90?{openingDegrees:angle,axis:'-Y'}:null
 return {roles,...(door?{door}:{})}
}

export function describeAsset(doc,item,project,preferences){
 const profile=preferences.gameProfile
 let prop
 if(item.kind==='prop'){
  prop=objectExportInfo(project,{profile,...preferences.gameProfiles[profile]})
  ensure(isDeepStrictEqual(doc.scenes?.[doc.scene??0]?.extras?.forma3d,prop),
   'The prop or export profile changed. Reopen Export.',409)
 }
 const rig=item.body?rigInfo(doc,item):null
 const front=prop?.front??(item.body&&!rig?.id?null:'+Z')
 return {kind:item.kind,profile,profileVersion:1,units:'m',up:'+Y',front,
  scale:prop?.scale??1,rig,animation:animationInfo(doc,item,prop,rig),...(prop?{parts:prop.parts}:{}),
  ...(item.kind==='environment'?{environment:environmentInfo(doc)}:{})}
}

export async function saveHandoff({query,bytes,settings,state,checkAsset}){
 const {workspace,preferences,revision}=state
 const unchanged=()=>ensure(settings.active===state&&!settings.updating&&query.get('settings')===(revision??''),
  'Settings changed. Reopen Export and try again.',409)
 unchanged()
 const db=await workspace.read()
 ensure(db?.revision&&query.get('revision')===db.revision,'Save the current revision before exporting. Reload if another window saved changes.',409)
 const project=db.projects.find(p=>p.id===query.get('project'))
 ensure(project,'Select a saved project.')
 const item=gameAssets(project).find(i=>(i.instance??'')===(query.get('instance')??''))
 ensure(item,'Choose a visible game asset.')
 if(item.body){
  // A saved walk or take is already self-contained. Reuse its exact bytes.
  ensure(!bytes.length&&/^[a-f0-9-]{36}\.glb$/.test(item.body.key),'Invalid motion asset.')
  const folder=join(state.data,'assets'),path=join(folder,item.body.key)
  const stat=await lstat(path)
  ensure((await lstat(folder)).isDirectory()&&stat.isFile()&&stat.nlink===1&&stat.size<=200*1024*1024,'Invalid motion file.')
  bytes=await readFile(path)
  ensure(bytes.length===stat.size,'The motion file changed during export. Try again.',409)
 }
 let details,hasMaterials
 try{
  const doc=checkAsset('glb',bytes)
  ensure(doc.asset?.version==='2.0'&&Array.isArray(doc.meshes)&&doc.nodes?.length,'Use a self-contained GLB.')
  details=describeAsset(doc,item,project,preferences)
  hasMaterials=!!doc.materials?.length
 }catch(error){
  if(error.status)throw error
  ensure(false,'Could not read the game asset. Check the model and try again.')
 }
 let materials
 if(hasMaterials&&!item.body&&['unreal','aio'].includes(preferences.gameProfile)){
  // Resolve appearance before hashing, inspection and generating companions.
  const result=await bakeForGame(state,bytes,checkAsset)
  unchanged()
  bytes=result.bytes
  materials=result.summary
 }
 const dir=await settings.handoffDirectory(state,true)
 unchanged()
 const id=randomUUID(),stem=exportStem(item.name,preferences)+'-'+id.slice(0,8)
 const asset={file:stem+'.glb',bytes:bytes.length,sha256:hash(bytes)}
 const source={projectId:safeId(project.id),revision:db.revision,...(item.instance?{instanceId:safeId(item.instance)}:{})}
 // A custom prefix or date in the project title makes the filename ambiguous.
 // Only carry a display label across, never an arbitrary saved object or path.
 const labelText=typeof project.name==='string'?project.name.trim():''
 const pathLike=/[\\\x00-\x1f]|(?:^|[\s.:/])\/\S|\bfile:/i.test(labelText)
 const name=labelText&&labelText.length<=128&&!pathLike?labelText:item.kind
 const meta={schema:'forma3d/handoff/1',name,...details,source,asset,...(materials?{materials}:{})}
 const options=preferences.cleanupProfiles?.[preferences.gameProfile]
 let extras
 if(item.kind==='prop'&&(options?.lods||options?.collision)){
  ensure(!details.animation&&!details.parts.some(p=>p.spin),'Turn off rotation loops and imported clips or disable extra object files in Game Development. LODs and collision require a static object.')
  extras=await companionFiles(bytes,preferences,checkAsset)
  meta.companions=extras.companions
  if(extras.lodsSkipped)meta.lodsSkipped=true
  unchanged()
 }
 // Publish the complete set together. No partial asset is visible at the final path.
 const temp=join(dir,'.pending-'+id),dest=join(dir,stem),label=stem+'.forma.json'
 await mkdir(temp)
 try{
  await writeFile(join(temp,asset.file),bytes,{flag:'wx'})
  for(const extra of extras?.companions??[])await writeFile(join(temp,extra.file),extras.files[extra.role],{flag:'wx'})
  await writeFile(join(temp,label),JSON.stringify(meta,null,2)+'\n',{flag:'wx'})
  ensure((await workspace.read())?.revision===db.revision,'The project changed during export. Try again.',409)
  unchanged()
  await rename(temp,dest)
 }catch(error){
  for(const name of [asset.file,label,...(extras?.companions??[]).map(e=>e.file)])await unlink(join(temp,name)).catch(()=>{})
  await rmdir(temp).catch(()=>{})
  throw error
 }
 return {path:join(dest,asset.file),sidecar:join(dest,label),...asset,...(materials?{materials}:{}),
  ...(extras?{companions:extras.companions,lodsSkipped:extras.lodsSkipped}:{})}
}
