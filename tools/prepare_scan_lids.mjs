// Reproject the two pairs of lids from the same credited scan atlases.
// node tools/prepare_scan_lids.mjs <offline directory containing sharp>
import {readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {createRequire} from 'node:module'
import {readMotionGLB} from '../src/motionGLB.js'
import {scanPeople} from '../src/scanPortrait.js'
import {lidSample,projectSockets,projectionWidth} from '../src/scanEyelids.js'
import {liningAtlas} from './scan_lining.mjs'
const sharp=createRequire(join(resolve(process.argv[2]),'package.json'))('sharp')
sharp.cache(false)
for(const [name,id] of Object.entries(scanPeople)){
 const {json,bin}=readMotionGLB((await readFile('src/scans/'+id+'.glb')).buffer)
 function view(i,Type=Float32Array){
  const v=json.bufferViews[i]
  return new Type(bin.buffer,bin.byteOffset+v.byteOffset,v.byteLength/Type.BYTES_PER_ELEMENT)
 }
 const {tex}=projectSockets(name,view(0),view(3,Uint32Array),view(2))
 const image=await sharp(view(json.images[0].bufferView,Uint8Array)).raw().toBuffer({resolveWithObject:true})
 const {width,height}=image.info
 const rows=name==='Juniper'?1024:512
 const atlas=Buffer.alloc(1024*rows*3)
 const clamp=t=>Math.min(1,Math.max(0,t))
 function sample(s,t,dst){
  const i=s*width-.5,j=t*height-.5
  const a=Math.floor(i),b=Math.floor(j),fx=i-a,fy=j-b
  for(let k=0;k<3;k++){
   const pixel=(x,y)=>image.data[3*(y*width+x)+k]
   const row=y=>pixel(a,y)*(1-fx)+pixel(a+1,y)*fx
   atlas[dst+k]=Math.round(row(b)*(1-fy)+row(b+1)*fy)
  }
 }
 for(let y=0;y<512;y++)for(let x=0;x<1024;x++){
  const dst=3*(y*1024+x)
  if(y>=480){atlas.set([32,24,22],dst);continue}
  const side=+(x>=512),upper=y<240
  const u=clamp((x+.5-512*side-16)/480),v=clamp((y+.5-(upper?0:240)-12)/216)
  const p=lidSample(name,side,upper,u,v)
  const at=2*(Math.round(p.y+(upper?-3:5)*p.blend*clamp(1-v*4))*projectionWidth+Math.round(p.x))
  sample(tex[at],tex[at+1],dst)
 }
 if(rows>512)liningAtlas(view(0),view(2),view(3,Uint32Array),atlas,sample)
 const bytes=await sharp(atlas,{raw:{width:1024,height:rows,channels:3}}).jpeg({quality:97,chromaSubsampling:'4:4:4'}).toBuffer()
 await writeFile('src/scans/'+name+'-lids.jpg',bytes)
 console.log(name,bytes.length)
}
