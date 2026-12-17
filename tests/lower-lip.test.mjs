import test from 'node:test'
import assert from 'node:assert/strict'
import {poseOptions} from '../src/poses.js'
import {readHeads} from './read-heads.mjs'
import {matchLowerLip} from '../src/lowerLip.js'
import {applySculpt} from '../src/liveSculpt.js'

for(const preset of ['previous','relaxed','matched'])test(preset+' keeps the lower lip continuous with the mustache in every pose',()=>{
 for(const [pose] of poseOptions){
   const group=readHeads(pose,preset),entry={group}
   const [g,bare]=group.children.map(m=>m.geometry)
   const original=g.attributes.position.array.slice(),corners=g.index.array.slice()
   matchLowerLip(group,preset)
   const {position,lipUV}=g.attributes
   assert.equal(g.index.count,corners.length)
   assert.equal(lipUV.count,position.count)
   const rest=position.array.slice(),shared=[],sides=[0,0]
   for(let i=0;i<corners.length;i++){
     const o=corners[i],a=g.index.getX(i),b=bare.index.getX(i)
     const x=original[o*3]*1000,y=original[o*3+1]*1000,z=original[o*3+2]*1000
     const corner=Math.abs(x)>12&&Math.abs(x)<36&&y>1567&&y<1600&&z>91
     if(!corner&&(y>=1582||y<=1564||Math.abs(x)>23||z<94)){
       if(lipUV.getZ(a)!==0||position.getX(a)!==original[o*3]||
          position.getY(a)!==original[o*3+1]||position.getZ(a)!==original[o*3+2])
         assert.fail(pose+' changed outside the lower lip at corner '+i)
     }
     const cheek=Math.abs(x)>=21&&Math.abs(x)<=31&&y>=1575&&y<=1593&&z>98
     if(cheek)sides[Number(x>0)]++
     if(cheek||(Math.abs(x)<12&&y>=1572&&y<=1576.5&&z>105)){
       assert.equal(lipUV.getZ(a),1)
       assert.equal(lipUV.getX(a),bare.attributes.uv.getX(b))
       assert.equal(lipUV.getY(a),bare.attributes.uv.getY(b))
       shared.push([a,b])
     }
   }
   assert.ok(sides.every(count=>count>20))
   assert.ok(shared.length>sides[0]+sides[1]+20)
   function continuous(){
     for(const [a,b] of shared)for(let c=0;c<3;c++)
       assert.equal(position.array[3*a+c],bare.attributes.position.array[3*b+c])
   }
   continuous()
   matchLowerLip(group,preset)
   assert.equal(g.attributes.position,position)
   applySculpt(entry,{sculpt:{lipWidth:100,upperLip:53,chinHeight:-71,jawWidth:73}})
   assert.ok(shared.some(([a])=>position.getX(a)!==rest[3*a]))
   continuous()
   applySculpt(entry,{})
   assert.deepEqual(position.array,rest)
 }
})
