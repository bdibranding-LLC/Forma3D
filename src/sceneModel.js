import {character,included} from './model.js'
import {snapshotHead,supported} from './headLock.js'
import {validEnvironment} from './environmentModel.js'
import {validTakeTiming} from './takeTiming.js'
import {choreographyFiles,removeActorLink,validChoreography} from './choreography.js'

export const sceneLimit=32
export const visibleInstances=p=>p.instances.filter(item=>item.enabled)
export const sceneProject=name=>({...character(name),mode:'scene',stage:6,instances:[]})
const placeable=p=>p&&p.mode!=='scene'&&['import','brandon'].includes(p.source)&&supported(p)&&
  (p.mode==='environment'?validEnvironment(p.environment):p.source==='brandon'||included(p).length>0)
export const libraryProjects=projects=>projects.filter(placeable)

// Only object projects support placing a single part. Match the same
// visible mesh set that sceneSnapshot accepts, including one-part objects.
export function sceneAssetMatches(library,query,filter='all'){
 const term=query.trim().toLowerCase()
 const matches=[]
 for(const source of library){
  if(filter!=='all'&&(source.mode||'character')!==filter)continue
  const files=source.mode==='object'?included(source):[]
  const parts=term?files.filter(file=>file.name?.toLowerCase().includes(term)):[]
  if(parts.length||source.name.toLowerCase().includes(term))
   matches.push({source,parts:parts.length?parts:files,matched:parts.length>0})
 }
 return matches
}

// Assets stay in the workspace's immutable store. Keep only what this placement
// needs to render. A scene version should survive source edits and detachment.
const snapshotFields=['id','name','source','mode','stage','headRevision','pose','move','shirt','relaxedLips',
 'matchedLips','sculpt','beard','beardColor','mustache','hair','hairFit','hairColor','hairlines',
 'necklace','piercings','rings','wristwear','environment']
export function sceneSnapshot(p,fileKey){
 if(!placeable(p))throw Error('Choose an environment or a project with a visible mesh.')
 const source=snapshotHead(p)
 const copy=Object.fromEntries(snapshotFields.filter(k=>source[k]!==undefined).map(k=>[k,source[k]]))
 const visible=included(source)
 if(fileKey!=null){
  const file=visible.find(f=>f.key===fileKey)
  if(source.mode!=='object'||!file)throw Error('This object is no longer visible in the source project.')
  copy.files=[file]
 }else{
  const extras=new Set((source.piercings||[]).filter(v=>v.enabled&&v.style==='import').map(v=>v.piercingKey))
  if(source.necklace?.enabled&&source.necklace.shape==='import')extras.add(source.necklace.pendantKey)
  copy.files=source.files.filter(f=>visible.includes(f)||extras.has(f.key))
 }
 return structuredClone(copy)
}

function nextName(scene,base){
 const names=new Set(scene.instances.map(i=>i.name))
 let n=2,name=base.slice(0,72)
 while(names.has(name))name=base.slice(0,64)+' '+n++
 return name
}
function nextPosition(scene,project){
 // Align adjoining rooms or terrain along X, keeping the center of the
 // first environment free for the first actor. Drops have explicit positions.
 if(project.mode==='environment'){
  const neighbors=scene.instances.filter(i=>i.enabled&&i.project.mode==='environment')
  if(!neighbors.length)return [0,0,0]
  const right=Math.max(...neighbors.map(i=>{
   const {width,depth}=i.project.environment
   const yaw=i.rotation[1]*Math.PI/180
   return i.position[0]+i.scale*(width*Math.abs(Math.cos(yaw))+depth*Math.abs(Math.sin(yaw)))/2
  }))
  const x=right+project.environment.width/2
  return [Math.abs(x)>10000?0:x,0,0]
 }
 const items=scene.instances.filter(i=>i.project.mode!=='environment')
 for(let n=0;;n++){
  const x=[0,1.4,-1.4,2.8,-2.8][n%5],z=n<5?0:-Math.floor(n/5)*1.4
  if(!items.some(i=>Math.hypot(i.position[0]-x,i.position[2]-z)<.1))return [x,0,z]
 }
}
export function validPlacement({position,rotation,scale}){
 return [position,rotation].every(v=>Array.isArray(v)&&v.length===3&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<=10000))
  &&Number.isFinite(scale)&&scale>=.00001&&scale<=10000
}
function insert(scene,item){
 if(scene.mode!=='scene'||scene.instances.length>=sceneLimit)throw Error('A scene can have up to 32 items.')
 if(!validPlacement(item))throw Error('Check the item position, rotation and scale.')
 const next={...item,name:nextName(scene,item.name),enabled:true,id:crypto.randomUUID()}
 return {instances:[...scene.instances,next],active:next.id}
}
export function addInstance(scene,source,position,fileKey){
 const project=sceneSnapshot(source,fileKey)
 return insert(scene,{sourceId:source.id,...(fileKey?{fileKey}:{}),project,
  name:fileKey?project.files[0].name:source.name,
  position:position?[...position]:nextPosition(scene,project),
  rotation:[0,0,0],scale:1})
}
function findInstance(scene,id){
 const item=scene.instances.find(i=>i.id===id)
 if(!item)throw Error('Select an item in the scene.')
 return item
}
export function duplicateInstance(scene,id){
 const item=findInstance(scene,id)
 const position=[...item.position]
 position[0]+=position[0]>9999?-1:1
 return insert(scene,{...structuredClone(item),position})
}
export function snapValue(value,step){
 if(!step)return value
 const limit=Math.floor(10000/step)
 const steps=Math.round(Number((value/step).toFixed(9)))
 return Number((Math.max(-limit,Math.min(limit,steps))*step).toFixed(7))
}

