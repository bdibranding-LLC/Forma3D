import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Vector3} from 'three'
import {buildRingJob,createApp} from '../server/app.mjs'
import {newRing,ringSides,fingers} from '../src/rings.js'

test('server exports only enabled rings with validated finger slots and fields',()=>{
 const band=newRing(), signet=newRing('right','index','signet')
 assert.equal(buildRingJob('import',undefined),undefined)
 assert.deepEqual(buildRingJob('brandon',[{...band,enabled:false},{...signet,file:'unsafe'}]),[signet])
 for(const input of [[band,band],[band,{...band,id:'other'}],{},{length:0},[null],
  [{...band,finger:'all'}],[{...band,side:'both'}],[{...band,width:NaN}],
  [{...band,width:10,enabled:false}],[{...band,style:'toString'}]])
  assert.throws(()=>buildRingJob('brandon',input))
 assert.throws(()=>buildRingJob('import',[band]))
})
test('server reports ring export support',async t=>{
 const app=createApp()
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(()=>app.close())
 const res=await fetch('http://127.0.0.1:'+app.address().port+'/api/health',{headers:app.access.editorHeaders()})
 assert.equal((await res.json()).rings,1)
})
test('[library] ten distinct finger frames face outward and stay centered in all editor poses',async()=>{
 const {ringMatrix,ringFrame}=await import('../src/ringPreview.js')
 const {default:fit}=await import('../src/ringFit.json',{with:{type:'json'}})
 for(const pose of ['a','t','relaxed']){
  const seen=new Set()
  for(const side of ringSides)for(const finger of fingers){
   const piece=newRing(side,finger)
   const m=ringMatrix(pose,piece)
   assert.ok(Math.abs(m.determinant()-1)<.0001)
   const frame=ringFrame(piece,{source:'brandon',pose},1)
   assert.ok(frame.target.x*(side==='left'?1:-1)>.1)
   assert.ok(frame.direction.dot(new Vector3().setFromMatrixColumn(m,2))>.85)
   assert.ok(frame.target.distanceTo(new Vector3().setFromMatrixPosition(m))<.007)
   seen.add(fit[side][finger].bone)
  }
  assert.equal(seen.size,10)
 }
})
test('[library] editing a ring only replaces that ring and clears stale geometry on pose reload',async()=>{
 const {createRingPreview}=await import('../src/ringPreview.js')
 const models=new Group(),canvas={dataset:{}},disposed=[]
 const preview=createRingPreview({canvas,models,studio:{invalidate(){},uniforms:{}},disposeModel:g=>disposed.push(g)})
 const body={group:new Group()}
 const a=newRing(),b=newRing('right','index','signet')
 const sync=(rings,entry=body)=>preview.sync({project:{source:'brandon',pose:'a'},rings},entry)
 sync([a,b])
 const [first,second]=models.children
 assert.equal(canvas.dataset.rings,'ready')
 sync([{...a,width:5},b])
 assert.deepEqual(disposed,[first])
 assert.ok(models.children.includes(second))
 sync([b],null)
 assert.equal(models.children.length,0)
 sync([b])
 preview.dispose()
 assert.equal(models.children.length,0)
})
