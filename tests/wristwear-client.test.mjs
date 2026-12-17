import test from 'node:test'
import assert from 'node:assert/strict'
import {character,initialView} from '../src/model.js'
import {newPiercing} from '../src/piercings.js'
import {necklaceDefaults,wardrobeItem,applyItem} from '../src/wardrobe.js'
import {activeProject,editProject,makeVersion,timeline,travel,variantOf} from '../src/versions.js'
import {buildCharacter} from '../src/storage.js'
import {
 activeWristwear,availableWrist,changeWristStyle,newWristPiece,validWristPiece,
 validWristwear,wristKinds,wristSides,wristStyles,wristSummary
} from '../src/wristwear.js'

const watch=newWristPiece(),bracelet=newWristPiece('bracelet')
const all=wristKinds.flatMap(kind=>wristSides.map(side=>newWristPiece(kind,side)))
const project={...character('Brandon','brandon'),wristwear:[watch,bracelet]}
const stored=data=>JSON.parse(JSON.stringify(data))

test('each watch and bracelet style has a valid finish on either wrist',()=>{
 assert.deepEqual(Object.keys(wristStyles.watch),['classic','digital','diver'])
 assert.deepEqual(Object.keys(wristStyles.bracelet),['chain','beads','cuff'])
 for(const kind of wristKinds)for(const side of wristSides)for(const style in wristStyles[kind]){
  const piece=newWristPiece(kind,side,style)
  assert(validWristPiece(stored(piece)))
  const start=newWristPiece(kind,side)
  assert.deepEqual(changeWristStyle(start,style),{...piece,id:start.id})
 }
})

test('style changes preserve manual finishes, visibility, wrist and identity',()=>{
 const custom={...watch,side:'right',metal:'#121212',band:'#554411',enabled:false,roughness:.57}
 const digital=changeWristStyle(custom,'digital')
 assert.deepEqual(digital,{...custom,style:'digital',dial:newWristPiece('watch','right','digital').dial})
 assert.deepEqual(changeWristStyle(digital,'classic'),custom)
})

test('a watch and bracelet can share each wrist, hidden items retain their slot',()=>{
 assert.equal(validWristwear(all),true)
 assert.equal(validWristwear([]),true)
 for(const kind of wristKinds)assert.equal(availableWrist(all,kind),undefined)
 assert.equal(availableWrist([{...watch,enabled:false}],'watch'),'right')
 assert.equal(availableWrist([watch],'bracelet'),'right')
 assert.equal(availableWrist([bracelet],'bracelet'),'left')
 assert.equal(availableWrist([],'watch'),'left')
 assert.equal(wristSummary({...project,wristwear:all}),'2 watches · 2 bracelets')
 assert.equal(wristSummary(project),'1 watch · 1 bracelet')
 const hidden={...project,stage:2,wristwear:all.map(p=>({...p,enabled:false}))}
 assert.equal(wristSummary(hidden),'')
 assert.equal(initialView(hidden),'Portrait')
 assert.equal(initialView({...hidden,wristwear:[bracelet]}),'3D model')
 assert.deepEqual(activeWristwear({...project,source:'import'}),[])
 assert.deepEqual(activeWristwear({...project,wristwear:[watch,{...bracelet,enabled:false}]}),[watch])
})

test('reject bad recipe values, repeated slots and duplicate IDs',()=>{
 for(const invalid of [undefined,{},[null],Array(1),[watch,newWristPiece('watch')],[watch,{...bracelet,id:watch.id}], [...all,watch]])
  assert.equal(validWristwear(invalid),false)
 for(const delta of [{kind:'toString'},{id:'../file'},{id:'x'.repeat(65)},{style:'cuff'},{side:'both'},{enabled:1},
  {style:'constructor'},{band:null},{dial:'#abc'},{metal:'#FFFFFF00'},{roughness:0},{roughness:.9},{roughness:'0.12'},{roughness:NaN}]){
  assert.equal(validWristPiece({...watch,...delta}),false)
  assert.deepEqual(activeWristwear({...project,wristwear:[bracelet,{...watch,...delta}]}),[])
 }
})

