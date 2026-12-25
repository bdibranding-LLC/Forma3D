import {gameAssets} from '../src/gameProfiles.js'
import {saveHandoff} from './gameHandoff.mjs'

const id=value=>typeof value==='string'&&value.length>0&&value.length<=128
const keys=['projectId','revision','settingsRevision','instanceId','includeClips']
function ensure(ok,message,status=400){
 if(!ok)throw Object.assign(Error(message),{status})
}

// The bridge may request a saved item by ID, never upload bytes or choose a
// destination. Resolve the geometry inside the editor's workspace and apply
// the same validation, metadata and atomic publish step as a UI export.
export async function saveMcpHandoff({input,settings,state,checkAsset,render}){
 ensure(input&&Object.keys(input).every(k=>keys.includes(k))&&id(input.projectId)&&id(input.revision)&&
  (input.instanceId===undefined||id(input.instanceId))&&
  (input.settingsRevision===null||id(input.settingsRevision)),'Choose a project and revision for the game export.')
 const {preferences,revision,workspace}=state
 const unchanged=()=>{
  ensure(preferences.integrations==='enabled','Game exports require write access in Forma3D.',403)
  ensure(settings.active===state&&!settings.updating&&input.settingsRevision===revision,'Settings changed. Check Forma3D and try again.',409)
 }
 unchanged()
 const db=await workspace.read()
 unchanged()
 ensure(db?.revision===input.revision,'Workspace changed. Review the latest revision and try again.',409)
 const project=db.projects.find(p=>p.id===input.projectId)
 ensure(project?.source==='import','Choose a saved non-template project.')
 if(project.mode==='scene')ensure(input.instanceId,'Choose a visible walk or take instance from forma_get_scene.')
 else ensure(input.instanceId===undefined,'Only a scene accepts an instanceId.')
 const item=gameAssets(project).find(i=>i.instance===input.instanceId)
 ensure(item,'Select a visible prop, environment, rigged walk or captured video take.')
 ensure(input.includeClips===undefined||(item.kind==='prop'&&typeof input.includeClips==='boolean'),'Only game prop exports accept includeClips.')
 const query=new URLSearchParams({project:project.id,revision:db.revision,settings:revision??'',instance:input.instanceId??''})
 const bytes=item.body?Buffer.alloc(0):Buffer.from(await render({project,state,checkAsset,includeClips:input.includeClips}))
 unchanged()
 ensure(bytes.length<=200*1024*1024,'Game export exceeds 200 MB.')
 const result=await saveHandoff({query,bytes,settings,state,checkAsset})
 return {format:'game',status:'done',profile:preferences.gameProfile,kind:item.kind,revision:db.revision,...result}
}
