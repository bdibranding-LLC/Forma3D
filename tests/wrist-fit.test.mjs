import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,Group} from 'three'
import {buildWristwearJob,createApp} from '../server/app.mjs'
import {newWristPiece} from '../src/wristwear.js'

test('build permits only valid enabled Brandon wristwear and whitelists its fields',()=>{
 const watch=newWristPiece(),beads=newWristPiece('bracelet','left','beads')
 assert.equal(buildWristwearJob('import',undefined),undefined)
 assert.deepEqual(buildWristwearJob('brandon',[{...watch,path:'unsafe'},{...beads,enabled:false}]),[watch])
 for(const input of [[watch,watch],[{...watch,kind:'bracelet'}],[{...watch,side:'both'}],
   [{...beads,roughness:NaN}],[{...watch,metal:'abc'}],{},[{...watch,style:'constructor'}]])
  assert.throws(()=>buildWristwearJob('brandon',input))
 assert.throws(()=>buildWristwearJob('import',[watch]))
})
test('server advertises wrist export',async t=>{
 const app=createApp()
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(()=>app.close())
 const data=await fetch('http://127.0.0.1:'+app.address().port+'/api/health',{headers:app.access.editorHeaders()}).then(r=>r.json())
 assert.equal(data.wristwear,1)
})
test('[library] only the selected sleeve moves and its lift follows the largest enabled piece',async()=>{
 const {sleevePush,liftSleeve,wristMatrix,wristFrame}=await import('../src/wristPreview.js')
 const watch=newWristPiece(),cuff=newWristPiece('bracelet','left','cuff')
 const project={source:'brandon',wristwear:[watch,cuff]}
 const push=sleevePush(project)
 assert.equal(push.right,0)
 assert.equal(push.left,sleevePush({...project,wristwear:[watch]}).left)
 assert.ok(push.left>sleevePush({...project,wristwear:[{...watch,enabled:false},cuff]}).left)
 assert.deepEqual(sleevePush({...project,source:'import'}),{left:0,right:0})
 for(const pose of ['a','t','relaxed','rest']){
  const m=wristMatrix(pose,'left')
  const vertex=(matrix,y)=>new Vector3(.049,y,.01).applyMatrix4(matrix)
  const before=[vertex(m,.009),vertex(m,.23),vertex(wristMatrix(pose,'right'),.009)]
  const buffer=new Float64Array(4264*3),start=1248*3
  before[0].toArray(buffer,0)
  buffer.set(before.flatMap(v=>v.toArray()),start)
  liftSleeve(buffer,pose,push,'Jacket_Rib')
  assert.deepEqual([...buffer.slice(0,3)],before[0].toArray())
  assert.ok(new Vector3().fromArray(buffer,start).distanceTo(vertex(m,.009+push.left))<1e-7)
  assert.deepEqual([...buffer.slice(start+3,start+9)],before.slice(1).flatMap(v=>v.toArray()))
  assert.ok(m.determinant()>.97)
 }
 const l=wristFrame(watch,{...project,pose:'a'},1)
 const r=wristFrame({...watch,side:'right'},{...project,pose:'a'},1)
 assert.ok(l.target.x>.4&&r.target.x<-.4)
 assert.ok(l.direction.x>0&&r.direction.x<0)
})
test('[library] clearing the edited wrist restores the original silver strands',async()=>{
 const {createWristPreview}=await import('../src/wristPreview.js')
 const group=new Group(),stock=new Group(),models=new Group()
 stock.name='Bracelet'
 group.add(stock)
 const canvas={dataset:{}}
 const preview=createWristPreview({canvas,models,studio:{invalidate(){},uniforms:{}},disposeModel(){}})
 const sync=wristwear=>preview.sync({project:{source:'brandon',pose:'a'},wristwear},{group})
 sync([newWristPiece('bracelet','right','chain')])
 assert.equal(stock.visible,false)
 assert.equal(models.children.length,1)
 sync([])
 assert.equal(stock.visible,true)
 assert.equal(models.children.length,0)
 preview.dispose()
})
