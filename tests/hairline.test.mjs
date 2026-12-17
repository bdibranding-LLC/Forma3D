import test from 'node:test'
import assert from 'node:assert/strict'
import {character,initialView} from '../src/model.js'
import {checkHair} from '../server/app.mjs'
import {originalLine,getHairline,editedLine,hairlinePatch,guideRoots,frontCoverage,computeOffsets} from '../src/hairline.js'

const root='f0f1eec47fc2525f'
const shape={height:9,left:4,right:-6,peak:3}
test('hairlines belong to a character and cut, including old projects and reset',()=>{
 const a=character('A','brandon',true)
 const b=character('B','brandon',true)
 delete a.hairlines
 assert.deepEqual(getHairline(a),originalLine)
 const first={...a,...hairlinePatch(a,shape)}
 assert.equal(editedLine(b),false)
 assert.equal(initialView(first),'3D model')
 const other={...first,hair:root}
 assert.equal(editedLine(other),false)
 const updated={...other,...hairlinePatch(other,{height:6})}
 assert.equal(getHairline(updated).height,6)
 const reset={...updated,...hairlinePatch(updated,originalLine)}
 assert.equal(editedLine(reset),false)
 assert.deepEqual(getHairline({...reset,hair:a.hair}),shape)
 assert.equal(editedLine({...first,hair:0}),false)
 assert.equal(editedLine({...first,source:'import'}),false)
 assert.equal(editedLine({...updated,source:'import'}),true)
 assert.equal(editedLine({...a,hairlines:{[a.hair]:{height:-200}}}),false)
})
test('jobs preserve valid signed settings, ignore bald cuts and reject malformed controls',()=>{
 const p={source:'brandon',hair:2,parts:[],hairline:shape,hairColor:'#aa4500'}
 assert.deepEqual(checkHair(p).hairline,shape)
 assert.equal(checkHair({...p,hair:0}).hairline,undefined)
 assert.equal(checkHair({...p,hairline:originalLine}).hairline,undefined)
 assert.equal(checkHair({...p,hairline:null}).hairline,undefined)
 for(const hairline of [true,1,'0',[],{height:-16},{peak:-1},{peak:13},{right:.5},{left:'3'},{left:NaN},{right:16},{foo:1},{constructor:0}]){
  assert.throws(()=>checkHair({...p,hairline}),/hairline/)
 }
})
test('[library] imported hair keeps its signed hairline settings',()=>{
 assert.deepEqual(checkHair({source:'import',parts:[],hair:root,hairline:shape,hairColor:'#aa4500'}).hairline,shape)
})

const surface={origin:[0,0,0],stepsPerDegree:1,azMin:-110,azMax:110,polarMin:0,polarMax:120,radii:Array(221*121).fill(.1)}
function point(az,t,r=.099){
 const a=az*Math.PI/180,b=t*Math.PI/180
 return [r*Math.sin(b)*Math.sin(a),r*Math.cos(b),r*Math.sin(b)*Math.cos(a)]
}
test('height, peak and independent temples follow skin depth with no movement at crown, ears or back',()=>{
 const roots=Float32Array.from([[0,55],[47,72],[-47,72],[0,5],[80,67],[170,58],[0,89]].flatMap(([a,t])=>point(a,t)))
 const offsets=computeOffsets(roots,shape,surface)
 assert.ok(offsets[1]>0&&offsets[5]>0&&offsets[9]<0)
 assert.ok(Array.from(offsets.subarray(12)).every(n=>n===0))
 for(let i=0;i<3;i++){
  const q=[0,1,2].map(k=>roots[3*i+k]+offsets[4*i+k])
  assert.ok(Math.abs(Math.hypot(...q)-.099)<1e-7)
  assert.equal(offsets[i*4+3],0)
 }
 const first=offsets.slice()
 computeOffsets(roots,{peak:9},surface,offsets)
 assert.ok(offsets[1]<0)
 assert.ok(offsets.subarray(4).every(n=>n===0))
 computeOffsets(roots,{left:12},surface,offsets)
 assert.ok(offsets[5]>0&&offsets[9]===0)
 assert.deepEqual(computeOffsets(roots,shape,surface,offsets),first)
 assert.ok(computeOffsets(roots,originalLine,surface,offsets).every(n=>n===0))
 assert.deepEqual(frontCoverage(roots,surface),{height:true,peak:true})
 assert.deepEqual(frontCoverage(Float32Array.from(point(-49,70)),surface),{height:false,peak:false})
 assert.ok(guideRoots(roots,surface).every(Number.isFinite))
})