// Only the primary selection is saved with the scene. Shift toggles a
// visible member and keeps the first selected pivot under the move handle.
export function selectSceneItems(scene,ids,id,shift){
 if(!shift)return id?[id]:[]
 const visible=new Set(visibleInstances(scene).map(item=>item.id))
 if(!visible.has(id))return ids
 const group=ids.filter(key=>visible.has(key))
 return group.includes(id)?group.filter(key=>key!==id):[...group,id]
}

// Use one world-space translation for every member, with snapping applied
// once at the handle. Reject the complete move if any member would overflow.
export function translateSceneItems(scene,ids,target,step=0){
 if(!Array.isArray(target)||target.length!==3||!target.every(n=>Number.isFinite(n)&&Math.abs(n)<=10000))return null
 const selected=new Set(ids)
 const items=scene.instances.filter(i=>selected.has(i.id)&&i.enabled)
 const anchor=items.find(item=>item.id===ids[0])
 if(!anchor||items.length!==ids.length)return null
 const delta=target.map((n,i)=>n===anchor.position[i]?0:snapValue(n,step)-anchor.position[i])
 if(!delta.some(Boolean))return {instances:scene.instances}
 const moved=new Map()
 for(const item of items){
  const position=item.position.map((n,i)=>delta[i]?Number((n+delta[i]).toFixed(7)):n)
  const next={...item,position}
  if(!validPlacement(next))return null
  moved.set(item.id,next)
 }
 return {instances:scene.instances.map(i=>moved.get(i.id)??i)}
}

export const originDistance=(a,b)=>Math.hypot(...a.position.map((n,i)=>n-b.position[i]))

// Return a single patch so an entire pattern can be undone together. The
// original stays at the start of the row or the centre of the ring.
export function duplicatePattern(scene,id,{kind,count,spacing,axis='x'}){
 const item=findInstance(scene,id)
 if(!Number.isInteger(count)||count<1||count>sceneLimit-scene.instances.length)
  throw Error('Check the number of copies.')
 if(!['row','circle'].includes(kind)||!['x','y','z'].includes(axis)||!Number.isFinite(spacing)||
    Math.abs(spacing)<.001||(kind==='circle'&&spacing<0))throw Error('Check the pattern spacing.')
 let patch={instances:scene.instances}
 for(let i=0;i<count;i++){
  const position=[...item.position]
  if(kind==='row')position['xyz'.indexOf(axis)]+=(i+1)*spacing
  else {
   const angle=2*Math.PI*i/count
   position[0]+=Math.cos(angle)*spacing
   position[2]+=Math.sin(angle)*spacing
  }
  patch=insert({...scene,...patch},{...structuredClone(item),position:position.map(n=>Number(n.toFixed(7))+0)})
 }
 return patch
}
export function updateInstance(scene,id,patch){
 const item=findInstance(scene,id)
 const next={...item,...patch}
 if(patch.motion&&!validTakeTiming(patch.motion))throw Error('Check the take timing.')
 if(!validChoreography(next))throw Error('Check the timeline, path or interaction settings.')
 if(!validPlacement(next))throw Error('Check the item position, rotation and scale.')
 return {instances:scene.instances.map(i=>i.id===id?next:i)}
}
export function refreshInstance(scene,id,source){
 const item=findInstance(scene,id)
 if(!source||source.id!==item.sourceId)throw Error('The original asset is unavailable.')
 if(item.motion)throw Error('Remove the animation before refreshing this copy.')
 return updateInstance(scene,id,{project:sceneSnapshot(source,item.fileKey)})
}
export function removeInstance(scene,id){
 const instances=scene.instances.filter(i=>i.id!==id).map(i=>removeActorLink(i,id))
 const change={instances,active:scene.active===id?instances.at(-1)?.id??null:scene.active}
 if(scene.director?.shots.some(s=>s.trackId===id))change.director={...scene.director,
  shots:scene.director.shots.map(s=>s.trackId===id?{...s,trackId:null}:s)}
 return change
}
export function sceneFiles(p){
 const assets=new Map()
 for(const item of p.instances){
  for(const file of choreographyFiles(item))assets.set(file.key,file)
  for(const project of [item.project,item.motion?.original]){
   for(const file of project?.files??[])assets.set(file.key,file)
  }
 }
 return [...assets.values()]
}
