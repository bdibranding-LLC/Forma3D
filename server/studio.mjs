import {lstatSync, readFileSync, realpathSync, statSync} from 'node:fs'
import {join, resolve, dirname, basename, sep, isAbsolute, relative} from 'node:path'
import {execFile,execFileSync} from 'node:child_process'
import {promisify} from 'node:util'

const app=resolve(import.meta.dirname,'..')
export const defaultBlenderPath=process.env.FORMA_BLENDER||'C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe'
const windows=process.platform==='win32'
const runFile=promisify(execFile)
export function blenderEnvironment(){
 return Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(MESHY_API_KEY|TRIPO_API_KEY|FORMA_MCP_TOKEN)$/i.test(k)))
}
function fail(message,status=400){throw Object.assign(new Error(message),{status})}
function local(path){
 if(typeof path!=='string'||!isAbsolute(path)||/^[\\/]{2}|[\x00-\x1f]/.test(path))return false
 if(!windows)return true
 return /^[a-z]:[\\/]/i.test(path)&&!/[<>:"|?*]/.test(path.slice(2))&&
  !path.slice(3).split(/[\\/]/).some(part=>/[. ]$/.test(part)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))
}
export {local as isLocalPath}
// A mapped drive letter can look exactly like a local path. Check before
// resolving an unfamiliar volume, including paths typed without the picker.
export function localVolume(path){
 if(!local(path))return false
 if(!windows)return true
 const drive=path.slice(0,2).toUpperCase()
 const system=process.env.SystemRoot||'C:\\Windows'
 if([app,system].some(dir=>dir.slice(0,2).toUpperCase()===drive))return true
 try{
  const ps=join(system,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const type=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-Command',
   '[IO.DriveInfo]::new($env:FORMA_VOLUME).DriveType.ToString()'],
   {env:{...blenderEnvironment(),FORMA_VOLUME:drive+'\\'},windowsHide:true,timeout:5000,encoding:'utf8',stdio:['ignore','pipe','pipe']})
  return ['Fixed','Removable','Ram'].includes(type.trim())
 }catch{return false}
}
function childOf(parent,path){
 const rel=relative(parent,path)
 return rel!==''&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)
}

// Settings may select an installed copy, not turn a browser-supplied filename
// into an arbitrary executable. Portable installs require an explicit trusted
// FORMA_BLENDER environment variable before server startup.
export function blenderExecutable(path=''){
 if(path==='')path=defaultBlenderPath
 if(!localVolume(path))return null
 try{
  const exe=realpathSync.native(path)
  if(!local(exe)||!statSync(exe).isFile())return null
  const name=windows?'blender.exe':'blender'
  if(basename(exe).toLowerCase()!==name||basename(path).toLowerCase()!==name)return null
  const dir=dirname(exe)
  const installed=windows&&childOf(process.env.ProgramFiles||'C:\\Program Files',exe)
  const trusted=local(defaultBlenderPath)&&relative(resolve(defaultBlenderPath),exe)===''
  if(!trusted&&!installed)return null
  if(windows&&(!statSync(join(dir,'5.2/scripts/addons_core/cycles/__init__.py')).isFile()||
                !statSync(join(dir,'python313.dll')).isFile()))return null
  return exe
 }catch{return null}
}

let checking=false
export async function testBlender(path=''){
 const exe=blenderExecutable(path)
 if(!exe)fail('Select an installed Blender 5.2 executable. For portable copies, set FORMA_BLENDER before starting the server.')
 if(checking)fail('A Blender check is already running.')
 checking=true
 try{
  const {stdout}=await runFile(exe,['--background','--factory-startup','--disable-autoexec','--offline-mode',
    '--python-exit-code','1','--python',join(app,'worker','render_devices.py')],
    {cwd:app,timeout:45000,windowsHide:true,maxBuffer:1024*1024,env:blenderEnvironment()})
  const line=stdout.split(/\r?\n/).find(line=>line.startsWith('FORMA_CYCLES '))
  const result=JSON.parse(line.slice('FORMA_CYCLES '.length))
  if(!/^5\.2(?:\.|\s|$)/.test(result.version)||!Array.isArray(result.devices))fail('This editor requires Blender 5.2.')
  return {path:exe,version:result.version,devices:result.devices}
 }catch(error){
  if(error.status)throw error
  fail(error.killed?'Blender did not respond within 45 seconds.':'Blender could not start or report its Cycles devices.')
 }finally{checking=false}
}

const motionFiles=['moves.json','studio/motions.json','studio/motions.bin']
const workerFiles=['studio/poses.json','studio/garment-reference.bin','hair/scalp.json',
 ...['','photo-lips/'].flatMap(folder=>['','-goatee','-mustache','-short','-stubble'].map(style=>'studio/'+folder+'beard'+style+'.hair'))]
const templateFiles=[...workerFiles,'reference/meshy-original.glb',
 ...['','relaxed-lips/','photo-lips/'].flatMap(folder=>['','-t','-relaxed'].map(pose=>'studio/'+folder+'brandon'+pose+'.glb')),
 ...[0,1,2,3,4].flatMap(id=>[37,82].map(angle=>'portraits/'+id+'-'+angle+'.png'))]
