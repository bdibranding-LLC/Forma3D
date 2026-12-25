import {spawn} from 'node:child_process'
import {lstat,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {blenderEnvironment,blenderExecutable} from './studio.mjs'
import {cinematicControls,cinematicDefaults,cinematicErrors,cinematicSource} from '../src/cinematicHead.js'

const script=resolve(import.meta.dirname,'../worker/cinematic_convert.py')
let working=false

function ensure(ok,reason,status=400){
 if(!ok)throw Object.assign(Error(cinematicErrors[reason][0]),{status})
}

function options(input){
 ensure(input&&typeof input==='object'&&!Array.isArray(input),'settings')
 for(const [key,value] of Object.entries(input)){
  ensure(Object.hasOwn(cinematicControls,key),'settings')
  const [min,max]=cinematicControls[key]
  ensure(Number.isFinite(value)&&value>=min&&value<=max,'settings')
 }
 return {...cinematicDefaults,...input}
}

function checkModel(bytes,checkAsset){
 let doc
 try{doc=checkAsset('glb',bytes)}catch{ensure(false,'static')}
 const end=20+bytes.readUInt32LE(12)
 ensure(end+8<=bytes.length&&bytes.toString('ascii',end+4,end+8)==='BIN\0'&&
  end+8+bytes.readUInt32LE(end)===bytes.length&&doc.asset?.version==='2.0'&&doc.scenes?.length===1&&
  doc.buffers?.length===1&&!Object.hasOwn(doc.buffers[0],'uri')&&!doc.skins?.length&&!doc.animations?.length&&
  doc.nodes?.length&&doc.nodes.every(n=>n.skin==null&&!n.weights)&&
  doc.meshes.every(m=>m.primitives?.length===1&&!m.weights&&!m.primitives[0].targets&&
   (m.primitives[0].mode??4)===4&&Number.isInteger(m.primitives[0].attributes?.NORMAL)),'static')
 ensure(doc.images?.length&&doc.images.every(i=>!Object.hasOwn(i,'uri')&&Number.isInteger(i.bufferView)&&
  ['image/jpeg','image/png'].includes(i.mimeType)),'static')
 const materials=doc.materials??[]
 const skin=materials.filter(m=>m.pbrMetallicRoughness?.baseColorTexture)
 ensure(skin.length===1,'material')
 for(const m of materials){
  const pbr=m.pbrMetallicRoughness
  const maps=[pbr?.baseColorTexture,pbr?.metallicRoughnessTexture,m.normalTexture,m.occlusionTexture,m.emissiveTexture]
  for(const tex of maps.filter(Boolean)){
   const image=doc.textures?.[tex.index]?.source
   ensure(m===skin[0]&&Number.isInteger(image)&&doc.images[image]&&(tex.texCoord??0)===0&&!tex.extensions,'material')
  }
 }
 // The eye fitter names both the node and its material. The rig worker
 // performs the remaining checks on actual vertex order and orientation.
 const meshes=doc.nodes.filter(n=>Number.isInteger(n.mesh))
 ensure(meshes.some(n=>materials[doc.meshes[n.mesh]?.primitives[0].material]===skin[0]),'material')
 for(const side of ['Left','Right'])for(const part of ['eye','lid margins','pupil','iris']){
  const name=side+' '+part
  const pair=meshes.filter(n=>n.name===name)
  ensure(pair.length===1&&materials[doc.meshes[pair[0].mesh]?.primitives[0].material]?.name==='Forma3D '+name,'eyes')
 }
}

function convert(folder,path,output,config,blenderPath){
 const exe=blenderExecutable(blenderPath)
 ensure(exe,'blender',503)
 return new Promise(resolve=>{
  const child=spawn(exe,['--background','--factory-startup','--disable-autoexec','--offline-mode',
   '--threads','4','--python-exit-code','1','--python',script,'--',path,output,config],
   {cwd:folder,env:{...blenderEnvironment(),TEMP:folder,TMP:folder},timeout:360000,windowsHide:true,stdio:'ignore'})
  child.once('error',()=>resolve(false))
  child.once('close',code=>resolve(code===0))
 })
}

export async function cinematicHead({query,input,settings,state,checkAsset},run=convert){
 const config=options(input)
 const revision=query.get('revision'),project=query.get('project')
 ensure(query.size===3&&project&&query.get('key')&&revision,'source')
 const current=async()=>{
  const db=await state.workspace.read()
  ensure(settings.active===state&&!settings.updating&&revision===db?.revision,'changed',409)
  return db
 }
 const db=await current()
 const file=cinematicSource(db.projects.find(p=>p.id===project))
 ensure(file&&file.key===query.get('key')&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.glb$/.test(file.key),'source')
 ensure(!working,'busy',409)
 working=true
 let folder
 try{
  const assets=join(state.data,'assets'),path=join(assets,file.key)
  ensure((await lstat(assets)).isDirectory(),'source')
  const stat=await lstat(path)
  ensure(stat.isFile()&&stat.nlink===1&&stat.size<=128*1024*1024,'size')
  const bytes=await readFile(path)
  ensure(bytes.length===stat.size,'changed',409)
  checkModel(bytes,checkAsset)
  folder=await mkdtemp(join(tmpdir(),'forma-cinematic-'))
  const source=join(folder,'Head.glb'),optionsFile=join(folder,'settings.json')
  await writeFile(source,bytes,{flag:'wx'})
  await writeFile(optionsFile,JSON.stringify(config),{flag:'wx'})
  await current()
  ensure(await run(folder,source,join(folder,'SourceArt'),optionsFile,state.preferences.blenderPath),'failed')
  const zip=await readFile(join(folder,'Cinematic.zip'))
  ensure(zip.readUInt32LE()===0x04034b50,'failed')
  const after=await lstat(path)
  ensure(after.ino===stat.ino&&after.size===stat.size&&after.mtimeMs===stat.mtimeMs,'changed',409)
  await current()
  return zip
 }catch(error){
  if(error.status)throw error
  ensure(false,'failed')
 }finally{
  working=false
  if(folder)await rm(folder,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
 }
}
