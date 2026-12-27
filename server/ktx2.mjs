// Converts a KTX2 texture to PNG for the editor's GLB import. The Basis
// Universal transcoder builds functions from text while it runs, which the
// editor page's security policy forbids, so the conversion happens here.
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {encodePNG} from './png.mjs'

const RGBA32=13,LIMIT=8192
const folder=join(dirname(fileURLToPath(import.meta.resolve('three'))),'../examples/jsm/libs/basis')
function fail(message,status=400){throw Object.assign(Error(message),{status})}
const unreadable=()=>fail('This GLB has a KTX2 texture that could not be read. Export it with PNG or JPEG textures.')

let loading
export function transcoder(){
 return loading??=(async()=>{
  const file=join(folder,'basis_transcoder.js')
  const [code,wasmBinary]=await Promise.all([readFile(file,'utf8'),readFile(join(folder,'basis_transcoder.wasm'))])
  const start=new Function('require','__filename','__dirname',code+';return BASIS')(createRequire(import.meta.url),file,folder)
  const basis=await start({wasmBinary})
  basis.initializeBasis()
  return basis
 })().catch(error=>{
  loading=undefined
  if(error.code==='ENOENT')fail('The KTX2 texture decoder is missing from this installation.',500)
  throw error
 })
}

// The full-size image as straight RGBA.
export function decodeKTX2(basis,bytes){
 const file=new basis.KTX2File(new Uint8Array(bytes))
 try{
  if(!file.isValid()||!(file.isUASTC()||file.isETC1S()))unreadable()
  const width=file.getWidth(),height=file.getHeight()
  if(!(width>=1&&height>=1))unreadable()
  if(width>LIMIT||height>LIMIT)fail('This GLB has a KTX2 texture larger than 8192 pixels. Export it with smaller textures.')
  if(!file.startTranscoding())unreadable()
  const rgba=new Uint8Array(file.getImageTranscodedSizeInBytes(0,0,0,RGBA32))
  if(rgba.length!==width*height*4||!file.transcodeImage(rgba,0,0,0,RGBA32,0,-1,-1))unreadable()
  return {width,height,rgba,alpha:!!file.getHasAlpha()}
 }finally{
  file.close()
  file.delete()
 }
}

export async function ktx2ToPNG(bytes){
 const {width,height,rgba,alpha}=decodeKTX2(await transcoder(),bytes)
 return encodePNG(rgba,width,height,alpha)
}