test('a saved variation previews only its wrist and kind, retaining other edits',()=>{
 for(const kind of wristKinds){
  const piece={...newWristPiece(kind,'left',kind==='watch'?'digital':'beads'),enabled:false,metal:'#404040'}
  const entry=wardrobeItem(project,'  My design  ',kind,piece)
  assert.equal(entry.name,'My design')
  assert.deepEqual(entry.wristPiece,piece)
  assert.notEqual(entry.wristPiece,piece)
  const target={...character('Another','brandon'),wristwear:all,necklace:necklaceDefaults,piercings:[newPiercing()]}
  const patch=applyItem(target,stored(entry))
  assert.deepEqual(Object.keys(patch),['wristwear'])
  assert(validWristwear(patch.wristwear))
  for(const [i,item] of all.entries()){
   if(item.side==='left'&&item.kind===kind)assert.deepEqual(patch.wristwear[i],{...piece,id:item.id,enabled:true})
   else assert.equal(patch.wristwear[i],item)
  }
  const added=applyItem(character('New','brandon'),entry)
  assert.equal(added.wristwear.length,1)
  assert.notEqual(added.wristwear[0].id,piece.id)
  assert.equal(added.wristwear[0].enabled,true)
  assert.throws(()=>applyItem(character('New'),entry),/compatible/)
  assert.throws(()=>applyItem(target,{...entry,wristPiece:{...piece,style:'unknown'}}),/saved/)
  assert.throws(()=>wardrobeItem(project,'Mismatch',kind,kind==='watch'?bracelet:watch),/before saving/)
 }
})

test('new looks save hidden pieces and empty slots, legacy looks preserve current wristwear',()=>{
 const original={...project,necklace:necklaceDefaults,piercings:[newPiercing()],wristwear:[watch,{...bracelet,enabled:false}]}
 const look=wardrobeItem(original,'Weekend')
 const saved=stored(look),patch=applyItem(project,saved)
 assert.deepEqual(patch.wristwear,original.wristwear)
 assert.notEqual(patch.wristwear[0],saved.wristwear[0])
 assert.notEqual(look.wristwear[0],original.wristwear[0])
 assert.deepEqual(patch.piercings,original.piercings)
 assert.deepEqual(patch.necklace,original.necklace)
 assert.deepEqual(applyItem(project,wardrobeItem(character('Other','brandon'),'Empty')).wristwear,[])
 delete saved.wristwear
 assert.equal('wristwear' in applyItem(project,saved),false)
 assert.equal('wristwear' in applyItem(project,wardrobeItem(original,'Chain','necklace')),false)
})

test('undo coalesces finish gestures per field and piece, preserving versions and variants',()=>{
 let db={current:project.id,projects:[project]}
 for(const [i,delta] of [[0,{dial:'#112233'}],[0,{dial:'#445566'}],[0,{roughness:.42}],[0,{roughness:.55}],
  [1,{roughness:.32}],[1,{enabled:false}],[1,{enabled:true}],[1,{side:'left'}],[1,{style:'beads'}]]){
  db=editProject(db,project.id,p=>({wristwear:p.wristwear.map((v,j)=>i===j?{...v,...delta}:v)}),5)
 }
 assert.equal(timeline(db).past.length,7)
 const current=activeProject(db)
 assert.notEqual(current.wristwear,project.wristwear)
 assert.deepEqual(makeVersion(current,'Edited').project.wristwear,current.wristwear)
 assert.deepEqual(variantOf(db,current).wristwear,current.wristwear)
 assert.notEqual(variantOf(db,current).wristwear[0],current.wristwear[0])
 assert.equal(activeProject(travel(db)).wristwear[1].style,'chain')
 assert.deepEqual(activeProject(travel(travel(db),true)).wristwear,current.wristwear)
 while(timeline(db).past.length)db=travel(db)
 assert.deepEqual(activeProject(db),project)
})

test('client export omits hidden wristwear and rejects outdated servers before a build',async t=>{
 let support=0
 const requests=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  requests.push({url,body:options.body&&JSON.parse(options.body)})
  return Response.json(url==='/api/health'?{wardrobe:1,wristwear:support}:{status:'queued'})
 })
 await assert.rejects(buildCharacter(project,{parts:[]}),/Restart Forma/)
 assert.deepEqual(requests.map(r=>r.url),['/api/health'])
 support=1
 const hidden={...bracelet,enabled:false}
 await buildCharacter({...project,wristwear:[watch,hidden]},{parts:[]})
 assert.deepEqual(requests.at(-1),{url:'/api/build',body:{parts:[],wristwear:[watch]}})
 await buildCharacter({...project,wristwear:[hidden]},{parts:[]})
 assert.deepEqual(requests.at(-1),{url:'/api/build',body:{parts:[]}})
 await assert.rejects(buildCharacter({...project,wristwear:[watch,watch]},{parts:[]}),/Wardrobe/)
 await assert.rejects(buildCharacter({...project,source:'import'},{parts:[]}),/Wardrobe/)
 assert.equal(requests.length,4)
})
