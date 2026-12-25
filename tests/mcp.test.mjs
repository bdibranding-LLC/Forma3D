import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter,once} from 'node:events'
import {createServer} from 'node:http'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {link,mkdir,mkdtemp,readdir,readFile,realpath,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client'
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio'
import {checkAsset,createApp} from '../server/app.mjs'
import {bridgeToken,modelLink,registerBridge,validModelLink} from '../server/bridgeSession.mjs'
import {createMcpHttpServer} from '../server/mcp-http.mjs'
import {saveMcpHandoff} from '../server/mcp-game.mjs'
import {createFormaMcp} from '../server/mcp-tools.mjs'
import {attachGenerated} from '../src/generatedModel.js'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {environmentProject} from '../src/environmentModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'

async function start(t,server){
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
 return server.address().port
}
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'forma-mcp-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const data=join(dir,'data')
 await mkdir(data)
 const app=createApp(data),port=await start(t,app)
 const file=join(data,'workspace.json')
 return {port,editor:app.access.editorHeaders(),file,data,handoff:join(dir,'exports','Handoff'),
  read:async()=>JSON.parse(await readFile(file,'utf8'))}
}
const credential=()=>randomBytes(32).toString('base64url')
function authenticatedMock(handler){
 const token=credential()
 const server=createServer((req,res)=>{
  if(req.headers.authorization!=='Bearer '+token)return res.writeHead(401).end()
  handler(req,res)
 })
 registerBridge(server,token)
 return server
}
async function connect(t,port,write=false){
 const script=fileURLToPath(new URL('../server/mcp.mjs',import.meta.url))
 const client=new Client({name:'forma-test',version:'1.0.0'},write?{versionNegotiation:{mode:{pin:'2026-07-28'}}}:{})
 t.after(()=>client.close())
 await client.connect(new StdioClientTransport({
  command:process.execPath,args:write?[script,'--allow-writes']:[script],
  env:{FORMA_PORT:String(port)},cwd:tmpdir()
 }))
 const call=(name,args={})=>client.callTool({name:'forma_'+name,arguments:args})
 async function run(name,args){
  const result=await call(name,args)
  assert.ok(!result.isError,result.content[0].text)
  assert.deepEqual(JSON.parse(result.content[0].text),result.structuredContent)
  return result.structuredContent
 }
 async function fail(name,args,pattern){
  const result=await call(name,args)
  assert.equal(result.isError,true)
  assert.match(result.content[0].text,pattern)
 }
 return {client,run,fail}
}

test('stdio defaults to read-only and limits results to character metadata and settings',async t=>{
 const {file,port}=await fixture(t)
 const p={...character('Studio','brandon'),brief:'private',notes:{0:'private'},files:[{type:'jpg',key:'private'}]}
 const raw=JSON.stringify({version:1,current:p.id,projects:[p]})
 await writeFile(file,raw)
 const {client,run,fail}=await connect(t,port)
 const {tools}=await client.listTools()
 assert.equal(tools.length,8)
 assert.ok(tools.every(tool=>tool.annotations.readOnlyHint))
 assert.equal((await run('status')).allowWrites,false)
 const list=await run('list_characters')
 assert.equal(list.currentProjectId,p.id)
 assert.match(list.revision,/^legacy-/)
 const saved=await run('get_character',{projectId:p.id})
 assert.equal(saved.settings.lips,'matched')
 assert.doesNotMatch(JSON.stringify([list,saved]),/private/)
 await fail('get_character',{projectId:'missing'},/No saved character/)
 assert.equal(await readFile(file,'utf8'),raw)
})

