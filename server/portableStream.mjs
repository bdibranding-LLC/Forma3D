import {StringDecoder} from 'node:string_decoder'
import {headerSize,packageLimit,portableHeader,readPortable} from '../src/portableProject.js'

function fail(message,status=400){throw Object.assign(Error(message),{status})}

export function glbMetadataLength(b,size){
 if(b.length<20||size<=20||b.toString('ascii',0,4)!=='glTF'||b.readUInt32LE(4)!==2||
   b.readUInt32LE(8)!==size||b.toString('ascii',16,20)!=='JSON')fail('Invalid binary glTF 2.0 file.')
 const length=b.readUInt32LE(12)
 if(length>size-20)fail('Truncated GLB.')
 return length
}

// The HTTP iterator only advances after the preceding write finishes. Keep
// unconsumed bytes of the current chunk for the next file in the archive.
export function portableReader(source,length){
 const total=length==null?null:Number(length)
 if(total!==null&&(!Number.isSafeInteger(total)||total<headerSize))fail('Incomplete project header.')
 if(total>packageLimit)fail('File exceeds the upload limit.',413)
 const iterator=source.iterator?.({destroyOnReturn:false})??source[Symbol.asyncIterator]()
 let pending=Buffer.alloc(0),received=0
 async function next(){
  while(!pending.length){
   const {value,done}=await iterator.next()
   if(done)return false
   received+=value.byteLength
   if(received>packageLimit)fail('File exceeds the upload limit.',413)
   pending=value
  }
  return true
 }
 async function consume(size,write){
  while(size>0){
   if(!await next())fail('The file is incomplete. Missing project data.')
   const count=Math.min(size,pending.length,128*1024)
   const chunk=pending.subarray(0,count)
   pending=pending.subarray(count)
   await write(chunk)
   size-=count
  }
 }
 async function read(size){
  const bytes=Buffer.allocUnsafe(size)
  let offset=0
  await consume(size,chunk=>{bytes.set(chunk,offset);offset+=chunk.length})
  return bytes
 }
 return {
  async manifest(validateEdits){
   const header=await read(headerSize)
   const end=portableHeader(header,total??packageLimit)
   const data=Buffer.allocUnsafe(end)
   data.set(header)
   let offset=headerSize
   await consume(end-headerSize,chunk=>{data.set(chunk,offset);offset+=chunk.length})
   return readPortable(data,total,validateEdits)
  },
  read,consume,
  async finish(){
   if(await next())fail('Unexpected data after the project.')
   if(total!==null&&received!==total)fail('Incomplete project upload.')
  },
  async close(){await iterator.return?.()}
 }
}

// The same OBJ checks apply to normal uploads and portable projects. A face
// row may be very long. Only its leading tokens can affect these checks.
export function objValidator(){
 const decoder=new StringDecoder('utf8')
 let carry='',vertex=false,face=false
 function scan(text){
  vertex||=/^v\s+[-+.\d]/m.test(text)
  face||=/^f\s+\d/m.test(text)
  if(/^[^\S\r\n\u2028\u2029]*(mtllib|call|csh)\b/im.test(text))invalid()
 }
 function invalid(){fail('Use an OBJ with faces and no external material library, or export a self-contained GLB.')}
 return {
  push(chunk){
   const text=carry+decoder.write(chunk)
   const end=Math.max(...['\n','\r','\u2028','\u2029'].map(c=>text.lastIndexOf(c)))+1
   const complete=text.slice(0,end)
   if(end)scan(complete)
   carry=text.slice(end).replace(/^\s+/,' ').replace(/^([vf])\s+/,'$1 ').slice(0,16)
   // The original OBJ test allows any whitespace after a vertex/face
   // marker, including a line break. Keep it across chunk boundaries.
   const marker=/^([vf])\s+(?![\s\S])/m.exec(complete)
   if(marker)carry=marker[1]+'\n'+carry
  },
  finish(chunk){
   scan(carry+decoder.end(chunk))
   if(!vertex||!face)invalid()
  }
 }
}
