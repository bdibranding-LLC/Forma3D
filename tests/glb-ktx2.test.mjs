import test from 'node:test'
import assert from 'node:assert/strict'
import {inflateSync} from 'node:zlib'
import {mkdtemp,mkdir,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {createApp} from '../server/app.mjs'
import {decodeKTX2,ktx2ToPNG,transcoder} from '../server/ktx2.mjs'
import {encodePNG} from '../server/png.mjs'
import {compression,expandGLB,readGLB} from '../src/expandGLB.js'
import {plainGLB} from '../src/glbImport.js'
import {ktx2} from './ktx2-fixture.mjs'

// The same transcoder the server uses.
const basis=await transcoder()
const decoders={texture:bytes=>ktx2ToPNG(bytes)}

// Reads back a PNG written without row filters.
function readPNG(png){
 assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10])
 const view=new DataView(png.buffer,png.byteOffset,png.byteLength)
 let at=8,width,height,type,idat=[]
 while(at<png.length){
  const length=view.getUint32(at),name=String.fromCharCode(...png.subarray(at+4,at+8))
  const body=png.subarray(at+8,at+8+length)
  if(name==='IHDR'){width=view.getUint32(at+8);height=view.getUint32(at+12);assert.equal(body[8],8);type=body[9]}
  if(name==='IDAT')idat.push(body)
  at+=12+length
 }
 assert.equal(at,png.length,'chunks fill the file exactly')
 const channels=type===6?4:3,raw=inflateSync(Buffer.concat(idat)),rgba=new Uint8Array(width*height*4).fill(255)
 assert.equal(raw.length,(width*channels+1)*height)
 for(let y=0;y<height;y++){
  assert.equal(raw[y*(width*channels+1)],0)
  for(let x=0;x<width;x++)for(let c=0;c<channels;c++)rgba[(y*width+x)*4+c]=raw[y*(width*channels+1)+1+x*channels+c]
 }
 return {width,height,rgba,alpha:type===6}
}
const pixel=(image,x,y)=>[...image.rgba.subarray((y*image.width+x)*4,(y*image.width+x)*4+4)]
function glb(json,bin){
 const text=new TextEncoder().encode(JSON.stringify(json)),head=text.length+3&~3,body=bin.length+3&~3
 const out=new Uint8Array(28+head+body),view=new DataView(out.buffer)
 view.setUint32(0,0x46546c67,true);view.setUint32(4,2,true);view.setUint32(8,out.length,true)
 view.setUint32(12,head,true);view.setUint32(16,0x4e4f534a,true)
 out.fill(32,20,20+head);out.set(text,20)
 view.setUint32(20+head,body,true);view.setUint32(24+head,0x004e4942,true);out.set(bin,28+head)
 return out
}
const red=[200,40,90,255],green=[10,220,30,255],blue=[0,60,250,128],clear=[255,255,0,0]
const texture=ktx2(2,2,[red,green,blue,clear])
// One triangle with a position buffer, then the texture, then a second mesh buffer after it.
function model(extra={}){
 const positions=new Uint8Array(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer),tail=new Uint8Array([1,2,3,4,5,6])
 const second=positions.length,third=second+(texture.length+3&~3)
 const bin=new Uint8Array(third+8)
 bin.set(positions);bin.set(texture,second);bin.set(tail,third)
 return glb({asset:{version:'2.0'},extensionsUsed:['KHR_texture_basisu','KHR_materials_emissive_strength'],extensionsRequired:['KHR_texture_basisu'],
  buffers:[{byteLength:bin.length}],
  bufferViews:[{buffer:0,byteOffset:0,byteLength:36,target:34962},{buffer:0,byteOffset:second,byteLength:texture.length},{buffer:0,byteOffset:third,byteLength:6}],
  accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]}],
  images:[{bufferView:1,mimeType:'image/ktx2',name:'Albedo'}],
  samplers:[{magFilter:9729}],
  textures:[{sampler:0,name:'Skin',extensions:{KHR_texture_basisu:{source:0}}}],
  materials:[{name:'Body',pbrMetallicRoughness:{baseColorTexture:{index:0}},extensions:{KHR_materials_emissive_strength:{emissiveStrength:2}}}],
  meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],nodes:[{mesh:0}],scenes:[{nodes:[0]}],scene:0,...extra},bin)
}

test('the transcoder reads the hand-built texture with every colour in its place',()=>{
 const image=decodeKTX2(basis,texture)
 assert.deepEqual([image.width,image.height],[8,8])
 assert.deepEqual(pixel(image,0,0),red)
 assert.deepEqual(pixel(image,7,3),green)
 assert.deepEqual(pixel(image,3,4),blue)
 assert.deepEqual(pixel(image,4,7),clear,'a fully transparent pixel keeps its colour')
})

test('a PNG written from pixels reads back identically, with or without alpha',async()=>{
 const rgba=new Uint8Array(5*3*4)
 for(let i=0;i<rgba.length;i++)rgba[i]=i*37%256
 const withAlpha=readPNG(await encodePNG(rgba,5,3))
 assert.deepEqual([withAlpha.width,withAlpha.height,withAlpha.alpha],[5,3,true])
 assert.deepEqual(withAlpha.rgba,rgba)
 const opaque=readPNG(await encodePNG(rgba,5,3,false))
 assert.equal(opaque.alpha,false)
 for(let i=0;i<15;i++)assert.deepEqual([...opaque.rgba.subarray(i*4,i*4+3)],[...rgba.subarray(i*4,i*4+3)])
 await assert.rejects(encodePNG(rgba,4,3),/Invalid image size/)
})

