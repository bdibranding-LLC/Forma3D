import {lstatSync,mkdirSync,readdirSync,readFileSync,realpathSync,renameSync,rmdirSync} from 'node:fs'
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path'

const install=resolve(import.meta.dirname,'..')

export function formaPort(value=process.env.FORMA_PORT??'47831'){
 if(!/^[1-9]\d{0,4}$/.test(value)||Number(value)>65535)
  throw Error('Invalid FORMA_PORT. Use a port from 1 to 65535.')
 return Number(value)
}

function entry(path){
 return lstatSync(path,{throwIfNoEntry:false})
}
function folder(path){
 const info=entry(path)
 if(info&&!info.isDirectory())throw Error('Expected an ordinary Forma3D storage folder without links or junctions: '+path)
 return !!info
}
function defaults(root,legacy=false){
 return {data:join(root,'data'),exports:join(root,'exports'),legacy}
}
export function managed(root=install){
 return entry(join(root,'.forma3d-managed'))?.isFile()&&
  entry(join(root,'runtime'))?.isDirectory()&&entry(join(root,'runtime','node.exe'))?.isFile()&&
  !entry(join(root,'.git'))
}

// Only installer-managed copies own a sibling storage directory. Never relocate
// files implicitly: older installs can contain absolute paths and saved keys.
export function storagePaths(root=install){
 if(!managed(root))return defaults(root)
 const home=root+' User Data'
 if(entry(home+'.migrating'))throw Error('Check the unfinished Forma3D storage move in '+home+'.migrating before opening the editor.')
 const data=folder(join(root,'data')),exports=folder(join(root,'exports'))
 if(data||exports)return defaults(root,true)
 if(folder(home)){
  folder(join(home,'data'))
  folder(join(home,'exports'))
 }
 return defaults(home)
}

function checkTree(path,device){
 const remaining=[path]
 while(remaining.length){
  const file=remaining.pop(),info=lstatSync(file)
  if(info.dev!==device||info.isSymbolicLink()||(!info.isDirectory()&&(!info.isFile()||info.nlink>1)))
   throw Error('Storage contains a link, junction, special file or another volume. Keep the existing folders.')
  if(info.isDirectory())for(const name of readdirSync(file))remaining.push(join(file,name))
 }
}
function contains(dir,path){
 const diff=relative(dir,path)
 return diff!=='..'&&!diff.startsWith('..'+sep)&&!isAbsolute(diff)
}
// Only active configuration and workspace references affect reopening. Job
// reports under jobs/ are inert history and can contain historical file paths.
function checkReferences(data,name,dirs){
 const file=join(data,name),info=entry(file)
 if(!info)return
 let value
 try{
  if(!info.isFile()||info.size>16*1024*1024)throw Error()
  value=JSON.parse(readFileSync(file,'utf8'))
 }catch{throw Error('Could not check '+name+'. Repair the file before moving storage.')}
 const remaining=[value]
 while(remaining.length){
  const item=remaining.pop()
  if(typeof item==='string'&&isAbsolute(item)&&dirs.some(dir=>contains(dir,item)))
   throw Error(name+' contains an absolute path inside the old folders. Update that path before moving storage.')
  if(item&&typeof item==='object')for(const child of Object.values(item))remaining.push(child)
 }
}

// The installer runs this explicitly with the editor closed. Stage on the same
// volume so all files (including large media and encrypted keys) remain intact.
export function migrateData(root=install,rename=renameSync){
 if(!isAbsolute(root)||dirname(root)===root||/^[\\/]{2}/.test(root)||!managed(root)||
    relative(root,realpathSync.native(root)))throw Error('A managed local Forma3D installation is required.')
 const {data,exports,legacy}=storagePaths(root)
 if(!legacy)return 'Forma3D already uses separate storage.'
 const home=root+' User Data',stage=home+'.migrating'
 if(entry(home))throw Error('The destination already exists. No folders were merged.')
 const names=['data','exports'].filter(name=>entry(join(root,name)))
 const device=lstatSync(dirname(root)).dev
 for(const name of names)checkTree(join(root,name),device)
 for(const file of ['settings.json','workspace.json'])checkReferences(data,file,[data,exports])

 const moved=[]
 mkdirSync(stage)
 try{
  for(const name of names){
   rename(join(root,name),join(stage,name))
   moved.push(name)
  }
  if(entry(home))throw Error('The destination already exists.')
  rename(stage,home)
 }catch(error){
  for(const name of moved.reverse()){
   const target=join(root,name)
   try{if(!entry(target))rename(join(stage,name),target)}catch{/* Keep staged files for manual recovery. */}
  }
  // Remove only the empty staging directory created by this attempt.
  try{rmdirSync(stage)}catch{
   throw Error('The move was interrupted. Check '+stage+' and '+root+' before restarting. No files were overwritten.')
  }
  throw Error('The move failed. Original folders are still in place. '+error.message)
 }
 return 'Moved Forma3D storage to '+home
}

if(import.meta.main){
 try{
  if(process.argv.length!==3||process.argv[2]!=='--migrate-data')throw Error('Expected --migrate-data with no path argument.')
  console.log(migrateData())
 }catch(error){console.error(error.message);process.exitCode=1}
}
