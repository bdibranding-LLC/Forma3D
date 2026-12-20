import {character} from './model.js'
import {environmentDefaults,normalizeEnvironment} from './environmentSettings.js'

export const environmentPresets=[
 {name:'Garden studio',settings:environmentDefaults.room},
 {name:'City loft',settings:normalizeEnvironment({kind:'room',width:9,depth:6,height:4.2,
   wallColor:'#637487',floorColor:'#9F6B45',trimColor:'#364253',door:false})},
 {name:'Pine clearing',settings:environmentDefaults.terrain},
 {name:'Autumn ridge',settings:normalizeEnvironment({kind:'terrain',width:30,depth:26,relief:4.2,
   seed:108,trees:37,groundColor:'#B7A364',treeColor:'#B76431'})},
]

export function validEnvironment(settings){
 if(!settings||!Object.hasOwn(environmentDefaults,settings.kind))return false
 const expected=normalizeEnvironment(settings)
 // Existing room projects and their scene snapshots predate the hinged door.
 if(settings.kind==='room'&&!Object.hasOwn(settings,'doorLeaf')&&!Object.hasOwn(settings,'doorAngle')){
  delete expected.doorLeaf
  delete expected.doorAngle
 }
 return Object.keys(settings).length===Object.keys(expected).length&&
  Object.entries(expected).every(([key,value])=>settings[key]===value)
}

export function environmentProject(name,kind='room'){
 return {...character(name),mode:'environment',stage:6,environment:normalizeEnvironment({kind}),
  lighting:{preset:'daylight',exposure:0}}
}

// Use exactly the same assembly, camera and export code as an environment
// placed in a scene. Only its small set of parameters goes into the workspace.
export function environmentPreview(p){
 return {mode:'scene',name:p.name,active:null,instances:[{id:p.id,name:p.name,project:p,enabled:true,
  position:[0,0,0],rotation:[0,0,0],scale:1}]}
}
