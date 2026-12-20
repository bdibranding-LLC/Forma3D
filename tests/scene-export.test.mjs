import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {buildSceneJob,createApp} from '../server/app.mjs'

const library={assets:{template:true,hair:true},hairRoots:new Map()}
const placement={position:[1,2,3],rotation:[-15,30,10],scale:1.3}
const mesh={key:'a'.repeat(36)+'.glb',kind:'Prop',name:'Door',objectEdits:{pivot:[.1,0,0],spin:'y'},...placement}
const project={source:'import',move:1,shirt:null,hair:0,parts:[mesh]}
const instance={...placement,name:'Cabinet',project}
const studio={...instance,name:'Actor',project:{source:'brandon',move:2,shirt:null,hair:2,parts:[],pose:'relaxed'}}
const scene={source:'import',mode:'scene',instances:[instance,studio]}

async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'forma-scene-export-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 await writeFile(join(dir,mesh.key),'')
 return dir
}

test('scene export validates nested projects, separates transforms and resolves local paths',async t=>{
 const dir=await fixture(t)
 const app=createApp(dir)
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(()=>new Promise(resolve=>app.close(resolve)))
 const health=await (await fetch('http://127.0.0.1:'+app.address().port+'/api/health',{headers:app.access.editorHeaders()})).json()
 assert.equal(health.sceneMode,true)
 const input=structuredClone(scene)
 input.instances[0].project.parts[0].file='ignored.glb'
 input.instances[0].project.parts[0].position=[5,0,-2]
 const job=buildSceneJob(input,dir,library)
 assert.equal(job.mode,'scene')
 assert.equal(job.instances.length,2)
 const [a,b]=job.instances
 assert.deepEqual(a.position,placement.position)
 assert.equal(a.name,instance.name)
 assert.equal(a.project.parts[0].file,join(dir,mesh.key))
 assert.deepEqual(a.project.parts[0].position,[5,0,-2])
 assert.deepEqual(a.project.parts[0].objectEdits,mesh.objectEdits)
 assert.equal(b.project.pose,'relaxed')
 assert.equal(b.project.hair,2)
 assert.throws(()=>buildSceneJob(scene,dir,{...library,assets:{template:false}}),{status:503})
})

test('scene builds reject recursive, empty, invalid and over-budget assemblies before invoking Blender',async t=>{
 const dir=await fixture(t)
 const reject=instances=>assert.throws(()=>buildSceneJob({...scene,instances},dir,library),{status:400})
 for(const instances of [null,[],[null],[{}],Array(33).fill(instance),Array(5).fill(studio)])reject(instances)
 for(const change of [{name:''},{scale:0},{position:[NaN,0,1]},{rotation:[1,2]},{scale:10001},{position:[10001,0,0]}])
  reject([{...instance,...change}])
 for(const change of [{...scene},{instances:[]},{render:{}},{brandonWalk:true},{walkOutput:'x'},{output:'x'},
   {parts:[]},{parts:[null]},{parts:[{...mesh,key:'../file.glb'}]},{parts:[{...mesh,objectEdits:{spin:'foo'}}]},
   {source:'brandon',pose:'unknown'},{source:'brandon',pose:'t',hair:12},{rings:[{}]}])
  reject([{...instance,project:{...project,...change}}])
 const many={...instance,project:{...project,parts:Array(51).fill(mesh)}}
 reject([many,many])
 assert.equal(buildSceneJob({...scene,instances:Array(32).fill(instance)},dir,library).instances.length,32)
})