test('generated GLB links require opt-in and return only the selected project’s visible local assets',async t=>{
 const {file,port,editor}=await fixture(t)
 const origin='http://127.0.0.1:'+port
 const {scope}=await (await fetch(origin+'/api/health',{headers:editor})).json()
 const bytes=await readFile(new URL('../examples/Scout.glb',import.meta.url))
 const upload=await fetch(origin+'/api/assets/glb',{method:'POST',headers:{origin,...editor,'X-Forma-Scope':scope},body:bytes})
 assert.equal(upload.status,201)
 const asset=await upload.json()
 const p=character('Selected'),other=character('Other')
 const unrelated={name:'private.glb',key:crypto.randomUUID()+'.glb',kind:'Body',type:'glb',enabled:true}
 other.files=[{...unrelated,generatedBy:'meshy'}]
 const {run}=await connect(t,port)
 let url
 for(const provider of ['local','meshy','tripo']){
  const generated=attachGenerated(p,{provider,stage:provider==='local'?3:1,asset}).files[0]
  p.files=[{...generated,taskId:'private-task',apiKey:'private-key',url:'https://private.example/model.glb'},
   unrelated,{...unrelated,generatedBy:provider,enabled:false},{...unrelated,generatedBy:'other'},
   {...unrelated,generatedBy:provider,kind:'Piercing'},{...unrelated,generatedBy:provider,key:'../private.glb'},
   {...unrelated,generatedBy:provider,rigSource:'brandon'}]
  const raw=JSON.stringify({version:1,current:other.id,projects:[p,other]})
  await writeFile(file,raw)
  const projectId=p.id
  const summary=await run('get_character',{projectId})
  assert.ok(!('generatedModels' in summary))
  assert.doesNotMatch(JSON.stringify(summary),/private|\/api\/assets/)
  const detailed=await run('get_character',{projectId,includeGeneratedModels:true})
  url=detailed.generatedModels[0].url
  assert.equal(new URL(url).origin,origin)
  assert.equal(new URL(url).pathname,'/api/assets/'+asset.key)
  assert.equal(new URL(url).searchParams.get('scope'),scope)
  assert.ok(validModelLink(bridgeToken(port),asset.key,scope,new URL(url)))
  assert(!url.includes(bridgeToken(port)))
  assert.deepEqual(detailed.generatedModels,[{provider,kind:generated.kind,name:generated.name,url}])
  assert.doesNotMatch(JSON.stringify(detailed),/private|taskId|apiKey/)
  const response=await fetch(detailed.generatedModels[0].url,{redirect:'error'})
  assert.equal(response.status,200)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes)
  assert.equal(await readFile(file,'utf8'),raw)
 }
 assert.equal((await fetch(origin+'/api/assets/'+asset.key+'?scope=stale',{headers:editor})).status,409)
 for(const invalid of [url.split('&expires=')[0],url.replace(asset.key,unrelated.key),url+'extra']){
  assert.equal((await fetch(invalid)).status,401)
 }
 const {revision,preferences}=await (await fetch(origin+'/api/settings',{headers:editor})).json()
 const update=await fetch(origin+'/api/settings',{method:'POST',headers:{origin,...editor},
  body:JSON.stringify({revision,preferences:{...preferences,integrations:'off'}})})
 assert.equal(update.status,200)
 assert.equal((await fetch(url)).status,403)
})

test('model links expire after five minutes and bind the asset, workspace and editor session',t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()})
 const key=crypto.randomUUID()+'.glb',token=credential(),scope='first'
 const url=new URL(modelLink(token,key,scope),'http://127.0.0.1:47831')
 assert(validModelLink(token,key,scope,url))
 assert(!validModelLink(credential(),key,scope,url))
 assert(!validModelLink(token,key,'second',url))
 assert(!validModelLink(token,key,scope,new URL(url+'&scope=first')))
 assert(!validModelLink(token,key,scope,new URL(url.href.replace('/api/assets/','/api/build/'))))
 t.mock.timers.tick(300000)
 assert(!validModelLink(token,key,scope,url))
 assert(validModelLink(token,key,scope,new URL(modelLink(token,key,scope),url)))
})

test('a bridge session is scoped to its listening port and removed at shutdown',async()=>{
 const server=createServer(),token=credential()
 registerBridge(server,token)
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const port=server.address().port
 try{assert.ok(bridgeToken(port)===token)}
 finally{await new Promise(resolve=>server.close(resolve))}
 assert.throws(()=>bridgeToken(port),/No local Forma3D session/)
})

