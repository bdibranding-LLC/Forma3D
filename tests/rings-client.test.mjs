import test from 'node:test'
import assert from 'node:assert/strict'
import {activeRings,availableFinger,changeRingStyle,fingers,fingerName,newRing,ringSides,ringStyles,ringSummary,validRing,validRings} from '../src/rings.js'
import {character,initialView} from '../src/model.js'
import {wardrobeItem,applyItem,necklaceDefaults} from '../src/wardrobe.js'
import {newWristPiece} from '../src/wristwear.js'
import {newPiercing} from '../src/piercings.js'
import {activeProject,editProject,makeVersion,timeline,travel,variantOf} from '../src/versions.js'
import {buildCharacter} from '../src/storage.js'

const all=ringSides.flatMap(side=>fingers.map(finger=>newRing(side,finger)))
const base=character('Brandon','brandon')
const project={...base,rings:[newRing(),newRing('right','index','inlay')]}
const stored=value=>JSON.parse(JSON.stringify(value))

test('every ring style supports all ten positions, preserving manual edits across styles',()=>{
 assert.deepEqual(Object.keys(ringStyles),['band','signet','solitaire','pave','inlay'])
 assert.equal(new Set(all.map(fingerName)).size,10)
 assert.equal(fingerName(newRing()),'Left ring finger')
 for(const piece of all)for(const style of Object.keys(ringStyles)){
  const ring=newRing(piece.side,piece.finger,style)
  assert(validRing(stored(ring)))
  assert.deepEqual(changeRingStyle(piece,style),{...ring,id:piece.id})
  const custom={...piece,enabled:false,metal:'#aa1122',stone:'#001122',roughness:.8,width:5.6}
  assert.deepEqual(changeRingStyle(custom,style),{...custom,style})
 }
})

test('the next free finger alternates hands, and hidden rings retain their positions',()=>{
 const rings=[]
 for(let i=0;i<10;i++){
  const {side,finger}=availableFinger(rings)
  assert.equal(side,i%2?'right':'left')
  if(i<2)assert.equal(finger,'ring')
  rings.push({...newRing(side,finger),enabled:i%2===0})
  assert(validRings(stored(rings)))
 }
 assert.equal(availableFinger(rings),undefined)
 assert.deepEqual(availableFinger(rings.filter(r=>r.finger!=='thumb'||r.side!=='right')),{side:'right',finger:'thumb'})
 assert.deepEqual(activeRings({...base,rings}),rings.filter(r=>r.enabled))
 assert.deepEqual(activeRings({...base,source:'import',rings}),[])
 assert.equal(ringSummary({...base,rings}),'5 rings')
 assert.equal(ringSummary({...base,rings:[rings[0]]}),'1 ring')
 assert.equal(ringSummary({...base,rings:[rings[1]]}),'')
 assert.equal(initialView({...base,stage:2,rings:[rings[0]]}),'3D model')
 assert.equal(initialView({...base,stage:2,rings:[rings[1]]}),'Portrait')
})

test('reject conflicting positions, IDs, malformed styles and unsafe ring values',()=>{
 const ring=newRing()
 assert(validRings([]))
 assert(validRings(all))
 assert(validRing({...ring,width:2,roughness:.05}))
 assert(validRing({...ring,width:6,roughness:.85}))
 for(const list of [null,{},Array(2),[ring,null],[ring,newRing()],[ring,{...ring,side:'right'}],[...all,newRing()]]){
  assert.equal(validRings(list),false)
 }
 for(const delta of [{style:'constructor'},{style:'watch'},{style:['band']},{finger:'palm'},{side:'both'},
  {enabled:1},{metal:'#123'},{stone:'#12345678'},{id:'../'},{id:''},{id:'1'.repeat(65)},{width:'3'},{width:1.99},
  {width:6.01},{width:Infinity},{roughness:0},{roughness:.86},{roughness:NaN}]){
  assert.equal(validRing({...ring,...delta}),false)
  assert.deepEqual(activeRings({...base,rings:[...project.rings,{...all[0],...delta}]}),[])
 }
})

