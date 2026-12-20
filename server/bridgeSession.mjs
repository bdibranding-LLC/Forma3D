import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto'
import {lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {isAbsolute,join,relative} from 'node:path'

// An MCP process may be started independently, from any working directory.
// Share only its restricted credential, outside the project and its backups.
const windows=process.platform==='win32'
const tokenPattern=/^[\w-]{43}$/
function sessionPath(port,create=false){
 const home=windows?process.env.LOCALAPPDATA:homedir()
 if(!home||!isAbsolute(home)||windows&&!/^[a-z]:\\/i.test(home)||
    !Number.isInteger(port)||port<1||port>65535)throw Error('Invalid local session location.')
 const base=windows?join(home,'Temp'):home
 if(windows&&create&&!lstatSync(base,{throwIfNoEntry:false})){
  if(relative(realpathSync.native(home),home))throw Error('Unsafe user folder.')
  mkdirSync(base,{recursive:true})
 }
 const parent=lstatSync(base)
 if(!parent.isDirectory()||relative(realpathSync.native(base),base)||
    !windows&&(parent.uid!==process.getuid()||parent.mode&0o022))throw Error('Unsafe session location.')
 const dir=join(base,windows?'Forma3D Sessions':'.forma3d-sessions')
 if(create)mkdirSync(dir,{recursive:true,mode:0o700})
 const stat=lstatSync(dir)
 if(!stat.isDirectory()||relative(realpathSync.native(dir),dir)||
    !windows&&(stat.uid!==process.getuid()||stat.mode&0o077))throw Error('Unsafe session folder.')
 return join(dir,port+'.session')
}

function readToken(path){
 const stat=lstatSync(path)
 if(!stat.isFile()||stat.nlink!==1||stat.size!==43||
    !windows&&(stat.uid!==process.getuid()||stat.mode&0o077))throw Error('Invalid session file.')
 const token=readFileSync(path,'utf8')
 if(!tokenPattern.test(token))throw Error('Invalid session credential.')
 return token
}

export function bridgeToken(port){
 try{return readToken(sessionPath(port))}
 catch{throw Error('No local Forma3D session. Start Launch Forma3D.cmd or npm start under this account and check FORMA_PORT.')}
}

export function registerBridge(server,token){
 if(!tokenPattern.test(token))throw Error('Invalid bridge credential.')
 server.on('listening',()=>{
  const {port,address}=server.address()
  if(address!=='127.0.0.1')return
  try{
   const path=sessionPath(port,true)
   const temp=path+'.'+randomUUID()
   // Replace only a previous private session after acquiring its port.
   if(lstatSync(path,{throwIfNoEntry:false}))readToken(path)
   writeFileSync(temp,token,{flag:'wx',mode:0o600})
   try{renameSync(temp,path)}catch(error){unlinkSync(temp);throw error}
   const cleanup=()=>{
    process.off('exit',cleanup)
    try{
     if(bridgeToken(port)===token)unlinkSync(path)
    }catch{} // Already gone or no longer a safe path.
   }
   server.once('close',cleanup)
   process.once('exit',cleanup)
  }catch{
   // The editor remains usable. Never fall back to unauthenticated MCP.
   console.error('Forma3D could not save its local session. MCP access is unavailable.')
  }
 })
}

// Opt-in links are capabilities for one GLB in one workspace and process.
// Do not expose the bearer token to tools, logs, URLs or redirects.
const lifetime=300
const glb=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\.glb$/
const now=()=>Math.floor(Date.now()/1000)
const signature=(token,key,scope,expires)=>createHmac('sha256',token)
 .update(JSON.stringify(['forma3d/model/1',key,scope,expires])).digest('base64url')

export function modelLink(token,key,scope){
 if(!glb.test(key)||!scope)return null
 const expires=String(now()+lifetime)
 const query=new URLSearchParams({scope,expires,signature:signature(token,key,scope,expires)})
 return '/api/assets/'+key+'?'+query
}

export function validModelLink(token,key,scope,url){
 if(!token||!scope||!glb.test(key)||url.pathname!=='/api/assets/'+key)return false
 const q=url.searchParams,expires=q.get('expires'),value=q.get('signature'),time=now()
 if(q.size!==3||q.get('scope')!==scope||!/^\d{10}$/.test(expires)||
    Number(expires)<=time||Number(expires)>time+lifetime||!tokenPattern.test(value))return false
 return timingSafeEqual(Buffer.from(value),Buffer.from(signature(token,key,scope,expires)))
}