test('a stale editor cannot erase a new session or replace an unsafe file',async t=>{
 const home=await realpath(await mkdtemp(join(tmpdir(),'forma-session-')))
 const windows=process.platform==='win32',name=windows?'LOCALAPPDATA':'HOME',before=process.env[name]
 t.after(async()=>{
  if(before===undefined)delete process.env[name]
  else process.env[name]=before
  await rm(home,{recursive:true,force:true})
 })
 process.env[name]=home
 const port=47831
 function listen(token){
  const server=new EventEmitter()
  server.address=()=>({address:'127.0.0.1',port})
  registerBridge(server,token)
  server.emit('listening')
  return server
 }
 const first=listen(credential()),token=credential()
 listen(token)
 first.emit('close')
 assert.ok(bridgeToken(port)===token)
 const folder=windows?join(home,'Temp','Forma3D Sessions'):join(home,'.forma3d-sessions')
 const file=join(folder,port+'.session')
 let retained=token
 try{await link(file,join(home,'linked'))}
 catch(error){
  // Sandboxed or non-NTFS temporary folders may disallow hard links.
  if(!['EPERM','EACCES','ENOTSUP','ENOSYS'].includes(error.code))throw error
  retained='unrecognized file'
  await writeFile(file,retained)
 }
 assert.throws(()=>bridgeToken(port),/No local Forma3D session/)
 const warning=t.mock.method(console,'error',()=>{})
 listen(credential())
 assert.equal(warning.mock.callCount(),1)
 assert.ok(await readFile(file,'utf8')===retained)
})

test('an HTTP MCP client reaches the editor through an independent restricted credential',async t=>{
 const {port,editor}=await fixture(t)
 const token=credential()
 const httpPort=await start(t,createMcpHttpServer(()=>createFormaMcp(port),token))
 const url=new URL('http://127.0.0.1:'+httpPort+'/mcp')
 for(const authorization of [editor.authorization,'Bearer '+bridgeToken(port)]){
  assert.equal((await fetch(url,{method:'POST',headers:{authorization}})).status,401)
 }
 const client=new Client({name:'integration',version:'1.0.0'})
 t.after(()=>client.close())
 await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{authorization:'Bearer '+token}}}))
 const status=await client.callTool({name:'forma_status',arguments:{}})
 assert.equal(status.structuredContent.app,'Forma')
 assert.equal(status.structuredContent.allowWrites,false)
 assert(!JSON.stringify(status).includes(bridgeToken(port)))
})

test('a writable stdio client creates, copies and edits with revision checks and pre-edit history',async t=>{
 const {port,read}=await fixture(t)
 const {client,run,fail}=await connect(t,port,true)
 const {tools}=await client.listTools()
 assert.equal(tools.length,13)
 assert.equal((await run('list_characters')).revision,null)
 const first=await run('create_character',{name:'  One  ',revision:null})
 assert.equal(first.name,'One')
 assert.equal(first.source,'import')
 await fail('create_character',{name:'one',revision:first.revision},/already/)
 const second=await run('create_character',{name:'Two',fromProjectId:first.projectId,revision:first.revision})
 const {projectId,revision}=second
 assert.notEqual(projectId,first.projectId)
 const updated=await run('update_character',{projectId,revision,changes:{name:'Copy',lighting:{preset:'daylight',exposure:1}}})
 assert.notEqual(updated.revision,revision)
 assert.equal(updated.versions,1)
 const saved=await read()
 assert.equal(saved.current,first.projectId)
 assert.deepEqual(saved.projects.map(p=>p.name),['One','Copy'])
 assert.equal(saved.versions[projectId][0].project.name,'Two')
 assert.equal(saved.versions[projectId][0].kind,'automatic')
 await fail('update_character',{projectId,revision,changes:{name:'Stale'}},/Workspace changed/)
 await fail('export',{projectId,revision,format:'preview'},/Workspace changed/)
 for(const changes of [{name:'One'},{hair:3},{beard:'full'},{hair:'ffffffffffffffff'},{headRevision:'other'},
  {files:[]},{name:'Overridden',id:'other'},{hairColor:'#000'},{}]){
  await fail('update_character',{projectId,revision:updated.revision,changes},/./)
 }
 await run('update_character',{projectId,revision:updated.revision,changes:{name:'Copy'}})
 assert.deepEqual(await read(),saved)
})

