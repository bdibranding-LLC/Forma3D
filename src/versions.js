import {pinHead,snapshotHead,supported} from './headLock.js'
import {sculptFor} from './sculpt.js'

// Symbol keys stay out of workspace JSON, version snapshots and ZIPs.
const stacks=Symbol('Session history')
// A deliberate action such as applying a preset must not merge with a slider drag.
export const separateEdit=Symbol('Separate undo step')
const empty={past:[],future:[]}
export const timeline=(db,id=db.current)=>db[stacks]?.[id]??empty
export const versionsFor=(db,id=db.current)=>db.versions?.[id]??[]
export const activeProject=(db,id=db.current)=>db.projects.find(p=>p.id===id)

function replace(db,p,stack){
  return {...db,projects:db.projects.map(old=>old.id===p.id?p:old),
    [stacks]:{...db[stacks],[p.id]:stack}}
}

export function editProject(db,id,change,time){
  const p=activeProject(db,id)
  if(!p)return db
  const patch=typeof change==='function'?change(p):change
  const keys=Object.keys(patch).filter(k=>!['id','source','mode','headRevision'].includes(k)&&p[k]!==patch[k])
  if(!keys.length)return db
  const next=pinHead({...p,...Object.fromEntries(keys.map(k=>[k,patch[k]]))})
  const stack=timeline(db,id)
  // Navigation and selecting a reference aren't character edits.
  const edits=keys.filter(k=>!['active','stage','partLabel'].includes(k))
  if(!edits.length)return replace(db,next,stack)
  // Group adjacent keystrokes and slider drags into a single undo.
  let field=edits.length===1&&['brief','notes','budget','costs','lighting','hairColor','shirt'].includes(edits[0])?edits[0]:null
  if(edits.length===1&&edits[0]==='environment'&&p.environment?.kind===next.environment.kind){
    const changed=Object.keys(next.environment).filter(k=>p.environment[k]!==next.environment[k])
    if(changed.length===1&&typeof next.environment[changed[0]]!=='boolean')field='environment.'+changed[0]
  }
  if(edits.length===1&&edits[0]==='sculpt'){
    const before=sculptFor(p),after=sculptFor(next)
    const fields=Object.keys(before).filter(k=>before[k]!==after[k])
    // Slider events form a gesture. Swatches and picker selections are discrete.
    if(fields.length===1&&!fields[0].endsWith('Color')&&fields[0]!=='skinTone')field='sculpt.'+fields[0]
  }
  if(edits.length===1&&edits[0]==='necklace'&&p.necklace&&next.necklace){
    const fields=Object.keys({...p.necklace,...next.necklace}).filter(k=>p.necklace[k]!==next.necklace[k])
    if(fields.length===1&&['number','string'].includes(typeof next.necklace[fields[0]])&&
      !['surface','shape','pendantKey'].includes(fields[0]))field='necklace.'+fields[0]
  }
  const jewelry=edits.length===1&&['piercings','wristwear','rings'].includes(edits[0])?edits[0]:null
  if(jewelry&&p[jewelry]?.length&&p[jewelry].length===next[jewelry]?.length){
    const changed=next[jewelry].filter((v,i)=>v!==p[jewelry][i])
    if(changed.length===1){
      const item=changed[0],prior=p[jewelry][next[jewelry].indexOf(item)]
      const fields=Object.keys({...prior,...item}).filter(k=>prior[k]!==item[k])
      const continuous={
        wristwear:['roughness','metal','band','dial'],
        rings:['width','roughness','metal','stone'],
        piercings:['size','gauge','drop','x','y','angle','clearance','roughness','metal','stone']
      }
      if(fields.length===1&&continuous[jewelry].includes(fields[0]))
        field=(jewelry==='piercings'?'piercing':jewelry)+'.'+item.id+'.'+fields[0]
    }
  }
  // Group a native color picker's repeated input events, never edits to
  // different garments, layer switches, resets or placement changes.
  if(edits.length===1&&edits[0]==='files'&&next.files.length===p.files.length){
    const changes=next.files.filter((part,i)=>part!==p.files[i])
    if(changes.length===1){
      const current=changes[0],old=p.files[next.files.indexOf(current)]
      if(p.mode==='object'&&current.objectEdits!==old.objectEdits){
        const after=current.objectEdits??{},before=old.objectEdits??{}
        const keys=Object.keys({...before,...after}).filter(k=>after[k]!==before[k])
        if(keys.length===1&&['color','metalness','roughness'].includes(keys[0])&&after[keys[0]]!=null)
          field='object.'+current.key+'.'+keys[0]
        if(keys.length===1&&keys[0]==='materials'&&after.materials){
          const slots=Object.keys({...before.materials,...after.materials}).filter(i=>after.materials[i]!==before.materials?.[i])
          const index=slots[0],a=after.materials[index],b=before.materials?.[index]
          const fields=Object.keys({...a,...b}).filter(k=>a?.[k]!==b?.[k])
          if(slots.length===1&&fields.length===1&&a?.[fields[0]]!=null)
            field='object.'+current.key+'.materials.'+index+'.'+fields[0]
        }
      }
      const colors=current.outfitColors??{},before=old.outfitColors??{}
      const changed=Object.keys({...before,...colors}).filter(k=>colors[k]!==before[k])
      if(changed.length===1&&colors[changed[0]]&&Object.keys({...old,...current}).every(k=>k==='outfitColors'||old[k]===current[k]))
        field='outfit.'+current.key+'.'+changed[0]
    }
  }
  if(patch[separateEdit])field=null
  const merge=field&&stack.field===field&&time-stack.time<600
  return replace(db,next,{past:merge?stack.past:[...stack.past.slice(-49),p],future:[],field,time})
}

