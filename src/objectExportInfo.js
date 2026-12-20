import {included} from './model.js'
import {profileDefaults,validProfile} from './gameProfiles.js'
import {cleanupRecord} from './cleanupProfiles.js'

export function uniqueName(label,used){
 const base=String(label||'').split(/[?#]/)[0].split(/[\\/]/).pop().replace(/\.(glb|obj)$/i,'')
  .normalize('NFC').replace(/[^\p{L}\p{N}\p{M}_-]+/gu,'_').replace(/^_+|_+$/g,'').slice(0,80)||'Part'
 let name=base
 for(let i=2;used.has(name.toLowerCase());i++)name=base+'_'+i
 used.add(name.toLowerCase())
 return name
}

// Keep provider IDs, local paths and arbitrary project data out of the GLB
// and companion file. Generated filenames can include the asset key prefix.
export function objectExportInfo(project,options={}){
 if(project.mode!=='object'||project.source!=='import')throw Error('Choose an object project.')
 const {profile='glb'}=options
 if(typeof profile!=='string'||!Object.hasOwn(profileDefaults,profile))throw Error('Check the prop profile.')
 const {scale,front,fps,includeSpin}={...profileDefaults[profile],...options}
 if(!validProfile({scale,front,fps,includeSpin}))throw Error('Check the prop export settings.')
 const used=new Set()
 const parts=included(project).map(file=>{
  if(file.kind!=='Prop'||typeof file.key!=='string'||!/^[a-f0-9-]{36}\.(glb|obj)$/.test(file.key))throw Error('Choose an imported prop model.')
  const {pivot=[0,0,0],spin}=file.objectEdits||{}
  if(!Array.isArray(pivot)||pivot.length!==3||!pivot.every(Number.isFinite))throw Error('Check the prop pivot.')
  const label=String(file.name||'').replaceAll(file.key,'').replaceAll(file.key.slice(0,8),'')
  const cleanup=cleanupRecord(file.cleanup)
  return {name:uniqueName(label,used),pivot:[...pivot],spin:includeSpin&&['x','y','z'].includes(spin)?spin:null,
   ...(cleanup?.kind==='prop'?{cleanup}:{})}
 })
 if(!parts.length)throw Error('Add a visible model before exporting a prop.')
 return {version:1,kind:'prop',profile,scale,units:'m',up:'+Y',front,includeSpin,fps,parts}
}