test('MCP scenes use library IDs and revisions, keep source snapshots private and preserve history',async t=>{
 const {port,file,read}=await fixture(t)
 const prop=objectProject('Lamp'),empty=character('Empty'),body=character('Scout')
 const mesh={type:'glb',enabled:true,key:crypto.randomUUID()+'.glb',kind:'Prop',name:'Base.glb',
  position:[0,0,0],rotation:[0,0,0],scale:1,generatedBy:'meshy'}
 const shade={...mesh,name:'Shade.glb',key:crypto.randomUUID()+'.glb'}
 prop.files=[mesh,{type:'jpg',key:'private.jpg'},{...mesh,enabled:false,name:'private.glb',key:crypto.randomUUID()+'.glb'},shade]
 prop.notes={0:'private'}
 body.files=[{...mesh,kind:'Body'}]
 await writeFile(file,JSON.stringify({version:1,current:body.id,projects:[prop,empty,body]}))
 const reader=await connect(t,port)
 const names=(await reader.client.listTools()).tools.map(tool=>tool.name)
 assert.ok(names.includes('forma_list_library')&&names.includes('forma_get_scene'))
 assert.ok(!names.includes('forma_create_scene')&&!names.includes('forma_place_asset'))
 assert.equal((await reader.run('status')).sceneMode,true)
 const library=await reader.run('list_library')
 assert.deepEqual(library.assets.map(p=>[p.projectId,p.mode]),[[prop.id,'object'],[body.id,'character']])
 assert.deepEqual(library.assets[0].parts,[{partIndex:0,name:mesh.name},{partIndex:1,name:shade.name}])
 assert.deepEqual((await reader.run('list_library',{offset:1,limit:1})).assets,[library.assets[1]])
 assert.deepEqual(library.scenes,[])
 await reader.fail('get_scene',{projectId:prop.id},/scene/i)
 const {run,fail}=await connect(t,port,true)
 await fail('create_scene',{name:'lamp',revision:library.revision},/already/)
 const created=await run('create_scene',{name:'Desk',revision:library.revision})
 const {projectId,revision}=created
 const args={projectId,revision,sourceId:prop.id,name:'Reading light',position:[1,.8,-2],rotation:[0,30,0],scale:1.2}
 for(const invalid of [{sourceId:projectId},{sourceId:empty.id},{projectId:prop.id},{sourceId:'missing'},
  {position:[1,2]},{rotation:[0,0,10001]},{scale:0},{scale:10001},{project:prop},{instances:[]},
  {partIndex:-1},{partIndex:2},{partIndex:0,sourceId:body.id},{fileKey:shade.key}]){
  await fail('place_asset',{...args,...invalid},/./)
 }
 await fail('update_character',{projectId,revision,changes:{hairColor:'#000000'}},/scene/i)
 await fail('create_character',{fromProjectId:projectId,revision,name:'Nested'},/scene/i)
 const scene=await run('place_asset',args)
 assert.equal(scene.versions,1)
 assert.notEqual(scene.revision,revision)
 assert.deepEqual(scene.instances,[{id:scene.active,sourceId:prop.id,mode:'object',name:args.name,enabled:true,
  position:args.position,rotation:args.rotation,scale:args.scale}])
 assert.deepEqual(await reader.run('get_scene',{projectId}),scene)
 const after=await reader.run('list_library')
 assert.deepEqual(after.scenes.map(s=>[s.projectId,s.visibleInstances]),[[projectId,1]])
 assert.deepEqual(after.assets,library.assets)
 assert.doesNotMatch(JSON.stringify([library,scene,after]),/private|generatedBy|\/api\/assets/)
 await fail('place_asset',args,/Workspace changed/)
 await fail('export',{projectId,revision,format:'preview'},/Workspace changed/)
 const placed=await run('place_asset',{projectId,sourceId:body.id,revision:scene.revision})
 assert.equal(placed.instances.length,2)
 assert.equal(placed.instances.find(i=>i.id===placed.active).mode,'character')
 const part=await run('place_asset',{projectId,sourceId:prop.id,partIndex:1,revision:placed.revision})
 assert.equal(part.instances.find(i=>i.id===part.active).partName,shade.name)
 assert.doesNotMatch(JSON.stringify([library,part]),/private|fileKey|generatedBy|\/api\/assets/)
 assert.ok(!JSON.stringify([library,part]).includes(shade.key))
 const saved=await read()
 assert.equal(saved.current,body.id)
 assert.deepEqual(saved.projects[0],prop)
 assert.equal(saved.versions[projectId][0].project.instances.length,2)
 assert.deepEqual(saved.projects.at(-1).instances[0].project.files,[mesh,shade])
 assert.deepEqual(saved.projects.at(-1).instances.at(-1).project.files,[shade])
})

