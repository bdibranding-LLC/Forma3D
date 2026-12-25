import {createHash} from 'node:crypto'
import {lstat,open} from 'node:fs/promises'
import {join} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {portableAssetType,portableFileLimit,portableKey} from '../src/portableProject.js'

function fail(status,message){throw Object.assign(Error(message),{status})}

// Private editor response. Appending the SHA-256 of the bytes sent lets us
// read the asset once without creating a second copy or changing the archive.
export async function streamPortableAsset(response,state,settings,input){
 const check=()=>{
  if(settings.active!==state||settings.updating)fail(409,'The workspace changed. Reopen Export.')
 }
 check()
 const {key,limit}=input??{}
 if(!portableKey(key)||!Number.isSafeInteger(limit)||limit<0||limit>portableFileLimit)
  fail(400,'Invalid portable file request.')
 const folder=join(state.data,'assets'),path=join(folder,key)
 if(!(await lstat(folder)).isDirectory())fail(400,'Use a local asset folder without links.')
 const file=await lstat(path)
 if(!file.isFile())fail(400,'Use an ordinary file for this asset.')
 if(file.size>limit)fail(413,'Project is too large to package.')
 if(file.size<8)fail(400,'Invalid portable asset.')
 const handle=await open(path,'r')
 try{
  const info=await handle.stat()
  if(!info.isFile()||info.ino!==file.ino||info.dev!==file.dev||info.size!==file.size)
   fail(409,'The file changed. Reopen Export.')
  check()
  response.writeHead(200,{'Content-Type':portableAssetType,'Content-Length':info.size+32,'Cache-Control':'no-store'})
  await pipeline(handle.createReadStream({autoClose:false,end:info.size-1}),async function*(source){
   const hash=createHash('sha256')
   let size=0
   for await(const chunk of source){
    check()
    hash.update(chunk)
    size+=chunk.length
    yield chunk
   }
   const final=await handle.stat()
   check()
   if(size!==info.size||final.size!==size||final.mtimeMs!==info.mtimeMs||final.ctimeMs!==info.ctimeMs)
    fail(409,'The file changed. Reopen Export.')
   yield hash.digest()
  },response)
 }finally{await handle.close()}
}
