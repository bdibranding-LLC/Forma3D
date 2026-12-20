import {isDeepStrictEqual} from 'node:util'
import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {beardStyle,beardStyles} from '../src/beardStyles.js'
import {hasMustache,pickBeard,toggleMustache} from '../src/facialHair.js'
import {hairValue} from '../src/hair.js'
import {pinHead,supported} from '../src/headLock.js'
import {character,included,missingAsset,steps} from '../src/model.js'
import {displayPose,poseOptions} from '../src/poses.js'
import {lightingFor,lightPresets} from '../src/renderSettings.js'
import {addInstance,libraryProjects,sceneProject,updateInstance,visibleInstances} from '../src/sceneModel.js'
import {densityDefaults,dimensions,lipMode,lipSettings,sculptFor,validSculpt} from '../src/sculpt.js'
import {activeProject,addVersion,editProject,makeVersion,variantOf,versionsFor} from '../src/versions.js'

export const projectId=z.string().min(1).max(128).describe('Saved project ID from forma_list_characters or forma_list_library.')
export const revision=z.string().min(1).max(128).describe('Latest workspace revision returned by a project listing, read or write.')
export const name=z.string().trim().min(1).max(64).regex(/^[^\x00-\x1f]+$/)
const vector=z.array(z.number().min(-10000).max(10000)).length(3)
export const placement={
 projectId:projectId.describe('Destination scene project ID.'),
 sourceId:projectId.describe('Source asset project ID from forma_list_library.'),
 partIndex:z.int().min(0).optional().describe('Optional visible object part index from forma_list_library. Omit to place the entire asset.'),
 revision,name:name.optional().describe('Optional name for this placement.'),
 position:vector.optional().describe('XYZ position in metres, Y up. Omit to use automatic spacing.'),
 rotation:vector.optional().describe('XYZ rotation in degrees.'),
 scale:z.number().min(.00001).max(10000).optional().describe('Uniform scale multiplier.')
}
const color=z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().describe('Hex #RRGGBB or null for original.')
const sculpt=z.strictObject({
 ...Object.fromEntries([...dimensions,'lashLength'].map(key=>[key,z.int().min(-100).max(100).optional()])),
 ...Object.fromEntries(Object.keys(densityDefaults).map(key=>[key,z.int().min(0).max(100).optional()])),
 eyeColor:color.optional(),browColor:color.optional(),lashColor:color.optional(),skinTone:color.optional()
}).refine(v=>Object.keys(v).length>0&&validSculpt(v),'Provide at least one valid sculpt adjustment.')
export const changes=z.strictObject({
 name:name.optional(),
 hair:z.union([z.int().min(0).max(4),z.string().regex(/^[a-f0-9]{16}$/)]).optional()
  .describe('Use hair from forma_search_hairstyles for this source. 0 removes hair. Quick picks 1–4 require Brandon.'),
 hairColor:color.optional(),
 lighting:z.strictObject({preset:z.enum(Object.keys(lightPresets)),exposure:z.number().min(-2).max(2)}).optional(),
 shirt:color.optional(),beard:z.enum(beardStyles.map(b=>b.id)).optional(),mustache:z.boolean().optional(),
 beardColor:z.union([color,z.literal('hair')]).optional(),
 lips:z.enum(['matched','relaxed','previous']).optional(),sculpt:sculpt.optional(),
 pose:z.enum(poseOptions.map(([pose])=>pose)).optional(),
 move:z.int().min(1).max(46).optional().describe('Animation ID for .blend exports.')
}).refine(v=>Object.keys(v).length>0,'Supply one or more changes.')

export function getProject(db,id){
 const p=activeProject(db,id)
 if(!p)throw Error('No saved character with that ID. Call forma_list_characters.')
 return p
}

export function summarize(p){
 if(p.mode==='environment')return {projectId:p.id,name:p.name,source:p.source,stage:'Environment mode',visibleMeshes:1}
 return {projectId:p.id,name:p.name,source:p.source,stage:p.mode==='object'?'Object mode':steps[p.stage]?.title,visibleMeshes:included(p).length}
}

export function describeProject(db,p){
 if(p.mode==='scene')return describeScene(db,p)
 if(p.mode==='environment')return {revision:db.revision,...summarize(p),settings:{environment:p.environment,lighting:lightingFor(p)},versions:versionsFor(db,p.id).length}
 const settings={hair:p.hair,hairColor:p.hairColor??null,lighting:lightingFor(p)}
 if(p.source==='brandon')Object.assign(settings,{
  shirt:p.shirt??null,move:p.move,pose:displayPose(p),beard:beardStyle(p),mustache:hasMustache(p),
  beardColor:p.beardColor??null,lips:lipMode(p),sculpt:sculptFor(p)
 })
 return {revision:db.revision,...summarize(p),settings,versions:versionsFor(db,p.id).length}
}

function uniqueName(db,value,id){
 if(db.projects.some(p=>p.id!==id&&p.name.toLowerCase()===value.toLowerCase()))
  throw Error('A project already has this name.')
}

async function save(api,db,p){
 const writeId=randomUUID()
 const ack=await api('workspace','POST',{...db,writeId})
 if(!ack?.ok||ack.revision!==writeId)throw Error('Save not confirmed. Check the latest revision before trying again.')
 return {...describeProject(db,p),revision:writeId}
}

