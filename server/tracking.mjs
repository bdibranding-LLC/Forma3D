import {lstatSync,realpathSync} from 'node:fs'
import {join,parse,relative,resolve,sep} from 'node:path'
import {isLocalPath,localVolume,longPath} from './studio.mjs'
import {checkModels,modelDigests} from '../tools/tracking_models.mjs'

function fail(message,status=400){throw Object.assign(Error(message),{status})}

// Walk from the volume root so a junction to a remote share is rejected
// before reading the next path component. Repeat on every request.
function trackingDirectory(path){
 const issue='Choose an existing local tracking folder without links or junctions.'
 if(!isLocalPath(path)||path.length>1024||!localVolume(path))fail(issue)
 const dir=longPath(resolve(path)),root=parse(dir).root
 if(dir===root)fail(issue)
 let current=root
 try{
  for(const part of dir.slice(root.length).split(sep)){
   current=join(current,part)
   if(part.toLowerCase()==='.git'||!lstatSync(current).isDirectory())fail(issue)
  }
  if(relative(realpathSync.native(dir),dir))fail(issue)
 }catch{fail(issue)}
 return dir
}

export function inspectTrackingFolder(path){
 return checkModels(trackingDirectory(path))
}

export function requireTrackingFolder(path){
 const {enabled,missing,invalid}=inspectTrackingFolder(path)
 if(!enabled)fail(['Choose a folder with at least one verified tracking model.',
  missing.length?'Missing files: '+missing.join(', ')+'.':'',
  invalid.length?'Unverified files: '+invalid.join(', ')+'.':''].filter(Boolean).join(' '))
}

export function serveTrackingModel(res,path,name){
 if(!path||!Object.hasOwn(modelDigests,name))fail('Tracking model unavailable.',404)
 const {content}=checkModels(trackingDirectory(path),{[name]:modelDigests[name]},name)
 if(!content)fail('Check the local tracking models in Settings → Assets.',409)
 res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store','Content-Length':content.length})
 res.end(content)
}