test('MCP library and direct scene placement both honor unavailable studio assets',async t=>{
 const scene=sceneProject('Set'),studio=character('Studio','brandon')
 const model={...character('Custom'),hair:'0123456789abcdef',files:[{type:'obj',enabled:true}]}
 const db={revision:crypto.randomUUID(),version:1,current:scene.id,projects:[scene,studio,model]}
 let writes=0
 const port=await start(t,authenticatedMock((req,res)=>{
  const send=data=>res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(data))
  if(req.method==='POST'){writes++;return send({})}
  if(req.url==='/api/health')return send({ok:true,app:'Forma',sceneMode:true,assets:{template:false,hair:false}})
  if(req.url==='/api/workspace')return send(db)
  res.writeHead(404).end()
 }))
 const {run,fail}=await connect(t,port,true)
 const library=await run('list_library')
 assert.equal(library.totalAssets,0)
 assert.deepEqual(library.assets,[])
 for(const sourceId of [studio.id,model.id]){
  await fail('place_asset',{projectId:scene.id,sourceId,revision:db.revision},/forma_list_library/)
 }
 assert.equal(writes,0)
})

test('legacy saves retain the original look, untouched settings and one winner per revision',async t=>{
 const {file,port,read}=await fixture(t)
 const p={...character('Studio','brandon'),sculpt:{jawWidth:8},notes:{1:'Keep this'}}
 const hairTags={test:{tags:['Blue']}}
 await writeFile(file,JSON.stringify({version:1,current:p.id,projects:[p],hairTags}))
 const {run,fail,client}=await connect(t,port,true)
 const {projectId,revision}=await run('get_character',{projectId:p.id})
 for(const changes of [{sculpt:{jawWidth:101}},{sculpt:{extra:1}},{move:0},{beard:'shaved',mustache:true}]){
  await fail('update_character',{projectId,revision,changes},/./)
 }
 const apply=eyeSpacing=>client.callTool({name:'forma_update_character',arguments:{projectId,revision,
  changes:{hair:3,sculpt:{eyeSpacing},lips:'previous',pose:'t',move:14}}})
 const results=await Promise.all([apply(5),apply(10)])
 assert.equal(results.filter(r=>!r.isError).length,1)
 assert.match(results.find(r=>r.isError).content[0].text,/Workspace changed/)
 const db=await read(),[after]=db.projects
 assert.deepEqual(db.hairTags,hairTags)
 assert.deepEqual(after.notes,p.notes)
 assert.equal(after.sculpt.jawWidth,8)
 assert.ok([5,10].includes(after.sculpt.eyeSpacing))
 assert.equal(after.relaxedLips,false)
 assert.equal(after.pose,'t')
 assert.equal(after.move,14)
 assert.deepEqual(db.versions[p.id].map(v=>v.name),['Before MCP edit','Before lip match','Starting look'])
})

test('tool discovery works with Forma offline and refuses to follow HTTP redirects',async t=>{
 const requests=[]
 const port=await start(t,authenticatedMock((req,res)=>{
  requests.push(req.url)
  res.writeHead(302,{Location:'/redirect'}).end()
 }))
 const {client,fail}=await connect(t,port)
 assert.ok((await client.listTools()).tools.length)
 assert.deepEqual(requests,[])
 await fail('list_characters',{},/Launch Forma3D\.cmd/)
 assert.deepEqual(requests,['/api/health'])
})