export function createProject(api,db,assets,{name,source,fromProjectId}){
 if(source&&fromProjectId)throw Error('Choose either source or fromProjectId.')
 uniqueName(db,name)
 const p=fromProjectId?{...variantOf(db,getProject(db,fromProjectId)),name}:pinHead(character(name,source))
 if(p.mode==='scene')throw Error('Use forma_create_scene to start a scene.')
 if(!supported(p))throw Error('The saved head revision is unsupported.')
 if(p.source==='brandon'&&!assets.template)throw Error('The Brandon template is not installed.')
 return save(api,{...db,current:db.current??p.id,projects:[...db.projects,p]},p)
}

export async function updateProject(api,db,assets,library,{projectId,changes}){
 const p=getProject(db,projectId)
 if(p.mode==='scene')throw Error('Use forma_place_asset to add an asset to a scene.')
 if(p.mode==='environment'&&Object.keys(changes).some(k=>!['name','lighting'].includes(k)))
  throw Error('Environment mode supports name and lighting changes only.')
 if(!supported(p))throw Error('The saved head revision is unsupported.')
 if(p.mode==='object'&&Object.keys(changes).some(k=>!['name','lighting'].includes(k)))
  throw Error('Object mode supports name and lighting changes only.')
 if(p.source!=='brandon'&&Object.keys(changes).some(k=>!['name','hair','hairColor','lighting'].includes(k)))
  throw Error('Custom characters support name, hair, hairColor and lighting only.')
 const {lips,sculpt,beard,mustache,...patch}=changes
 if(patch.name)uniqueName(db,patch.name,p.id)
 if(typeof patch.hair==='string'){
  if(!assets.hair||!(await library()).some(s=>hairValue(s,p.source)===patch.hair))
   throw Error('Unknown hairstyle. Use forma_search_hairstyles with the character source.')
 }else if(patch.hair&&p.source!=='brandon')throw Error('Quick picks 1–4 require Brandon.')
 if(patch.hair!==undefined&&patch.hair!==p.hair){
  patch.active=null
  if(p.source==='import'&&!patch.hair)patch.hairFit=null
 }
 if(lips)Object.assign(patch,lipSettings(lips))
 if(sculpt)patch.sculpt={...p.sculpt,...sculpt}
 if(beard)Object.assign(patch,pickBeard(p,beard))
 if(mustache!==undefined){
  if(beard==='shaved'&&mustache||beard==='mustache'&&!mustache)throw Error('The beard style conflicts with the mustache setting.')
  Object.assign(patch,toggleMustache({...p,...patch},mustache))
 }
 if(Object.keys(patch).every(k=>isDeepStrictEqual(patch[k],p[k])))return describeProject(db,p)
 return saveEdit(api,db,p,patch)
}

function saveEdit(api,db,p,patch){
 const checkpoint=makeVersion(p,'Before MCP edit','automatic')
 const next=editProject(addVersion(db,checkpoint),p.id,patch,Date.now())
 return save(api,next,getProject(next,p.id))
}

function sceneSummary(scene){
 return {projectId:scene.id,name:scene.name,mode:'scene',instanceCount:scene.instances.length,
  visibleInstances:visibleInstances(scene).length}
}

function availableAssets(db,installed){
 return libraryProjects(db.projects).filter(p=>!missingAsset(p,installed))
}

export function listLibrary(db,{offset,limit},installed){
 const assets=availableAssets(db,installed),scenes=db.projects.filter(p=>p.mode==='scene')
 return {revision:db.revision,currentProjectId:db.current,totalAssets:assets.length,totalScenes:scenes.length,
  assets:assets.slice(offset,offset+limit).map(p=>({...summarize(p),mode:p.mode||'character',
   ...(p.mode==='environment'?{kind:p.environment.kind,width:p.environment.width,depth:p.environment.depth}:{}),
   ...(p.mode==='object'?{parts:included(p).map(({name},partIndex)=>({partIndex,name}))}:{})})),
  scenes:scenes.slice(offset,offset+limit).map(sceneSummary)}
}

function requireScene(scene){
 if(scene?.mode!=='scene'||!Array.isArray(scene.instances))throw Error('Select a saved scene from forma_list_library.')
 return scene
}

export function describeScene(db,scene){
 requireScene(scene)
 const {preset,exposure}=lightingFor(scene)
 // Expose placement metadata only. Snapshots can contain private project data.
 return {revision:db.revision,...sceneSummary(scene),active:scene.active,versions:versionsFor(db,scene.id).length,
  lighting:{preset,exposure},instances:scene.instances.map(({id,name,sourceId,fileKey,project,enabled,position,rotation,scale})=>({
   id,name,sourceId,mode:project.mode||'character',enabled,position,rotation,scale,
   ...(fileKey?{partName:project.files.find(f=>f.key===fileKey)?.name}:{})
  }))}
}

export function createScene(api,db,{name}){
 uniqueName(db,name)
 const p=sceneProject(name)
 return save(api,{...db,current:db.current??p.id,projects:[...db.projects,p]},p)
}

export function placeAsset(api,db,{projectId,sourceId,partIndex,position,rotation,scale,name},installed){
 const scene=requireScene(activeProject(db,projectId))
 const source=availableAssets(db,installed).find(p=>p.id===sourceId)
 if(!source)throw Error('Select a character, object or environment asset from forma_list_library.')
 let fileKey
 if(partIndex!==undefined){
  fileKey=source.mode==='object'&&included(source)[partIndex]?.key
  if(!fileKey)throw Error('Choose a visible object partIndex from forma_list_library.')
 }
 const patch=addInstance(scene,source,position,fileKey)
 const settings={}
 if(name!==undefined)settings.name=name
 if(rotation!==undefined)settings.rotation=rotation
 if(scale!==undefined)settings.scale=scale
 return saveEdit(api,db,scene,{...patch,...updateInstance({...scene,...patch},patch.active,settings)})
}
