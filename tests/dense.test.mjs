import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,statSync,openSync,readSync,closeSync} from 'node:fs'
import {decodeStrands} from '../src/denseGeometry.js'
import {groomKey,makeGroom} from '../src/denseGroom.js'
import {createHairDye} from '../src/strandColor.js'

const root='f0f1eec47fc2525f'
test('[library] each library item ships all strands and three reference views',()=>{
 const folder=new URL('../public/hair/',import.meta.url)
 const rows=JSON.parse(readFileSync(new URL('catalog.json',folder))).styles
 for(const row of rows){
  const file=new URL('dense/'+row.root+'.hair',folder)
  const fd=openSync(file,'r'),h=Buffer.alloc(36)
  try{assert.equal(readSync(fd,h,0,36,0),36)}finally{closeSync(fd)}
  assert.equal(h.toString('ascii',0,4),'FHR2')
  assert.equal(h.readUInt32LE(4),row.strands)
  assert.equal(statSync(file).size,36+4*row.strands+7*h.readUInt32LE(8))
  assert.ok(statSync(new URL('portraits/'+row.root+'.jpg',folder)).size>1000)
 }
 for(let i=1;i<=4;i++)assert.equal(new DataView(read('studio-'+i)).getUint32(0),0x46485232)
})
function read(root){
 const b=readFileSync(new URL('../public/hair/dense/'+root+'.hair',import.meta.url))
 return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)
}
test('grooms select only trusted studio slots and catalog identifiers',()=>{
 assert.equal(groomKey({source:'brandon',hair:1}),'hair:studio-1')
 assert.equal(groomKey({source:'brandon',hair:0}),null)
 assert.equal(groomKey({source:'import',hair:1}),null)
 assert.equal(groomKey({source:'import',hair:root}),'hair:'+root)
 assert.equal(groomKey({source:'import',hair:'../../foo'}),null)
})
test('[library] full strands are connected only within a single guide, with physical radii',()=>{
 const data=read(root),view=new DataView(data)
 const g=decodeStrands(data)
 assert.equal(g.strands,43289)
 assert.equal(g.points,view.getUint32(8,true))
 assert.equal(g.chunks.reduce((n,c)=>n+c.indices.length,0),6*(g.points-g.strands))
 assert.equal(g.chunks.reduce((n,c)=>n+c.positions.length,0),6*g.points)
 const meta=new Uint8Array(data,36,4*g.strands),width=new Uint8Array(data,36+4*g.strands+6*g.points)
 let s=0,k=0
 for(const c of g.chunks){
  assert.ok(c.positions.length/3<65535)
  let v=0
  const tails=new Set()
  while(v<c.positions.length/6){
   const n=meta[4*s++]
   assert.equal(c.colors[v*8+3],width[k])
   assert.equal(c.colors[(v+n-1)*8+3],width[k+n-1])
   k+=n;v+=n;tails.add(v-1)
  }
  for(let i=0;i<c.indices.length;i+=6){
   if(tails.has(c.indices[i]>>1)||c.indices[i+5]>=v*2)assert.fail('Crossed a strand boundary')
  }
 }
 assert.equal(k,g.points)
 assert.equal(s,g.strands)
 const dye=createHairDye(),mesh=makeGroom('hair:'+root,g,dye)
 assert.equal(mesh.children.length,g.chunks.length)
 assert.equal(mesh.userData.strands,g.strands)
 const mat=mesh.children[0].material
 dye.set('#ff0099')
 assert.equal(mat.uniforms.hairDye.value.getHex(),0xff0099)
 assert.equal(mat.uniforms.hasHairDye.value,true)
 dye.set(null)
 assert.equal(mat.uniforms.hasHairDye.value,false)
})
test('[library] corrupt, truncated or old preview data cannot become a full groom',()=>{
 const data=read(root)
 for(const size of [0,32,36,data.byteLength-1])assert.throws(()=>decodeStrands(data.slice(0,size)))
 const bad=data.slice(0);new Uint8Array(bad)[36]=0
 assert.throws(()=>decodeStrands(bad))
 new Uint8Array(data)[3]=49
 assert.throws(()=>decodeStrands(data))
})
