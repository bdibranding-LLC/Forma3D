import {readFileSync} from 'node:fs'
import {McpServer} from '@modelcontextprotocol/server'
import {z} from 'zod'
import {browseLibrary,hairValue,matchStyle} from '../src/hair.js'
import {hairStyles,included} from '../src/model.js'
import {loadWorkspace} from '../src/storage.js'
import {queueBuild} from './mcp-build.mjs'
import {bridgeToken,modelLink} from './bridgeSession.mjs'
import {changes,createProject,createScene,describeProject,describeScene,getProject,listLibrary,name,placeAsset,
 placement,projectId,revision,summarize,updateProject} from './mcp-projects.mjs'

const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
const source=z.enum(['brandon','import']).describe('Brandon template or custom assembly (import).')
const page={offset:z.int().min(0).default(0),limit:z.int().min(1).max(50).default(20)}
const stale='Workspace changed. Read the project again and review the new revision before saving or exporting.'

function result(data,image){
 const content=[{type:'text',text:JSON.stringify(data)}]
 if(image)content.push(image)
 return {content,structuredContent:data}
}

// Keep one writer and one Blender queue across the UI and all connected apps.
// Only fixed paths and validated job UUIDs can reach the local server.
async function connect(port,signal){
 const origin='http://127.0.0.1:'+port
 const token=bridgeToken(port)
 const headers={origin,authorization:'Bearer '+token,'Content-Type':'application/json'}
 async function request(path,method='GET',data){
  let response,value
  try{
   response=await fetch(origin+path,{method,headers,
    redirect:'error',signal,body:JSON.stringify(data)})
   value=await response.json()
  }catch{
   if(method==='POST')throw Error('Forma did not confirm the operation. Check the workspace or exports before retrying.')
   throw Error('Cannot reach Forma at '+origin+'. Start Launch Forma3D.cmd or npm start and check FORMA_PORT.')
  }
  // The handoff route also reports busy workers and settings changes as 409.
  // Missing asset errors can contain the private workspace path and file key.
  if(response.status===409&&path!=='/api/mcp/handoff')throw Error(stale)
  if(response.status===404&&path==='/api/mcp/handoff')throw Error('Check the saved model and export folder in Forma3D.')
  if(response.status===500)throw Error('Forma could not read or save local data. Check the server and available disk space.')
  if(!response.ok)throw Error(value?.error||'Forma returned HTTP '+response.status+'.')
  return value
 }
 const api=(path,method,data)=>request('/api/'+path,method,data)
 const health=await api('health')
 if(health?.app!=='Forma'||!health.ok||!health.assets)throw Error('Start the current version of Forma on '+origin+'.')
 if(health.scope)headers['X-Forma-Scope']=health.scope
 function generatedModels(p){
  if(p.source==='brandon')return []
  return included(p).flatMap(f=>{
   if(f.type!=='glb'||f.rigSource==='brandon'||!['local','meshy','tripo'].includes(f.generatedBy))return []
   const link=modelLink(token,f.key,health.scope)
   return link?[{provider:f.generatedBy,kind:f.kind,name:f.name,url:origin+link}]:[]
  })
 }
 async function workspace(expected){
  const db=await loadWorkspace(api)??{version:1,projects:[],current:null,revision:null}
  if(expected!==undefined&&db.revision!==expected)throw Error(stale)
  return db
 }
 async function library(db){
  if(!health.assets.hair)return []
  const catalog=await request('/hair/forma-tags.json')
  return browseLibrary(catalog.styles,db.hairTags)
 }
 async function preview(jobId){
  const response=await fetch(origin+'/api/render/'+jobId+'.png',{headers,redirect:'error',signal})
  const size=Number(response.headers.get('content-length'))
  if(!response.ok||response.headers.get('content-type')!=='image/png'||!(size>0&&size<=4*1024*1024)){
   await response.body?.cancel()
   throw Error('Preview unavailable. Request job status without includeImage to get the local path.')
  }
  return {type:'image',mimeType:'image/png',data:Buffer.from(await response.arrayBuffer()).toString('base64')}
 }
 return {api,health,workspace,library,request,preview,generatedModels}
}

