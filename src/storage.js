import {useCallback,useEffect,useLayoutEffect,useState,useRef} from 'react'
import {character,restoreOutfit} from './model.js'
import {pinHead} from './headLock.js'
import {makeVersion} from './versions.js'
import {topLayers} from './outfitColors.js'
import {effectiveNecklace} from './wardrobe.js'
import {activePiercings,earring,validPiercings} from './piercings.js'
import {activeWristwear,validWristwear} from './wristwear.js'
import {activeRings,validRings} from './rings.js'
import {createSaveQueue,copyConflict} from './saveQueue.js'

export async function api(path,method='GET',data){
 const binary=data instanceof Blob
 const res=await fetch('/api/'+path,{method,headers:binary?{}:{'Content-Type':'application/json'},body:binary?data:JSON.stringify(data)})
 const value=await res.json().catch(()=>undefined)
 if(!res.ok||value===undefined)throw Object.assign(Error(value?.error||'Forma could not read the server response.'),{status:res.status})
 return value
}

// A Forma server started before the update would silently discard these fields.
export async function buildCharacter(project,input){
 const necklace=effectiveNecklace(project)
 if(project.necklace?.enabled&&!necklace)throw Error('Check the necklace settings in Wardrobe before exporting.')
 const piercings=activePiercings(project)
 if(project.piercings!=null&&(!validPiercings(project.piercings)||(project.source!=='brandon'&&project.piercings.length)))
  throw Error('Check the piercing settings in Wardrobe before exporting.')
 const wristwear=activeWristwear(project)
 if(project.wristwear!=null&&(!validWristwear(project.wristwear)||(project.source!=='brandon'&&project.wristwear.length)))
  throw Error('Check the watches and bracelets in Wardrobe before exporting.')
 const rings=activeRings(project)
 if(project.rings!=null&&(!validRings(project.rings)||(project.source!=='brandon'&&project.rings.length)))
  throw Error('Check the rings in Wardrobe before exporting.')
 if(necklace||piercings.length||wristwear.length||rings.length||input.parts.some(part=>part.hiddenLayers?.length)){
  const health=await api('health')
  if(rings.length&&!health.rings)throw Error('Restart Forma with Launch Forma.cmd to export rings.')
  if(wristwear.length&&!health.wristwear)throw Error('Restart Forma with Launch Forma.cmd to export watches and bracelets.')
  if(!health.wardrobe||(piercings.length&&!health.piercings))throw Error('Restart Forma with Launch Forma.cmd to enable wardrobe export.')
  if(health.piercings<2&&piercings.some(p=>earring(p.style)))throw Error('Close the Forma server and reopen Launch Forma.cmd to export the new earrings.')
 }
 return api('build','POST',{...input,necklace:necklace||undefined,piercings:piercings.length?piercings:undefined,
  wristwear:wristwear.length?wristwear:undefined,rings:rings.length?rings:undefined})
}

async function loadWorkspace(){
 const value=await api('workspace')
 if(value===null)return null
 if(!value.revision)throw Error('Restart Forma to enable versioned saves.')
 const projects=value.projects.map(p=>{
  const project=pinHead(restoreOutfit(p))
  return project.source==='brandon'&&p.matchedLips===undefined&&p.relaxedLips!==false?
    {...project,relaxedLips:true,matchedLips:true}:project
 })
 // Upgrade in memory only. The first normal save commits these checkpoints
 // along with the user's edit and keeps the pre-upgrade bytes in recovery.
 if(value.revision.startsWith('legacy-')&&!value.versions){
  value.versions=Object.fromEntries(projects.map(p=>[p.id,[makeVersion(
   p.source==='brandon'?{...p,relaxedLips:false,matchedLips:false}:p,'Starting look','initial')]]))
 }
 projects.forEach((p,i)=>{
  if(!p.matchedLips||value.projects[i].matchedLips!==undefined)return
  const prior=makeVersion({...p,matchedLips:false},'Before lip match','initial')
  value.versions={...value.versions,[p.id]:[prior,...(value.versions?.[p.id]||[])]}
 })
 return {...value,projects}
}

export async function openWorkspace(){
 const [{assets},saved]=await Promise.all([api('health'),loadWorkspace()])
 if(!assets)throw Error('Restart Forma to check which local assets are installed.')
 if(saved)return {assets,saved,db:saved}
 const first=assets.template?pinHead(character('Brandon','brandon',true)):character('Untitled character')
 return {assets,saved:null,db:{version:1,current:first.id,projects:[first]}}
}

export function useWorkspace(){
 const writer=useRef(null)
 const [assets,setAssets]=useState(null)
 const [db,setDb]=useState(null),[save,setSave]=useState('Loading'),[error,setError]=useState('')
 const install=useCallback((saved,local=saved)=>{
  writer.current?.dispose()
  writer.current=createSaveQueue(saved,input=>api('workspace','POST',input),setSave)
  setDb(local)
 },[])
 useEffect(()=>{
  let live=true
  openWorkspace().then(({assets,saved,db})=>{
   if(!live)return
   setAssets(assets)
   install(saved,db)
  }).catch(err=>{if(live)setError(err.message)})
  return ()=>{live=false;writer.current?.dispose();writer.current=null}
 },[install])
 useLayoutEffect(()=>{if(db)writer.current.edit(db)},[db])
 const saving=!!db&&save!=='Saved locally'
 useLayoutEffect(()=>{
  // Do not submit an unverifiable workspace from a closing or frozen tab.
  if(!saving)return
  function warn(e){e.preventDefault();e.returnValue=true}
  window.addEventListener('beforeunload',warn)
  return ()=>window.removeEventListener('beforeunload',warn)
 },[saving])
 const retry=useCallback(()=>writer.current?.retry(),[])
 const resolveConflict=useCallback(async choice=>{
  const previous=writer.current
  if(!previous?.conflict||!['copy','reload'].includes(choice))throw Error('No matching conflict to resolve.')
  const local=previous.latest
  const latest=await loadWorkspace()
  if(!latest)throw Error('The saved workspace is unavailable. Your edits are still here.')
  if(writer.current!==previous||previous.latest!==local)throw Error('This tab changed. Please review your edits again.')
  const next=choice==='copy'?copyConflict(local,latest):latest
  install(latest,next)
  return next.projects.find(p=>p.id===next.current)
 },[install])
 return {db,setDb,assets,save,error,saving,conflict:save==='Save conflict',resolveConflict,retry}
}

export function download(blob,name){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
export async function upload(file,kind,stage){
 const type=file.name.split('.').pop().toLowerCase()
 if(file.size>200*1024**2)throw Error('Choose a file under 200 MB.')
 const {key}=await api('assets/'+type,'POST',file)
 const layers=kind==='Top'&&type==='glb'?await topLayers(file):undefined
 return {key,type,kind,stage,name:file.name,size:file.size,enabled:true,scale:1,rotation:[0,0,0],position:[0,0,0],
   ...(layers?{topLayers:layers}:{})}
}
export const asset=f=>'/api/assets/'+f.key
export const readable=name=>name.replaceAll('_',' ').replace(/^./,v=>v.toUpperCase())