test('a GLB with a KTX2 texture becomes a plain GLB with a PNG in the same slot',async()=>{
 const input=model()
 assert.equal(compression(readGLB(input).json).textures,true)
 const {json,bin}=readGLB(await expandGLB(input,decoders))
 assert.deepEqual(compression(json),{draco:false,meshopt:false,textures:false,any:false})
 assert.deepEqual(json.extensionsUsed,['KHR_materials_emissive_strength'],'other extensions stay')
 assert.equal(json.extensionsRequired,undefined)
 assert.deepEqual(json.textures,[{sampler:0,name:'Skin',source:0}])
 assert.deepEqual(json.images,[{bufferView:1,mimeType:'image/png',name:'Albedo'}])
 assert.deepEqual(json.materials[0],{name:'Body',pbrMetallicRoughness:{baseColorTexture:{index:0}},extensions:{KHR_materials_emissive_strength:{emissiveStrength:2}}})
 const view=json.bufferViews[1]
 const image=readPNG(bin.slice(view.byteOffset,view.byteOffset+view.byteLength))
 assert.deepEqual([image.width,image.height,image.alpha],[8,8,true])
 assert.deepEqual([pixel(image,1,1),pixel(image,6,2),pixel(image,2,6),pixel(image,5,5)],[red,green,blue,clear])
 // The buffers on either side are untouched and still where their views say.
 const at=i=>bin.subarray(json.bufferViews[i].byteOffset,json.bufferViews[i].byteOffset+json.bufferViews[i].byteLength)
 assert.deepEqual(new Float32Array(at(0).slice().buffer),new Float32Array([0,0,0,1,0,0,0,1,0]))
 assert.deepEqual([...at(2)],[1,2,3,4,5,6])
 assert.equal(json.bufferViews.every(v=>v.byteOffset%4===0&&v.byteOffset+v.byteLength<=bin.length),true)
 assert.equal(json.buffers[0].byteLength,bin.length)
})

test('shared, embedded and fallback textures are each handled once and correctly',async()=>{
 const encoded='data:image/ktx2;base64,'+Buffer.from(texture).toString('base64')
 let calls=0
 const counting={texture:bytes=>{calls++;return decoders.texture(bytes)}}
 const {json,bin}=readGLB(await expandGLB(model({
  images:[{bufferView:1,mimeType:'image/ktx2'},{uri:encoded},{uri:'data:image/png;base64,AAAA',mimeType:'image/png'}],
  textures:[{extensions:{KHR_texture_basisu:{source:0}}},{extensions:{KHR_texture_basisu:{source:0}}},
   {extensions:{KHR_texture_basisu:{source:1}}},{source:2,extensions:{KHR_texture_basisu:{source:0}}},{source:2}]}),counting))
 assert.equal(calls,2,'each KTX2 image is converted once')
 assert.deepEqual(json.textures,[{source:0},{source:0},{source:1},{source:2},{source:2}],'a fallback image is kept')
 assert.equal(json.images[1].uri,undefined)
 assert.equal(json.images[1].mimeType,'image/png')
 const view=json.bufferViews[json.images[1].bufferView]
 assert.deepEqual(pixel(readPNG(bin.slice(view.byteOffset,view.byteOffset+view.byteLength)),0,0),red)
 assert.equal(json.images[2].uri,'data:image/png;base64,AAAA','an ordinary image is left alone')
})

test('importing a KTX2 file converts it, and a damaged texture is refused with a reason',async()=>{
 const file=new File([model()],'robot.glb',{type:'model/gltf-binary'})
 const plain=await plainGLB(file,async()=>decoders)
 assert.notEqual(plain,file)
 assert.equal(plain.name,'robot.glb')
 assert.equal(compression(readGLB(new Uint8Array(await plain.arrayBuffer())).json).any,false)
 const broken=model()
 const {json}=readGLB(broken)
 // Corrupt the KTX2 identifier inside the binary chunk.
 const start=broken.length-(json.buffers[0].byteLength+3&~3)+json.bufferViews[1].byteOffset
 broken[start+1]=0
 await assert.rejects(expandGLB(broken,decoders),/KTX2 texture that could not be read.*PNG or JPEG/)
 await assert.rejects(expandGLB(model({images:[{uri:'skin.ktx2'}]}),decoders),/another file/)
 await assert.rejects(expandGLB(model({images:[]}),decoders),/damaged or incomplete/)
})

test('the server converts a KTX2 texture for the editor only',async t=>{
 const temp=join(process.cwd(),'.temp')
 await mkdir(temp,{recursive:true})
 const base=await mkdtemp(join(temp,'forma-ktx2-'))
 const app=createApp(base)
 await new Promise(done=>app.listen(0,'127.0.0.1',done))
 t.after(async()=>{await new Promise(done=>app.close(done));await rm(base,{recursive:true,force:true})})
 const url='http://127.0.0.1:'+app.address().port
 const post=(body,headers=app.access.editorHeaders())=>fetch(url+'/api/texture/ktx2',{method:'POST',headers:{origin:url,...headers},body})
 const reply=await post(texture)
 assert.equal(reply.status,200)
 assert.equal(reply.headers.get('content-type'),'image/png')
 const image=readPNG(new Uint8Array(await reply.arrayBuffer()))
 assert.deepEqual([image.width,image.height,pixel(image,0,0),pixel(image,4,7)],[8,8,red,clear])
 const bad=await post(new Uint8Array(64))
 assert.equal(bad.status,400)
 assert.match((await bad.json()).error,/KTX2 texture that could not be read/)
 assert.equal((await post(texture,{})).status>=400,true,'a request without the editor\'s access is refused')
})
