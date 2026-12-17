import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Matrix4,Vector3} from 'three'
import {beardStyles} from '../src/beardStyles.js'
import {decodeStrands} from '../src/denseGeometry.js'

function file(path){
 return Uint8Array.from(readFileSync(new URL('../public/'+path,import.meta.url))).buffer
}

const poses=JSON.parse(readFileSync(new URL('../public/studio/poses.json',import.meta.url)))
// Clean shaven removes the facial groom entirely and has no fiber asset.
for(const {id} of beardStyles.filter(style=>style.id!=='shaved')){
 test(id+' fibers are tapered, attached to the lower face, and leave the lip opening clear',()=>{
  const buf=file('studio/beard'+(id==='full'?'':'-'+id)+'.hair')
  const {points,strands,low,size}=decodeStrands(buf)
  assert.equal(points,8*strands)
  assert.ok(strands>1000)
  const xyz=new Uint16Array(buf,36+strands*4,points*3)
  const width=new Uint8Array(buf,buf.byteLength-points)
  for(let k=0;k<points;k+=8)assert.ok(width[k+7]>0&&width[k+7]<width[k]*.15)
  for(const pose of Object.values(poses)){
   const matrix=new Matrix4().fromArray(pose.hairMatrix)
   const p=new Vector3()
   let under=0,cheek=0,upper=0
   for(let k=0;k<points;k++){
    p.set(...low.map((a,i)=>a+size[i]*xyz[3*k+i]/65535)).applyMatrix4(matrix)
    assert.ok(Math.abs(p.x)<.085&&p.y>1.48&&p.y<1.66&&p.z>.007&&p.z<.148)
    if(p.y<1.55)under++
    if(Math.abs(p.x)>.045)cheek++
    if(p.y>1.58&&Math.abs(p.x)<.02)upper++
    if(Math.abs(p.x)<.008)assert.ok(p.y<1.577||p.y>1.582)
   }
   assert.equal(under>0,id!=='mustache')
   assert.equal(cheek>0,id!=='mustache'&&id!=='goatee')
   assert.ok(upper>0)
  }
 })
}

test('Wavy softens the crown without moving any root or changing strand count',()=>{
 const buf=file('hair/dense/studio-2.hair')
 const raw=decodeStrands(buf)
 const settled=decodeStrands(buf.slice(0),'studio-2')
 assert.deepEqual(raw.roots,settled.roots)
 assert.equal(raw.points,settled.points)
 let change=0
 settled.chunks.forEach((chunk,i)=>{
  const a=raw.chunks[i].positions,b=chunk.positions
  for(let j=1;j<a.length;j+=6){
   assert.ok(a[j]>=b[j])
   change=Math.max(change,(a[j]-b[j])*raw.size[1]/65535)
  }
 })
 assert.ok(change>.005&&change<.025)
})