test('catalog search uses the project source and custom tags, and returns only requested preview images',async t=>{
 const id=crypto.randomUUID(),root='0123456789abcdef'
 const p=character('Cut','brandon')
 const db={version:1,current:p.id,projects:[p],revision:crypto.randomUUID(),hairTags:{[root]:{tags:['Frost']}}}
 const style={root,id:2,label:'Wave 01',base:{family:'Waves',presentation:'Neutral',types:['Wavy'],tags:[]}}
 const preview=Buffer.from('89504e470d0a1a0a','hex')
 let status='running',reads=0
 const port=await start(t,authenticatedMock((req,res)=>{
  const send=data=>res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(data))
  if(req.url==='/api/health')return send({ok:true,app:'Forma',assets:{template:true,hair:true,moves:true}})
  if(req.url==='/api/workspace')return send(db)
  if(req.url==='/hair/forma-tags.json')return send({styles:[style]})
  if(req.url==='/moves.json')return send([{id:1,name:'walk',frames:100}])
  if(req.url==='/api/build/'+id)return send({id,status,error:'private diagnostic',render:{quality:'preview'},image:'/other'})
  if(req.url==='/api/render/'+id+'.png'){
   reads++
   return res.writeHead(200,{'Content-Type':'image/png','Content-Length':preview.length}).end(preview)
  }
  res.writeHead(404).end()
 }))
 const {client,run,fail}=await connect(t,port)
 for(const [source,hair] of [['brandon',2],['import',root]]){
  const {styles}=await run('search_hairstyles',{source,query:'frost'})
  assert.deepEqual(styles.map(s=>s.hair),[hair])
 }
 assert.equal((await run('list_animations')).animations[0].name,'walk')
 await fail('get_job',{jobId:'../workspace'},/./)
 const request=()=>client.callTool({name:'forma_get_job',arguments:{jobId:id,includeImage:true}})
 assert.equal((await request()).content.length,1)
 status='error'
 assert.doesNotMatch(JSON.stringify(await request()),/private diagnostic/)
 status='done'
 assert.equal((await run('get_job',{jobId:id})).status,'done')
 assert.equal(reads,0)
 const response=await request()
 assert.deepEqual(response.content[1],{type:'image',mimeType:'image/png',data:preview.toString('base64')})
 assert.equal(reads,1)
})

test('MCP reads visible edits and offline choices without exposing raw records',async t=>{
 const {port,file}=await fixture(t),prop=objectProject('Robot'),actor=character('Actor')
 const edits={color:'#7722FF',roughness:.4,metalness:.9,pivot:[0,.05,-.1],size:[1.1,1,.8],spin:'z'}
 const transform={position:[1,2,3],rotation:[0,-45,0],scale:1.25}
 const metrics={size:[1,2,.5],triangles:2000,texture:512}
 const report={profile:'aio',kind:'prop',before:metrics,after:metrics,applied:['normals'],skipped:[],yaw:0}
 const part={...transform,kind:'Prop',name:'Scout.glb',key:randomUUID()+'.glb',type:'glb',enabled:true,
  objectEdits:{...edits,notes:'secret'},cleanup:{...report,notes:'secret'},originalKey:'secret',url:'secret'}
 prop.files=[{...part,enabled:false,name:'secret.glb'},part]
 const settings={...bodyDefaults,detail:'game',head:'tapered',hair:'curls',hairColor:'#5e3f32',outfit:'jacket'}
 actor.files=[{kind:'Body',key:randomUUID()+'.glb',type:'glb',enabled:true,generatedBy:'local',
  bodySettings:{...settings,apiKey:'secret'},name:'Body',walkCycle:true},
  {...part,name:'secret',kind:'Accessory',cleanup:{...report,kind:'part'}}]
 const raw=JSON.stringify({version:1,revision:randomUUID(),current:actor.id,projects:[prop,actor]})
 await writeFile(file,raw)
 const {run,client}=await connect(t,port)
 assert.ok(!(await client.listTools()).tools.some(tool=>tool.name==='forma_export'))
 const object=await run('get_character',{projectId:prop.id,includeGeneratedModels:true})
 assert.deepEqual(object.settings.parts,[{partIndex:0,name:'Scout.glb',type:'glb',...transform,objectEdits:edits,cleanup:report}])
 assert.deepEqual(object.generatedModels,[])
 assert.deepEqual(object.gameAssets,[{kind:'prop'}])
 const body=await run('get_character',{projectId:actor.id})
 assert.deepEqual(body.settings.bodySettings,settings)
 assert.deepEqual(body.settings.cleanedParts,[{partIndex:1,cleanup:{...report,kind:'part'}}])
 assert.deepEqual(body.gameAssets,[{kind:'walk'}])
 const message=JSON.stringify([object,body])
 assert.doesNotMatch(message,/secret|originalKey|apiKey|\/api\/assets/)
 assert.ok(!message.includes(part.key))
 assert.equal(await readFile(file,'utf8'),raw)
})

