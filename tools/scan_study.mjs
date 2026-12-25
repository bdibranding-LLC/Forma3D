// Package the same scanned portrait projects available in the editor.
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {unzipSync} from 'fflate'
import {scanPeople,scanProjects} from '../src/scanPeople.js'
import {scanMeeting} from '../src/scanMeeting.js'
import {scanDefaults,scanActions,scanMouths} from '../src/scanPerformance.js'
import {handGestures} from '../src/slatePoses.js'
import {rigScan,animateScan} from '../src/scanRig.js'
import {portableContent,portableBlob,previewPortable} from '../src/portableProject.js'
import {buildScenePackage} from '../src/scenePackage.js'

const [, , name,output,...flags]=process.argv
const together=name==='Both'
assert((together||Object.hasOwn(scanPeople,name))&&output,'Use node tools/scan_study.mjs Juniper|Slate|Both outputFolder [--final] [--reverse] [--motion=idle|walk|still] [--mouth=natural|conversation|talk|laugh|closed] [--left=gesture] [--right=gesture] [--walk-together]')
const trail=flags.includes('--walk-together')
if(trail)assert(together,'Use Both for --walk-together.')
const mouth=flags.find(f=>f.startsWith('--mouth='))?.slice(8)
assert(mouth===undefined||scanMouths.includes(mouth),'Unknown mouth motion.')
if(together)assert(!mouth||['conversation','natural'].includes(mouth),'Use natural or conversation for the pair.')
const hands={}
for(const side of ['Right','Left']){
 const prefix='--'+side.toLowerCase()+'='
 const gesture=flags.find(f=>f.startsWith(prefix))?.slice(prefix.length)
 if(!gesture||gesture==='auto')continue
 assert(name==='Slate'&&handGestures.includes(gesture)&&gesture!=='custom','Use a Slate gesture preset.')
 hands[side]={gesture}
}
const posed=!!Object.keys(hands).length
const action=flags.find(f=>f.startsWith('--motion='))?.slice(9)??(mouth||posed?'idle':undefined)
assert(action===undefined||scanActions.includes(action))
if(together)assert(!action||action==='idle','The shared portrait uses both resting performances.')
const motion=together||action?{...scanDefaults,body:action??'idle',mouth:mouth??'natural',...(posed?{hands}:{})}:undefined
const label=trail?'Trail':together?'Both':motion?name+'-'+action:name
const folder=resolve(output,[label,mouth,...Object.values(hands).map(h=>h.gesture)].filter(Boolean).join('-'))
const final=flags.includes('--final')
await mkdir(join(folder,'Characters'),{recursive:true})
await mkdir(join(folder,'Assets'),{recursive:true})
const path=file=>join(folder,file)
globalThis.FileReader??=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
async function model(label){
 const source=Uint8Array.from(await readFile(join(motion?'src/scans':output,scanPeople[label]+'.glb'))).buffer
 if(!motion)return source
 const rig=rigScan(label,source,await readFile('src/scans/'+label+'-lids.jpg'))
 const bytes=animateScan(label,rig,motion)
 await writeFile(path(label+'.glb'),new Uint8Array(bytes))
 return bytes
}
const assets=new Map(),projects=[]
let scene
if(together){
 const a=await model('Juniper'),b=await model('Slate')
 const pair=scanMeeting(a.byteLength,b.byteLength,trail,mouth==='conversation')
 scene=pair.scene
 assets.set(pair.juniper.active,a)
 assets.set(pair.slate.active,b)
 projects.push([scene,trail?'Trail-Walk':'Juniper-and-Slate'])
}else{
 const bytes=await model(name)
 const portrait=scanProjects(name,bytes.byteLength,motion)
 scene=portrait.scene
 assets.set(portrait.actor.active,bytes)
 projects.push([portrait.actor,name],[scene,name+'-Portrait'])
}
const read=async id=>{
 assert(assets.has(id),'Unknown model')
 return assets.get(id)
}
const reverse=scene.director.shots.slice(0,-2).reduce((sum,s)=>sum+s.seconds,0)
const frame=flags.includes('--reverse')?Math.round(reverse*scene.director.fps):0
for(const [project,file] of projects){
 const blob=await portableBlob(portableContent(project),f=>read(f.key))
 const check=await previewPortable(blob)
 assert.equal(check.entries.length,assets.size)
 assert.equal(check.project.name,project.name)
 await writeFile(path(file+'.forma3d'),new Uint8Array(await blob.arrayBuffer()))
}
const {blob,manifest}=await buildScenePackage(scene,{revision:crypto.randomUUID(),read})
const files=unzipSync(new Uint8Array(await blob.arrayBuffer()))
for(const file of ['Scene.forma.json',...manifest.assets.map(a=>a.file)])await writeFile(path(file),files[file])
const render={width:final?1920:960,height:final?1080:540,first:frame,last:frame,shutter:0,quality:final?'final':'standard',samples:final?96:24}
await writeFile(path('job.json'),JSON.stringify({render,output:folder}))
console.log(name,[...assets.values()].reduce((total,b)=>total+b.byteLength,0),manifest.assets.length,'assets',manifest.durationSeconds,'seconds')