function jobInfo({id,status,stage,path,render}){
 // Blender stderr may contain local filesystem paths or private asset names.
 const error=status==='error'?'Blender could not finish the export. Check the model and Blender installation in Forma.':undefined
 return {jobId:id,status,stage,path,format:render?.quality??'blend',error}
}

export function createFormaMcp(port,allowWrites=false){
 const server=new McpServer({name:'forma',version},{
  instructions:'Use forma_list_characters for saved characters and objects or forma_list_library for scene assets and scenes. Use the latest revision for changes and exports. Ask before starting a Blender job. Game exports use the current Forma3D profile and may run Blender for optional companion files.'
 })
 function tool(name,description,shape,run,{write=false,destructive=false}={}){
  if(write&&!allowWrites)return
  server.registerTool('forma_'+name,{
   description,inputSchema:z.strictObject(shape),
   annotations:{readOnlyHint:!write,destructiveHint:destructive,idempotentHint:!write,openWorldHint:false}
  },async(args,ctx)=>{
   try{
    // Allow time for local mesh rendering and optional Blender companions.
    const timeout=name==='export'&&args.format==='game'?480000:15000
    const signal=AbortSignal.any([ctx.mcpReq.signal,AbortSignal.timeout(timeout)])
    const data=await run(await connect(port,signal),args)
    return data.structuredContent?data:result(data)
   }catch(error){
    return {isError:true,content:[{type:'text',text:error.message}]}
   }
  })
 }
 tool('status','Check the local Forma server, installed asset packs, Blender, active game profile and MCP write access.',{},
  ({health})=>({app:health.app,blender:health.blender,assets:health.assets,sceneMode:health.sceneMode===true,
   gameProfile:health.gameProfile,environmentMode:health.environmentMode===true,allowWrites:allowWrites&&health.integrations!=='read'}))
 tool('list_characters','List saved characters and object projects, the active project ID and workspace revision. A new workspace has a null revision.',page,
  async({workspace},{offset,limit})=>{
   const db=await workspace()
   const characters=db.projects.filter(p=>!['scene','environment'].includes(p.mode))
   return {revision:db.revision,currentProjectId:db.current,total:characters.length,
    characters:characters.slice(offset,offset+limit).map(summarize)}
  })
 tool('get_character','Read a character, object or environment, including visible prop transforms and edits, offline body settings, game export choices, stage, version count and revision. Request includeGeneratedModels for private five-minute GLB links to eligible visible generated models.',
  {projectId,includeGeneratedModels:z.boolean().default(false)},
  async({workspace,generatedModels},{projectId,includeGeneratedModels})=>{
   const db=await workspace()
   const project=getProject(db,projectId)
   if(project.mode==='scene')throw Error('Use forma_get_scene to read a scene.')
   const info=describeProject(db,project)
   if(includeGeneratedModels)info.generatedModels=generatedModels(project)
   return info
  })
 tool('list_library','List placeable characters, objects and environments, saved scenes and workspace revision. Pagination applies to each list separately.',page,
  async({workspace,health},args)=>listLibrary(await workspace(),args,health.assets))
 tool('get_scene','Read placement transforms, visibility, lighting, available gameAssets with instanceId, and revision for a saved scene. Use a scene projectId from forma_list_library.',
  {projectId},async({workspace},{projectId})=>{
   const db=await workspace()
   return describeScene(db,db.projects.find(p=>p.id===projectId))
  })
 tool('search_hairstyles','Find installed hairstyles by tag or name, using your saved tag edits. Use the matching source and returned hair value.',
  {source,query:z.string().trim().max(120).default(''),...page},async({workspace,library,health},{source,query,offset,limit})=>{
   const styles=await library(await workspace())
   const quick=hairStyles.filter(([id,label])=>(!id||source==='brandon'&&health.assets.template)&&label.toLowerCase().includes(query.toLowerCase()))
    .map(([hair,label])=>({hair,label}))
   const matches=styles.filter(s=>matchStyle(s,{q:query})).map(s=>({
    hair:hairValue(s,source),label:s.label,family:s.family,length:s.length,types:s.types,tags:s.tags
   }))
   const all=[...quick,...matches]
   return {source,total:all.length,styles:all.slice(offset,offset+limit)}
  })
 tool('list_animations','List installed Brandon animation IDs, names and frame counts for Blender export.',{},
  async({request,health})=>({animations:health.assets.moves?await request('/moves.json'):[]}))
 tool('get_job','Check an export job until done or error. A completed job gives the local file path. Set includeImage to receive a completed preview PNG inline. IDs expire on Forma restart.',
  {jobId:z.uuid(),includeImage:z.boolean().default(false)},async({api,preview},{jobId,includeImage})=>{
   const job=jobInfo(await api('build/'+jobId))
   if(includeImage&&job.status==='done'&&job.format==='preview')return result(job,await preview(jobId))
   return job
  })

 tool('create_character','Save a new character. Specify source (default import) or fromProjectId to copy a saved project. Pass the listed revision, including null on first use.',
  {name,revision:revision.nullable(),source:source.optional(),fromProjectId:projectId.optional()},
  async({api,workspace,health},args)=>createProject(api,await workspace(args.revision),health.assets,args),{write:true})
 tool('create_scene','Save an empty scene with a unique project name. Pass the current workspace revision or null on first use.',
  {name,revision:revision.nullable()},async({api,workspace,health},args)=>{
   if(!health.sceneMode)throw Error('Restart Forma to enable Scene Mode.')
   return createScene(api,await workspace(args.revision),args)
  },{write:true})
 tool('place_asset','Add an independent snapshot of one library asset to a saved scene. Later source edits require a manual sync in Forma. Returns the updated scene and revision.',
  placement,async({api,workspace,health},args)=>{
   if(!health.sceneMode)throw Error('Restart Forma to enable Scene Mode.')
   return placeAsset(api,await workspace(args.revision),args,health.assets)
  },{write:true})
 tool('update_character','Edit a saved project with an automatic History checkpoint. Specify only changes. Object projects support name and lighting. Custom characters support name, hair, hairColor and lighting. Refresh saved Forma tabs afterward.',
  {projectId,revision,changes},async({api,workspace,health,library},args)=>{
   const db=await workspace(args.revision)
   return updateProject(api,db,health.assets,()=>library(db),args)
  },{write:true,destructive:true})
 tool('export','Save one game GLB and .forma.json with the active profile and optional Blender companion files. A scene requires the instanceId of one eligible walk or take. Game exports return paths directly. For blend or PNG, queue a Blender job and poll forma_get_job.',
  {projectId,revision,format:z.enum(['blend','preview','final','game']),
   includeClips:z.boolean().optional().describe('For game props only. Preserve rigid GLB clips by default. Set false when exporting a static prop with LODs or collision.'),
   instanceId:projectId.optional().describe('Only for game exports of a scene. Use an instanceId from forma_get_scene gameAssets.')},
  async({api,workspace,health,library},{projectId,revision,format,instanceId,includeClips})=>{
   if(format==='game'){
    if(health.integrations!=='enabled')throw Error('Game exports require write access in Forma3D.')
    if(!health.gameProfile||health.settingsRevision===undefined)throw Error('Restart Forma3D to enable game exports.')
    return api('mcp/handoff','POST',{projectId,revision,instanceId,includeClips,settingsRevision:health.settingsRevision})
   }
   if(includeClips!==undefined)throw Error('Only game prop exports accept includeClips.')
   if(instanceId!==undefined)throw Error('Only game exports of a scene accept an instanceId.')
   const db=await workspace(revision)
   const p=getProject(db,projectId)
   const catalog=typeof p.hair==='string'||health.assets.hair&&[1,2].includes(p.hair)?await library(db):[]
   return jobInfo(await queueBuild(api,p,catalog,format,health))
  },{write:true})
 return server
}