test('MCP game handoffs require write permission, a pinned scope and saved revisions',async t=>{
 const {port,editor,file,handoff}=await fixture(t)
 const room=environmentProject('Room'),revision=randomUUID()
 const origin='http://127.0.0.1:'+port
 await writeFile(file,JSON.stringify({version:1,revision,current:room.id,projects:[room]}))
 const request=(path,auth,body)=>fetch(origin+'/api/'+path,{headers:{...auth,origin,'Content-Type':'application/json'},
  method:body?'POST':'GET',body:body?JSON.stringify(body):undefined})
 const bridge={authorization:'Bearer '+bridgeToken(port)}
 const {scope,settingsRevision,gameProfile}=await (await request('health',bridge)).json()
 assert.equal(gameProfile,'unreal')
 const scoped={...bridge,'X-Forma-Scope':scope}
 const input={projectId:room.id,revision,settingsRevision}
 const send=async(patch,auth=scoped)=>(await request('mcp/handoff',auth,{...input,...patch})).status
 assert.equal(await send({},{}),401)
 assert.equal(await send({},{...editor,'X-Forma-Scope':scope}),403)
 assert.equal(await send({},bridge),403)
 assert.equal(await send({},{...bridge,'X-Forma-Scope':'other'}),409)
 assert.equal((await request('handoff',scoped,input)).status,403)
 assert.equal(await send({revision:randomUUID()}),409)
 assert.equal(await send({settingsRevision:randomUUID()}),409)
 for(const patch of [{key:'secret'},{path:'other'},{bytes:'any'},{instanceId:randomUUID()},{projectId:'unlisted'}])
  assert.equal(await send(patch),400)
 const {run,fail}=await connect(t,port,true),args={projectId:room.id,format:'game',revision}
 await fail('export',{...args,revision:'stale'},/Workspace changed/)
 await fail('export',{...args,filename:'secret'},/./)
 await fail('export',{...args,format:'preview',instanceId:randomUUID()},/Only game exports/)
 const configure=async integrations=>{
  const {preferences,revision}=await (await request('settings',editor)).json()
  const saved=await request('settings',editor,{preferences:{...preferences,integrations,gameProfile:'aio'},revision})
  assert.equal(saved.status,200)
 }
 await configure('read')
 assert.equal(await send({}),403)
 assert.equal((await run('status')).allowWrites,false)
 await fail('export',args,/write access/)
 await configure('off')
 await fail('export',args,/restricted/)
 await configure('enabled')
 assert.equal(await send({}),409)
 await assert.rejects(readdir(handoff),{code:'ENOENT'})
 const result=await run('export',args)
 assert.equal(result.profile,'aio')
 assert.equal(result.kind,'environment')
 assert.equal((await readdir(handoff)).length,1)
})

test('MCP discards rendered data if the workspace or settings change during export',async()=>{
 const project=environmentProject('Room')
 for(const change of ['workspace','settings']){
  const db={revision:randomUUID(),projects:[project]}
  const state={preferences:{integrations:'enabled'},revision:randomUUID(),workspace:{read:async()=>structuredClone(db)}}
  const settings={active:state},input={projectId:project.id,revision:db.revision,settingsRevision:state.revision}
  const render=async()=>{
   if(change==='workspace')db.revision=randomUUID()
   else settings.active={...state,revision:randomUUID()}
   return new Uint8Array(4)
  }
  await assert.rejects(saveMcpHandoff({input,settings,state,render}),{status:409})
 }
})

