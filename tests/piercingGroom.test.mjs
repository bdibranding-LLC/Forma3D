import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Matrix4} from 'three'
import {readHeads} from './read-heads.mjs'
import {syncFaceHair} from '../src/eyeGroom.js'
import {applySculpt} from '../src/liveSculpt.js'
import {sculptFor} from '../src/sculpt.js'
import {newPiercing} from '../src/piercings.js'
import {buildPiercing} from '../src/piercingMesh.js'
import {preparePiercingGroom,withPiercingGroom} from '../src/piercingGroom.js'
import {decodeStrands} from '../src/denseGeometry.js'
import {makeGroom} from '../src/denseGroom.js'
import {createHairDye} from '../src/strandColor.js'
import {fitLipFibers} from '../src/lipSeal.js'
import {fitCornerFibers} from '../src/mouthCorners.js'

const project={source:'brandon',beard:'full',mustache:true,sculpt:{lipWidth:100,upperLip:16,
  craniumWidth:65,jawWidth:73,jawAngle:75,chinWidth:49,chinHeight:-71,chinDepth:34,neckWidth:-80,
  browDensity:72,lashDensity:65,mustacheThickness:0}}

function fixture(){
  const group=readHeads('a','previous')
  const head=group.getObjectByName('Head')
  const poses=JSON.parse(readFileSync(new URL('../public/studio/poses.json',import.meta.url)))
  const attachment=group.userData.attachment=new Matrix4().fromArray(poses.a.hairMatrix)
  const buf=readFileSync(new URL('../public/studio/beard.hair',import.meta.url))
  const model=decodeStrands(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),'beard')
  const fibers=makeGroom('BeardFibers',model,createHairDye())
  fibers.matrixAutoUpdate=false
  fibers.matrix.copy(attachment)
  fitLipFibers(fibers,attachment)
  fitCornerFibers(fibers,attachment,'full',false)
  group.add(fibers)
  const entry={group,head,fibers}
  applySculpt(entry,project)
  syncFaceHair(entry,sculptFor(project),project)
  return entry
}

function pair(entry,site,style,change={}){
  const settings={...newPiercing(site,style),side:'both',...change}
  return {group:buildPiercing(settings,entry)}
}

test('preview parts only hit facial strands and restores the exact groom after edit, removal or failed draw',()=>{
  const entry=fixture()
  const brow=entry.eyeHair.meshes.brows
  const tubes=brow.geometry
  const meshes=[brow,...entry.fibers.children]
  const original=meshes.map(m=>m.geometry)
  const positions=original.map(g=>g.attributes.position.array.slice())
  const list=[pair(entry,'brow','barbell'),pair(entry,'lip','hoop')]
  assert.equal(preparePiercingGroom(entry,list),true)
  assert.equal(preparePiercingGroom(entry,list),false)
  const changes=withPiercingGroom(entry,()=>meshes.map((m,i)=>{
    const a=m.geometry.attributes.position.array
    let count=0
    for(let j=0;j<a.length;j++)if(a[j]!==positions[i][j])count++
    return count
  }))
  assert.ok(changes[0]>0 && changes[0]<positions[0].length/8)
  assert.ok(changes.slice(1).some(n=>n>0))
  assert.throws(()=>withPiercingGroom(entry,()=>{throw Error('stop')}),/stop/)
  meshes.forEach((m,i)=>{
    assert.equal(m.geometry,original[i])
    assert.deepEqual(m.geometry.attributes.position.array,positions[i])
  })
  preparePiercingGroom(entry,[list[1]])
  withPiercingGroom(entry,()=>assert.equal(brow.geometry,tubes))
  preparePiercingGroom(entry,[])
  withPiercingGroom(entry,()=>meshes.forEach((m,i)=>assert.equal(m.geometry,original[i])))
  preparePiercingGroom(entry,[list[0]])
  withPiercingGroom(entry,()=>assert.notEqual(brow.geometry,tubes))
  syncFaceHair(entry,sculptFor({sculpt:{browDensity:0}}),project)
  preparePiercingGroom(entry,[list[0]])
  withPiercingGroom(entry,()=>assert.equal(brow.geometry,tubes))
})
