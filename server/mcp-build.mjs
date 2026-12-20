import {selectedHair} from '../src/hair.js'
import {hasGroom,parseHairColor} from '../src/hairColor.js'
import {editedLine,getHairline} from '../src/hairline.js'
import {supported} from '../src/headLock.js'
import {exportBeard,exportParts,missingAsset} from '../src/model.js'
import {displayPose} from '../src/poses.js'
import {lightingFor,renderSettings} from '../src/renderSettings.js'
import {buildSceneInput} from '../src/sceneBuild.js'
import {faceSettings} from '../src/sculpt.js'
import {buildCharacter} from '../src/storage.js'

// The interactive camera belongs to a browser tab and isn't saved with the project.
function frontRender(project,quality){
 const frame={width:4,height:5,position:[0,.9,5],target:[0,.9,0],quaternion:[0,0,0,1],fov:28}
 const {preset,exposure}=lightingFor(project)
 const render=renderSettings(frame,{preset,exposure},quality)
 // Objects have no assumed height or origin. The worker has their mesh bounds.
 if(project.source==='import'&&['object','scene','environment'].includes(project.mode))render.fitObject=true
 const pose=displayPose(project)
 if(pose)render.pose=pose
 return render
}

function transform({position,rotation,scale}){
 return {position,rotation,scale}
}

// Only Forma's existing build endpoint can resolve asset keys or choose output paths.
export async function queueBuild(api,project,library,format,health){
 if(!['blend','preview','final'].includes(format))throw Error('Choose blend, preview or final as the export format.')
 if(!health?.assets)throw Error('Restart Forma to check which local assets are installed.')
 if(!health.blender)throw Error('Blender 5.2 was not found. Set FORMA_BLENDER to its executable and restart Forma.')
 if(!['brandon','import'].includes(project?.source)||!Array.isArray(project.files))throw Error('Choose a valid saved character.')
 if(project.mode==='scene'||project.mode==='environment'){
  if(!health.sceneMode)throw Error('Restart Forma to enable Scene Mode.')
  const render=format==='blend'?undefined:frontRender(project,format)
  const input=buildSceneInput(project,render)
  if(!health.environmentMode&&input.instances.some(i=>i.project.mode==='environment'))throw Error('Restart Forma to enable Environment Mode.')
  return api('build','POST',input)
 }
 if(!supported(project))throw Error('Restore the saved head revision before exporting.')
 const missing=missingAsset(project,health.assets)
 if(missing)throw Error('Restore the '+missing+' before exporting.')
 const {name,source,move,shirt,hair,hairFit}=project
 const cut=selectedHair(library,project)
 if(typeof hair==='string'&&!cut)throw Error('The saved hairstyle is unavailable in the installed library.')
 // The standalone groom worker also opens the template to fit its hair.
 if(source==='import'&&cut&&!health.assets.template)throw Error('Restore the Brandon template to fit the imported character’s hairstyle.')
 const parts=exportParts(project).map(part=>{
  const {key,name,kind,fitFeet,fitBody,hiddenLayers,outfitColors,objectEdits}=part
  return {key,name,kind,fitFeet,fitBody,hiddenLayers,outfitColors,objectEdits,...transform(part)}
 })
 if(source==='import'&&!parts.length&&!cut)throw Error('Choose a hairstyle or enable a mesh before exporting.')
 const input={name,source,move,shirt:shirt??null,parts,hair,hairFit:hairFit?transform(hairFit):undefined,
  hairColor:hasGroom(project)?parseHairColor(project.hairColor):null,
  hairline:editedLine(project)?getHairline(project):null,beard:exportBeard(project),...faceSettings(project)}
 if(format!=='blend')input.render=frontRender(project,format)
 else if(cut)input.hairInfo={label:cut.label,tags:[...new Set([cut.family,cut.presentation,cut.length,...cut.types,...cut.tags])]}
 return buildCharacter(project,input,api)
}