test('MCP exports an edited prop, hinged room, individual walk and selected take',async t=>{
 const {port,file,data,handoff}=await fixture(t)
 const prop=objectProject('Scout'),room=environmentProject('Room'),walker=character('Walker'),scene=sceneProject('Scene')
 const assets=join(data,'assets')
 await mkdir(assets)
 const source=await readFile(new URL('../examples/Scout.glb',import.meta.url))
 const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js')
 const {bodyModel}=await import('../src/bodyModel.js'),{rigBody}=await import('../src/bodyRig.js')
 const {walkClip}=await import('../src/bodyWalk.js')
 const {retargetMotion}=await import('../src/retargetMotion.js')
 const {animatedCopy}=await import('../src/sceneMotion.js')
 const bodySettings={...bodyDefaults,detail:'game'}
 const {root,bones}=rigBody(bodyModel(bodySettings),bodySettings)
 if(!globalThis.FileReader){
  globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const walk=Buffer.from(await new GLTFExporter().parseAsync(root,{binary:true,animations:[walkClip(bones,bodySettings.height)]}))
 const asset=async(name,kind,bytes)=>{
  const key=randomUUID()+'.glb'
  await writeFile(join(assets,key),bytes)
  return {name,kind,key,type:'glb',position:[0,0,0],rotation:[0,0,0],scale:1,enabled:true}
 }
 prop.files=[{...await asset('Scout.glb','Prop',source),objectEdits:{spin:'y',color:'#22aaff',roughness:.4,pivot:[0,0,.2]}}]
 room.environment.doorLeaf=true;room.environment.doorAngle=45
 walker.files=[{...await asset('Body.glb','Body',walk),generatedBy:'local',bodySettings,walkCycle:true}]
 Object.assign(scene,addInstance(scene,walker))
 const instanceId=scene.active,placed=scene.instances[0]
 const capture={body:false,frames:[null,null,null],duration:.25,fps:12,coverage:{face:3},
  face:[{jawOpen:0},{jawOpen:.85},{jawOpen:0}]}
 let bindings
 const motion=Buffer.from(await retargetMotion(walk.buffer,walker.files[0],capture,b=>{bindings=b}))
 Object.assign(placed,animatedCopy(placed,await asset('Take.glb','Body',motion),capture,bindings))
 Object.assign(scene,addInstance(scene,walker))
 scene.instances[1].enabled=false
 Object.assign(scene,addInstance(scene,prop))
 const privateRig=structuredClone(walker)
 privateRig.id=randomUUID()
 privateRig.files[0].rigSource='brandon'
 const revision=randomUUID(),raw=JSON.stringify({version:1,revision,current:prop.id,projects:[prop,room,walker,scene,privateRig]})
 await writeFile(file,raw)
 const {run,fail}=await connect(t,port,true)
 const {gameAssets}=await run('get_scene',{projectId:scene.id})
 assert.deepEqual(gameAssets,[{kind:'take',instanceId}])
 const command=(p,options={})=>({projectId:p.id,revision,format:'game',...options})
 await fail('export',command(room,{includeClips:false}),/prop exports/)
 await fail('export',command(privateRig),/visible prop/)
 await fail('export',command(scene),/instance/)
 for(const item of scene.instances.slice(1))await fail('export',command(scene,{instanceId:item.id}),/visible prop/)
 async function check(project,kind,options){
  const result=await run('export',command(project,options))
  assert.equal(result.kind,kind);assert.equal(result.profile,'unreal')
  assert.equal(result.status,'done');assert.equal(result.format,'game')
  assert.equal(dirname(dirname(result.path)),await realpath(handoff))
  assert.equal(result.sidecar,result.path.slice(0,-4)+'.forma.json')
  const bytes=await readFile(result.path),meta=JSON.parse(await readFile(result.sidecar,'utf8'))
  assert.equal(result.sha256,createHash('sha256').update(bytes).digest('hex'))
  assert.deepEqual(meta.asset,{bytes:bytes.length,sha256:result.sha256,file:basename(result.path)})
  assert.deepEqual(meta.source,{projectId:project.id,revision,...options})
  assert.equal(meta.schema,'forma3d/handoff/1')
  assert.equal(meta.name,project.name)
  assert.equal(meta.kind,kind)
  return {meta,bytes,doc:checkAsset('glb',bytes)}
 }
 const object=await check(prop,'prop')
 assert.equal(object.meta.animation.duration,6)
 assert.deepEqual(object.meta.parts,[{name:'Scout',spin:'y',pivot:[0,0,.2]}])
 assert.ok(object.doc.materials.some(m=>m.name==='Enamel'&&m.pbrMetallicRoughness.roughnessFactor===.4))
 const env=await check(room,'environment')
 assert.equal(env.meta.environment.door.openingDegrees,45)
 const actor=await check(walker,'walk')
 assert.equal(actor.meta.rig.bones.length,52)
 assert.equal(actor.meta.animation.fps,60)
 assert.deepEqual(actor.bytes,walk)
 const take=await check(scene,'take',{instanceId})
 assert.equal(take.meta.animation.coverage.face,3)
 assert.equal(take.meta.animation.fps,12)
 assert.equal(take.doc.animations[0].name,'Video motion')
 assert.deepEqual(take.bytes,motion)
 try{
  await link(join(assets,walker.files[0].key),join(assets,'linked.glb'))
  await fail('export',command(walker),/Invalid motion file/)
 }catch(error){
  if(!['EPERM','EACCES','ENOTSUP','ENOSYS'].includes(error.code))throw error
 }
 assert.equal((await readdir(handoff)).length,4)
 assert.equal(await readFile(file,'utf8'),raw)
})