export function travel(db,redo=false){
  const p=activeProject(db),s=timeline(db)
  const from=redo?'future':'past',to=redo?'past':'future'
  const target=s[from].at(-1)
  if(!target)return db
  const next=target.stage===p.stage?target:{...target,stage:p.stage,
    active:target.files.some(f=>f.key===p.active)?p.active:null}
  return replace(db,next,{[from]:s[from].slice(0,-1),[to]:[...s[to],p]})
}

export function makeVersion(project,name,kind='named'){
  return {id:crypto.randomUUID(),name:name.trim().slice(0,72),kind,createdAt:new Date().toISOString(),
    project:structuredClone(pinHead(project))}
}
export function addVersion(db,entry){
  const id=entry.project.id
  const list=[entry,...versionsFor(db,id)]
  // Auto checkpoints rotate independently. Named versions never expire.
  let autos=0
  const keep=list.filter(v=>v.kind!=='automatic'||++autos<=20)
  return {...db,versions:{...db.versions,[id]:keep},[stacks]:{...db[stacks],[id]:{...timeline(db,id),field:null}}}
}
export function deleteVersion(db,id){
  return {...db,versions:{...db.versions,[db.current]:versionsFor(db).filter(v=>v.id!==id)}}
}
// Undo a removal without applying the checkpoint to the current model or
// replacing any edits made since the version was saved.
export function undoVersionDeletion(db,entry,index){
  const list=versionsFor(db)
  if(entry.project.id!==db.current||index<0||list.some(v=>v.id===entry.id))return db
  const versions=[...list]
  versions.splice(index,0,entry)
  return {...db,versions:{...db.versions,[db.current]:versions}}
}
export function restoreVersion(db,entry,before){
  const p=activeProject(db)
  if(!p||entry.project.id!==p.id||entry.project.source!==p.source||!supported(entry.project))return db
  const stack=timeline(db)
  const saved=addVersion(db,before)
  // Keep this project's name and identity, even after a rename.
  return replace(saved,snapshotHead({...structuredClone(entry.project),id:p.id,name:p.name}),
    {past:[...stack.past.slice(-49),p],future:[]})
}
export function variantOf(db,project){
  const names=new Set(db.projects.map(p=>p.name.toLowerCase()))
  const stem=project.name.slice(0,48).trim()
  let name=stem+' · Variant',n=2
  while(names.has(name.toLowerCase()))name=stem+' · Variant '+n++
  return {...structuredClone(pinHead(project)),id:crypto.randomUUID(),name}
}