test('a saved variation changes only its finger and reuses the original slot ID if occupied',()=>{
 const ring={...newRing('right','index','signet'),enabled:false,metal:'#ffda98'}
 const item=wardrobeItem(project,'   Signet   ','ring',ring)
 assert.equal(item.name,'Signet')
 assert.deepEqual(item.ring,ring)
 assert.notEqual(item.ring,ring)
 const copy=character('Other','brandon')
 const worn=applyItem(copy,stored(item))
 assert.deepEqual(Object.keys(worn),['rings'])
 assert.notEqual(worn.rings[0].id,ring.id)
 assert.deepEqual(worn.rings,[{...ring,enabled:true,id:worn.rings[0].id}])
 const target={...copy,rings:all,wristwear:[newWristPiece()],piercings:[newPiercing()],necklace:necklaceDefaults}
 const patch=applyItem(target,stored(item))
 assert.deepEqual(Object.keys(patch),['rings'])
 assert(validRings(patch.rings))
 for(const [i,r] of all.entries()){
  if(r.side===ring.side&&r.finger===ring.finger)assert.deepEqual(patch.rings[i],{...ring,enabled:true,id:r.id})
  else assert.equal(patch.rings[i],r)
 }
 assert.throws(()=>applyItem(character('Imported'),item),/compatible/)
 assert.throws(()=>applyItem(copy,{...item,ring:{...ring,finger:'invalid'}}),/saved/)
 assert.throws(()=>wardrobeItem(copy,'Bad','ring',{...ring,width:-2}),/before saving/)
})

test('new looks include hidden rings and empty fingers, existing looks preserve current rings',()=>{
 const other={...project,wristwear:[newWristPiece()],piercings:[newPiercing()],necklace:necklaceDefaults,
  rings:[project.rings[0],{...project.rings[1],enabled:false}]}
 const look=wardrobeItem(other,'Look')
 const patch=applyItem(base,stored(look))
 for(const name of ['rings','wristwear','necklace','piercings']){
  assert.deepEqual(patch[name],other[name])
  assert.notEqual(look[name],other[name])
 }
 assert.equal('rings' in applyItem(project,{...look,rings:undefined}),false)
 assert.equal('rings' in applyItem(project,wardrobeItem(other,'Necklace','necklace')),false)
 assert.deepEqual(applyItem(project,wardrobeItem(base,'Empty')).rings,[])
})

test('history groups width and finish changes per ring but keeps moves and removals discrete',()=>{
 let db={current:project.id,projects:[project]}
 for(const [index,delta] of [[0,{width:3}],[0,{width:2.5}],[0,{metal:'#aa1122'}],[0,{metal:'#112233'}],
  [1,{metal:'#123455'}],[1,{enabled:false}],[0,{side:'right',finger:'thumb'}],[0,{finger:'middle'}],[0,{style:'signet'}]]){
  db=editProject(db,project.id,p=>({rings:p.rings.map((r,i)=>i===index?{...r,...delta}:r)}),5)
 }
 assert.equal(timeline(db).past.length,7)
 const current=activeProject(db)
 assert.deepEqual(makeVersion(current,'Edited').project.rings,current.rings)
 assert.deepEqual(variantOf(db,current).rings,current.rings)
 assert.notEqual(variantOf(db,current).rings[0],current.rings[0])
 db=editProject(db,project.id,{rings:current.rings.slice(0,1)},6)
 assert.equal(timeline(db).past.length,8)
 assert.deepEqual(activeProject(travel(db)).rings,current.rings)
 assert.deepEqual(activeProject(travel(travel(db),true)).rings,current.rings.slice(0,1))
 while(timeline(db).past.length)db=travel(db)
 assert.deepEqual(activeProject(db),project)
})

test('export omits hidden rings, preserves other jewelry and checks server support',async t=>{
 let support=0
 const requests=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  requests.push({url,body:options.body&&JSON.parse(options.body)})
  return Response.json(url==='/api/health'?{wardrobe:1,wristwear:1,rings:support}:{status:'queued'})
 })
 await assert.rejects(buildCharacter(project,{parts:[]}),/Restart Forma/)
 assert.deepEqual(requests.map(r=>r.url),['/api/health'])
 support=1
 const watch=newWristPiece(),[shown,second]=project.rings,hidden={...second,enabled:false}
 await buildCharacter({...project,wristwear:[watch],rings:[shown,hidden]},{parts:[]})
 assert.deepEqual(requests.at(-1),{url:'/api/build',body:{parts:[],rings:[shown],wristwear:[watch]}})
 await buildCharacter({...project,rings:[hidden]},{parts:[]})
 assert.deepEqual(requests.at(-1),{url:'/api/build',body:{parts:[]}})
 await assert.rejects(buildCharacter({...project,rings:[shown,shown]},{parts:[]}),/Wardrobe/)
 await assert.rejects(buildCharacter({...project,source:'import'},{parts:[]}),/Wardrobe/)
 assert.equal(requests.length,4)
})