const hairFiles=['hair/forma-tags.json','hair/scalp.json','studio/poses.json']
const builtinHair=[1,2,3,4].map(id=>'hair/dense/studio-'+id+'.hair')
const browserFiles=new Set([...motionFiles,...templateFiles,...hairFiles,...builtinHair,'studio-reel.mp4'])
const calibration=['src/ringFit.json','src/wristFit.json','worker/eye_guides.json',
 'worker/mustache_guides.json','worker/ear_drape.json',
 'studio/Brandon-Hair-v48/select_move.py','studio/Brandon-Hair-v48/body_capture.py']

// Only allow ordinary files inside the selected local pack. A junction or
// symlink must not allow an unrelated file to be served from the web root.
function entry(base,name,dir=false){
 try{
  const path=join(base,name),actual=realpathSync.native(path)
  if(!local(actual)||relative(path,actual)!=='')return null
  const stat=statSync(actual)
  return (dir?stat.isDirectory():stat.isFile()&&stat.size>0)?actual:null
 }catch{return null}
}
function readStyles(base,name){
 try{
  const path=entry(base,name)
  if(!path||statSync(path).size>8*1024*1024)return []
  const {styles}=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
  if(!Array.isArray(styles)||styles.some(({root})=>typeof root!=='string'||!/^[a-f0-9]{16}$/.test(root))||
      new Set(styles.map(row=>row.root)).size!==styles.length)return []
  return styles
 }catch{return []}
}

export function studioLibrary(path=''){
 if(path!==''&&!localVolume(path))fail('Choose an absolute folder on this computer.')
 const root=resolve(path||app)
 if(path&&(dirname(root)===root||!entry(root,'.',true)))fail('Choose an existing local library subfolder without links or junctions.')
 const browser=relative(app,root)&&entry(root,'public',true)?'public':'dist'
 const base=join(root,browser)
 const catalog='public/hair/catalog.json'
 const styles=readStyles(root,catalog)
 const hairRoots=styles.every(({root,id})=>id===root||id===1||id===2)
  ?new Map(styles.map(row=>[row.root,row.id])):new Map()
 const missing=[]
 function required(path,exists){
  if(!exists)missing.push(path)
  return !!exists
 }
 function files(names,folder=browser){
  const absent=names.filter(name=>!entry(join(root,folder),name))
  if(absent.length)missing.push(...absent.map(name=>folder+'/'+name))
  return !absent.length
 }
 const hasBlend=required('studio/Brandon-Hair-v48/Brandon-hair-v48.blend',entry(root,'studio/Brandon-Hair-v48/Brandon-hair-v48.blend'))
 const calibrationMissing=calibration.filter(name=>!entry(app,name))
 // The browser uses dist in a built editor. Blender still reads public.
 const sourceFiles=browser==='public'||files(workerFiles,'public')
 const template=files(templateFiles)&&sourceFiles&&hasBlend&&!calibrationMissing.length
 if(hasBlend)missing.push(...calibrationMissing.map(file=>'Editor: '+file))
 // Check one canonical parent per group, then reject links and empty files.
 // Report only the first missing filename in each group on large installations.
 function group(folder,names){
  const dir=entry(root,folder,true)
  for(const name of names){
   try{
    const file=dir&&lstatSync(join(dir,name),{throwIfNoEntry:false})
    if(file?.isFile()&&file.size>0)continue
   }catch{}
   return required(folder+'/'+name,false)
  }
  return true
 }
 const tags=readStyles(base,'hair/forma-tags.json')
 const validTags=tags.length===hairRoots.size&&tags.every(({root,id,label,base})=>
  hairRoots.has(root)&&hairRoots.get(root)===id&&typeof label==='string'&&
  typeof base?.family==='string'&&Array.isArray(base.types)&&Array.isArray(base.tags))
 const validPieces=styles.every(({frame,pieces})=>['mr1','fr1','mk1','mi1'].includes(frame)&&
  Array.isArray(pieces)&&pieces.length&&pieces.every(id=>typeof id==='string'&&/^[a-f0-9]{16}$/.test(id)))
 const pieces=validPieces?new Set(styles.flatMap(row=>row.pieces.map(id=>row.frame+'-'+id+'.npz'))):null
 const hair=[hasBlend,required(catalog,hairRoots.size&&validPieces),files(hairFiles),
  browser==='public'||files(['hair/scalp.json'],'public'),
  required(browser+'/hair/forma-tags.json',validTags),
  group(browser+'/hair/portraits',styles.map(row=>row.root+'.jpg')),
  group(browser+'/hair/models',styles.map(row=>row.root+'.hair')),
  pieces&&group('studio/hair/pieces',pieces)].every(Boolean)
 const assets={template,hair,moves:files(motionFiles),reel:files(['studio-reel.mp4'])}
 function browserFile(urlPath){
  if(/[\\:\x00-\x1f]|\/\/|[. ](?:\/|$)/.test(urlPath))fail('Library asset unavailable.',404)
  if(!/^\/(?:(?:hair|portraits|studio|reference)(?:\/|$)|moves\.json$|studio-reel\.mp4$)/i.test(urlPath))return null
  const name=urlPath.slice(1)
  const id=/^hair\/(?:models|dense)\/([0-9a-f]{16})\.hair$/.exec(name)?.[1]||
           /^hair\/(?:portraits|views)\/([0-9a-f]{16})\.jpg$/.exec(name)?.[1]
  if(browserFiles.has(name)||hairRoots.has(id)){
   const file=entry(base,name)
   if(file)return file
  }
  fail('Library asset unavailable.',404)
 }
 return {assets,hairRoots,browserFile,env:{FORMA_LIBRARY:root},
  summary:{path:root,styles:hairRoots.size,missing:[...new Set(missing)],assets}}
}
