import {profileDefaults} from './gameProfiles.js'
import {cleanupDefaults} from './cleanupProfiles.js'

export const preferenceDefaults=Object.freeze({
 blenderPath:'',device:'auto',projectPath:'',exportPath:'',libraryPath:'',trackingPath:'',
 saveDelay:1000,retention:30,startup:'choose',theme:'dark',language:'en',
 quality:'auto',shadows:true,antialias:true,fps:60,frameStats:false,webgpu:false,
 exportFormat:'blend',renderQuality:'final',naming:'character',prefix:'Forma3D',
 handoffPath:'',gameProfile:'unreal',gameProfiles:profileDefaults,cleanupProfiles:cleanupDefaults,
 localOnly:true,integrations:'enabled',updateCheck:false
})
