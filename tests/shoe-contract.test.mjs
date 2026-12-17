import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {isFittedShoe,shoeOffset,exportParts,setPart,restoreFootwear} from '../src/model.js'
import {buildParts} from '../server/app.mjs'

const uploaded={key:'a'.repeat(36)+'.glb',type:'glb',name:'pair.glb',stage:3,kind:'Footwear',enabled:true,
 position:[-.56,1.04,.02],rotation:[0,0,0],scale:1}
const other={...uploaded,key:'b'.repeat(36)+'.obj',type:'obj'}
const project={source:'brandon',files:[uploaded]}
const adjustment={position:[.002,.003,-.01],rotation:[0,5,0],scale:1.08}

test('saved footwear defaults to feet while free placement and offset remain independent',()=>{
 assert.ok(isFittedShoe(project,uploaded))
 assert.deepEqual(shoeOffset(uploaded),{position:[0,0,0],rotation:[0,0,0],scale:1})
 const [pair]=exportParts(project)
 assert.equal(pair.fitFeet,true)
 assert.deepEqual(pair.position,[0,0,0])
 assert.deepEqual(uploaded.position,[-.56,1.04,.02])
 const manual={...uploaded,fitFeet:false,shoeFit:adjustment}
 assert.equal(exportParts({...project,files:[manual]})[0],manual)
 const fitted={...manual,fitFeet:true}
 const [adjusted]=exportParts({...project,files:[fitted]})
 assert.deepEqual(adjusted.position,adjustment.position)
 assert.deepEqual(adjusted.rotation,adjustment.rotation)
 assert.equal(adjusted.scale,adjustment.scale)
 assert.equal(fitted.position,uploaded.position)
})

test('fitting applies only to Brandon footwear meshes',()=>{
 assert.equal(isFittedShoe({source:'import'},uploaded),false)
 assert.equal(isFittedShoe(project,{...uploaded,kind:'Top'}),false)
 assert.equal(isFittedShoe(project,{...uploaded,type:'png'}),false)
 assert.deepEqual(exportParts({...project,source:'import'}),[uploaded])
 assert.deepEqual(exportParts({...project,files:[{...uploaded,enabled:false}]}),[])
})

test('only one fitted pair is visible after upload, re-enabling, or loading an older project',()=>{
 const files=setPart(project,other)
 assert.deepEqual(files.map(f=>f.enabled),[false,true])
 assert.deepEqual(setPart({...project,files},uploaded).map(f=>f.enabled),[true,false])
 assert.equal(uploaded.enabled,true)
 const old={...project,active:uploaded.key,files:[uploaded,other]}
 assert.deepEqual(restoreFootwear(old).files.map(f=>f.enabled),[true,false])
 assert.deepEqual(restoreFootwear({...old,active:null}).files.map(f=>f.enabled),[false,true])
 assert.deepEqual(setPart(project,{...other,fitFeet:false}).map(f=>f.enabled),[true,true])
 assert.deepEqual(setPart(project,{...other,type:'png'}).map(f=>f.enabled),[true,true])
})

test('render and export job transforms are validated and preserve the fitted pair flag',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'forma-shoe-test-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 await writeFile(join(dir,uploaded.key),'')
 const [fitted]=exportParts({...project,files:[{...uploaded,shoeFit:adjustment}]})
 const [job]=buildParts(dir,'brandon',[fitted])
 assert.deepEqual(job,{file:join(dir,uploaded.key),name:uploaded.name,fitFeet:true,...adjustment})
 const [manual]=buildParts(dir,'brandon',[{...uploaded,fitFeet:false}])
 assert.equal(manual.fitFeet,undefined)
 assert.equal(manual.position,uploaded.position)
 assert.throws(()=>buildParts(dir,'brandon',[fitted,fitted]),/one fitted pair/)
 assert.throws(()=>buildParts(dir,'import',[fitted]),/one fitted pair/)
 assert.throws(()=>buildParts(dir,'brandon',[{...fitted,fitFeet:'no'}]),/footwear/)
 assert.throws(()=>buildParts(dir,'brandon',[{...fitted,scale:0}]),/transforms/)
})
