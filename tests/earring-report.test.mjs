import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {summarizeEarrings,writeEarringReport} from '../tools/earring_report.mjs'

const catalog=JSON.parse(readFileSync(new URL('../public/moves.json',import.meta.url)))
const first=catalog[0],last=catalog.at(-1)

function directory(t){
  const dir=mkdtempSync(join(tmpdir(),'forma-earring-report-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

function action(fixture,{name,frames}=first){
  const worn=['hash_CF7B2BF4.model','hash_CF7B2BF4.model.001','Buttons','Pants']
  if(fixture==='stock')worn.push('Brandon | petrol crew neck')
  else worn.push('Chain','Bail','Bezel','Stone','Shirt','Fleece','Rib','Seams','Tape','Zipper_Track',
    'Zipper_Teeth','Zipper_Slider','Zipper_Pull','Welt','Hood','Zipper_Eyelet','Drawcord','Zipper_Tip')
  const hair=fixture==='braids'?['167240','75a115','a10dca','079d74','ba1a35']:
    ['00e6e9','2b57e6','c8441b','1c3db7','2c4d94']
  const basic=['disc','bezel','pave','princess','round','slim','huggie']
  const ears=['R','L'].flatMap(side=>[
    ...basic.map(style=>'helix-'+style+'-'+side),
    ...[...basic,'cross','cross-8','cross-28','cross-xl'].map(style=>'lobe-'+style+'-'+side)
  ])
  return {
    action:name,mode:'all',fixture,pairs:fixture==='stock'?615:1397,
    surfaces:{hair:hair.map(id=>'Hair-'+id),face:['Beard','Fibers','Eyebrows','Upper lashes','Lower lashes'],worn,ears},
    frames:Object.fromEntries(Array.from({length:frames},(_,i)=>[i,{}]))
  }
}

function write(dir,data){
  writeFileSync(join(dir,data.action+'.json'),JSON.stringify(data))
}

test('all three sweeps require every catalogue frame and count distinct surface pairs',t=>{
  const dir=directory(t)
  for(const fixture of ['dread','braids','stock']){
    for(const move of catalog)write(dir,action(fixture,move))
    const totals=writeEarringReport(dir,fixture)
    assert.deepEqual(totals,{fixture,actions:46,frames:5613,pairsPerFrame:fixture==='stock'?615:1397,
      checks:fixture==='stock'?3451995:7841361,contactFrames:0,contacts:0})
    assert.equal(readFileSync(join(dir,'actions.csv'),'utf8').trimEnd().split('\n').length,47)
    assert.equal(readFileSync(join(dir,'contacts.csv'),'utf8'),'action,frame,surfaces,indices\n')
  }
})

test('multiple contact witnesses in the last frame count as one flagged frame and keep all indices',t=>{
  const dir=directory(t)
  for(const move of catalog)write(dir,action('braids',move))
  const data=action('braids',last),frame=last.frames-1
  data.frames[frame]={'Hair-167240/helix-round-L':[0],'Beard/lobe-cross-8-R':[25,13],
    'Zipper_Pull/lobe-cross-xl-L':[1,2],'Fibers/Shirt':[9,0]}
  write(dir,data)
  const totals=writeEarringReport(dir,'braids')
  assert.equal(totals.contactFrames,1)
  assert.equal(totals.contacts,4)
  const lines=readFileSync(join(dir,'contacts.csv'),'utf8').trimEnd().split('\n').slice(1)
  assert.deepEqual(lines,Object.entries(data.frames[frame]).map(([pair,hit])=>
    [last.name,frame,pair,hit.join(' ')].join(',')))
})

test('reject partial or mixed runs, duplicate labels, wrong style sets, missing frames and duplicate keys',t=>{
  const dir=directory(t)
  for(const move of catalog.slice(0,-1))write(dir,action('dread',move))
  assert.throws(()=>writeEarringReport(dir,'dread'),/ENOENT/)
  assert(!existsSync(join(dir,'actions.csv')))
  write(dir,action('dread',last))
  const file=join(dir,first.name+'.json')
  for(const change of [
    d=>d.mode='probe',d=>d.fixture='stock',d=>d.action=last.name,d=>d.pairs--,
    d=>delete d.surfaces.face,d=>d.surfaces.worn.pop(),d=>d.surfaces.ears[0]=d.surfaces.ears[1],
    d=>d.surfaces.ears[0]='helix-cross-R',d=>d.surfaces.hair[2]='Hair-a10dca',
    d=>delete d.frames[0],d=>d.frames[0]=null,d=>d.frames[1]=[],d=>d.frames=Object.values(d.frames),
    d=>{d.frames['00']=d.frames[0];delete d.frames[0]}
  ]){
    const data=action('dread')
    change(data)
    writeFileSync(file,JSON.stringify(data))
    assert.throws(()=>writeEarringReport(dir,'dread'),new RegExp(first.name))
  }
  const duplicate=JSON.stringify(action('dread')).replace('"0":{}','"0":{"Beard/Pants":[0,2]},"0":{}')
  writeFileSync(file,duplicate)
  assert.throws(()=>summarizeEarrings(dir,'dread'),/Duplicate JSON key/)
  assert.throws(()=>summarizeEarrings(dir,'other'),/Expected dread/)
  assert(!existsSync(join(dir,'contacts.csv')))
})

test('reject untested pair directions, wrong fixtures, repeated styles and malformed witnesses',t=>{
  const dir=directory(t)
  for(const [pair,hit] of [
    ['lobe-cross-L/Beard',[0,1]],['lobe-round-L/lobe-pave-L',[0,1]],['Hood/lobe-disc-R',[2,3]],
    ['Hair-00e6e9/lobe-cross-28-L',[1,2]],['Pants/helix-round-R',[0]],['Beard/unknown',[1,2]],
    ...[null,1,[],[-1,0],[0,'2'],[2.4,3],[1,2,3]].map(v=>['Fibers/lobe-cross-R',v])
  ]){
    const data=action('stock')
    data.frames[0]={[pair]:hit}
    write(dir,data)
    assert.throws(()=>summarizeEarrings(dir,'stock'),/Invalid contact/)
  }
})
