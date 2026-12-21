import {randomBytes,timingSafeEqual} from 'node:crypto'
import {registerBridge,validModelLink} from './bridgeSession.mjs'

const secret=()=>randomBytes(32).toString('base64url')
const bearer=key=>({authorization:'Bearer '+key})
const mediaPaths=['/api/assets/','/api/render/','/assets/','/hair/','/portraits/','/studio/',
 '/reference/','/moves.json','/studio-reel.mp4']
function matches(value,expected){
 if(typeof value!=='string')return false
 const a=Buffer.from(value),b=Buffer.from(expected)
 return a.length===b.length&&timingSafeEqual(a,b)
}

// Each running editor owns its credentials. Only an explicit launch can
// issue a short-lived browser grant. No HTTP route can mint a launch link.
export function editorAccess(server){
 const editor=secret(),bridge=secret()
 const media=mediaPaths.map(path=>({path,key:secret()}))
 const grants=new Map()
 registerBridge(server,bridge)
 const cookieName=()=> 'forma_media_'+server.address().port
 function launchUrl(){
  const grant=secret(),now=Date.now()
  for(const [key,expires] of grants)if(expires<=now)grants.delete(key)
  if(grants.size>=8)grants.delete(grants.keys().next().value)
  grants.set(grant,now+120000)
  return 'http://127.0.0.1:'+server.address().port+'/#open='+grant
 }
 function session(req,res){
  const auth=req.headers.authorization
  const grant=auth?.startsWith('Bearer ')?auth.slice(7):null
  const expires=grants.get(grant)
  if(expires!==undefined)grants.delete(grant)
  if(!(expires>Date.now())&&!matches(auth,'Bearer '+editor))return null
  // Images, videos, workers and GLB loaders cannot all set request headers.
  // This separate cookie authorizes media reads only, never editor API calls.
  res.setHeader('Set-Cookie',media.map(({path,key})=>
   cookieName()+'='+key+'; HttpOnly; SameSite=Strict; Path='+path))
  return {token:editor}
 }
 function role(req,path,url,scope){
  const auth=req.headers.authorization
  if(auth!==undefined){
   if(matches(auth,'Bearer '+editor))return 'editor'
   if(matches(auth,'Bearer '+bridge))return 'bridge'
   return null
  }
  const read=req.method==='GET'||req.method==='HEAD'
  if(!read)return null
  if(req.method==='GET'&&path.startsWith('/api/assets/')&&
    validModelLink(bridge,path.slice(12),scope,url))return 'model'
  if(req.headers['sec-fetch-site']!=='same-origin')return null
  const bucket=media.find(item=>path.startsWith(item.path))
  if(!bucket)return null
  const expected=cookieName()+'='+bucket.key
  return req.headers.cookie?.split(';').some(v=>matches(v.trim(),expected))?'media':null
 }
 return {launchUrl,session,role,editorHeaders:()=>bearer(editor),bridgeHeaders:()=>bearer(bridge)}
}

// Keep the bridge on the routes used by its tools. Only the editor can
// upload assets, manage settings and recovery, or start generation.
export function bridgeRoute(method,path,permission){
 if(permission==='off')return false
 if(method==='GET')return ['/api/health','/api/workspace','/hair/forma-tags.json','/moves.json'].includes(path)||
   /^\/api\/(?:build\/[\da-f-]{36}|render\/[\da-f-]{36}\.png)$/.test(path)
 return method==='POST'&&permission==='enabled'&&['/api/workspace','/api/build','/api/mcp/handoff'].includes(path)
}
