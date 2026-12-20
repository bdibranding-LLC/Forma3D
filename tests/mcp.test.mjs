import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Client} from '@modelcontextprotocol/client'
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio'
import {createApp} from '../server/app.mjs'
import {attachGenerated} from '../src/generatedModel.js'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {sceneProject} from '../src/sceneModel.js'

async function start(t,server){
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
 return server.address().port
}
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'forma-mcp-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const port=await start(t,createApp(dir))
 const file=join(dir,'workspace.json')
 return {port,file,read:async()=>JSON.parse(await readFile(file,'utf8'))}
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
 const {file,port}=await fixture(t)
 const origin='http://127.0.0.1:'+port
 const {scope}=await (await fetch(origin+'/api/health')).json()
 const bytes=await readFile(new URL('../examples/Scout.glb',import.meta.url))
 const upload=await fetch(origin+'/api/assets/glb',{method:'POST',headers:{origin,'X-Forma-Scope':scope},body:bytes})
 assert.equal(upload.status,201)
 const asset=await upload.json()
 const p=character('Selected'),other=character('Other')
 const unrelated={name:'private.glb',key:crypto.randomUUID()+'.glb',kind:'Body',type:'glb',enabled:true}
 other.files=[{...unrelated,generatedBy:'meshy'}]
 const {run}=await connect(t,port)
 for(const provider of ['local','meshy','tripo']){
  const generated=attachGenerated(p,{provider,stage:provider==='local'?3:1,asset}).files[0]
  p.files=[{...generated,taskId:'private-task',apiKey:'private-key',url:'https://private.example/model.glb'},
   unrelated,{...unrelated,generatedBy:provider,enabled:false},{...unrelated,generatedBy:'other'},
   {...unrelated,generatedBy:provider,kind:'Piercing'},{...unrelated,generatedBy:provider,key:'../private.glb'}]
  const raw=JSON.stringify({version:1,current:other.id,projects:[p,other]})
  await writeFile(file,raw)
  const projectId=p.id
  const summary=await run('get_character',{projectId})
  assert.ok(!('generatedModels' in summary))
  assert.doesNotMatch(JSON.stringify(summary),/private|\/api\/assets/)
  const detailed=await run('get_character',{projectId,includeGeneratedModels:true})
  const url=origin+'/api/assets/'+asset.key+'?scope='+scope
  assert.deepEqual(detailed.generatedModels,[{provider,kind:generated.kind,name:generated.name,url}])
  assert.doesNotMatch(JSON.stringify(detailed),/private|taskId|apiKey/)
  const response=await fetch(detailed.generatedModels[0].url,{redirect:'error'})
  assert.equal(response.status,200)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes)
  assert.equal(await readFile(file,'utf8'),raw)
 }
 assert.equal((await fetch(origin+'/api/assets/'+asset.key+'?scope=stale')).status,409)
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
 const port=await start(t,createServer((req,res)=>{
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
 const port=await start(t,createServer((req,res)=>{
  requests.push(req.url)
  res.writeHead(302,{Location:'/redirect'}).end()
 }))
 const {client,fail}=await connect(t,port)
 assert.ok((await client.listTools()).tools.length)
 assert.deepEqual(requests,[])
 await fail('list_characters',{},/Launch Forma.cmd/)
 assert.deepEqual(requests,['/api/health'])
})

test('catalog search uses the project source and custom tags, and returns only requested preview images',async t=>{
 const id=crypto.randomUUID(),root='0123456789abcdef'
 const p=character('Cut','brandon')
 const db={version:1,current:p.id,projects:[p],revision:crypto.randomUUID(),hairTags:{[root]:{tags:['Frost']}}}
 const style={root,id:2,label:'Wave 01',base:{family:'Waves',presentation:'Neutral',types:['Wavy'],tags:[]}}
 const preview=Buffer.from('89504e470d0a1a0a','hex')
 let status='running',reads=0
 const port=await start(t,createServer((req,res)=>{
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
