import React,{useEffect,useRef,useState} from 'react'
import {Box,Check,ChevronDown,Copy,Download,FileArchive,Folder,LoaderCircle,Plus,Trash2,UserRound,X} from 'lucide-react'
import {character,steps,included,exportBeard,exportParts,chapter,hairStyles,promptFor,isMesh} from './model'
import {beardStyles} from './beardStyles'
import {faceSettings} from './sculpt.js'
import {asset,api,buildCharacter,download,readable} from './storage'
import {Budget,FileList,Transform} from './Inspector'
import {selectedHair} from './hair'
import {colorName,hasGroom,parseHairColor} from './hairColor'
import {skinName} from './skinTone.js'
import {editedLine,getHairline} from './hairline'
import {supported} from './headLock'
import {piercingSummary} from './piercings'
import {wristSummary} from './wristwear'
import {ringSummary} from './rings'
import companyMark from './bdibranding-symbol-offwhite.svg?no-inline'

function Modal({open,title,children}){
 const dialog=useRef()
 useEffect(()=>{const d=dialog.current;d.showModal();return()=>d.close()},[])
 return <dialog ref={dialog} onCancel={()=>open(null)} onClick={e=>{if(e.target===dialog.current)open(null)}} aria-label={title}>
  <div className="modalInner"><div className="row"><h1>{title}</h1><button className="icon" aria-label="Close dialog" onClick={()=>open(null)}><X/></button></div>{children}</div>
 </dialog>
}
export function CreateDialog({open,projects,create,assets}){
 const [name,rename]=useState(''),[base,select]=useState('import')
 const duplicate=projects.some(c=>c.name.toLowerCase()===name.trim().toLowerCase())
 return <Modal open={open} title="New character">
 <form onSubmit={e=>{e.preventDefault();if(name.trim()&&!duplicate)create(character(name.trim(),base))}}>
  <label className="field">Character name<input required maxLength={64} value={name} autoFocus onChange={e=>rename(e.target.value)} placeholder="Enter a name"/></label>
  {duplicate&&<small className="warning">A character already has this name.</small>}
  {assets.template?<><strong>Starting point</strong>
  <div className="bases">
   <button type="button" aria-pressed={base==='import'} onClick={()=>select('import')}><Box/><span>Blank character<small>Start with a concept sheet and assemble your own GLB or OBJ parts.</small></span></button>
   <button type="button" aria-pressed={base==='brandon'} onClick={()=>select('brandon')}><img src="/portraits/2-37.png" alt=""/><span>Brandon template<small>Keep the v48 face and rig. Customize hair, shirt, parts and movement.</small></span></button>
  </div></>:<p>Start with a blank character and assemble your own GLB or OBJ parts.</p>}
  <div className="actions"><button type="button" onClick={()=>open(null)}>Cancel</button><button disabled={!name.trim()||duplicate} className="primary"><Plus/>Create character</button></div>
 </form>
 </Modal>
}
export function FilesDialog(props){
 const {p,update,open,projects,notify}=props
 const [name,rename]=useState(p.name),[removing,ask]=useState(null)
 const duplicate=projects.some(c=>c.id!==p.id&&c.name.toLowerCase()===name.trim().toLowerCase())
 const file=p.files.find(f=>f.key===p.active)
 return <Modal open={open} title="Project settings">
 <div className="brandCredit">
  <img src={companyMark} alt="bdibranding" width="66" height="66"/>
  <div><strong>bdibranding LLC</strong><span>Design and development</span></div>
 </div>
 <div className="rename"><input maxLength={64} aria-label="Project name" value={name} onChange={e=>rename(e.target.value)}/><button disabled={!name.trim()||duplicate||p.name===name.trim()} className="outline" onClick={()=>{update({name:name.trim()});notify('Character renamed.')}}>Rename</button></div>
 {duplicate&&<small className="warning">A character already has this name.</small>}
 <div className="row"><strong>{p.source==='brandon'?'Brandon v48 template':'Custom assembly'}</strong><span className="muted">{included(p).length} {included(p).length===1?'part':'parts'} visible</span></div>
 <p>Select a file to inspect it. Hidden parts stay in the project and are excluded from the Blender scene.</p>
 {p.files.length?<div>{p.files.map(f=><div key={f.key} className="managedFile"><FileList {...props} files={[f]}/><button className="icon" aria-label={'Remove '+f.name} onClick={()=>ask(f.key)}><Trash2/></button>
 {removing===f.key&&<div className="confirm">{f.kind==='Piercing'?'Remove this mesh and its worn copies?':'Remove from this project?'}<button onClick={()=>ask(null)}>Cancel</button><button className="warning" onClick={()=>{update({files:p.files.filter(x=>x.key!==f.key),active:p.active===f.key?null:p.active,
   ...(f.kind==='Piercing'?{piercings:(p.piercings||[]).filter(item=>item.piercingKey!==f.key)}:{}),
   ...(p.necklace?.shape==='import'&&p.necklace.pendantKey===f.key?{necklace:{...p.necklace,pendant:false,shape:'disc',pendantKey:undefined}}:{})});ask(null)}}>Remove</button></div>}
 </div>)}</div>:<div className="noFiles">Add files from a workflow step to see them here.</div>}
 {file&&isMesh(file)&&<Transform {...props} file={file}/>}
 <Budget {...props}/>
 </Modal>
}
async function saveArchive(p,hairInfo){
 const {zipSync,strToU8}=await import('fflate')
 const doc={...p,steps:steps.map((s,i)=>({title:s.title,complete:p.done.includes(i),tutorial:chapter(s.time),instructions:promptFor({...p,stage:i}),checklist:s.tasks.map((name,k)=>({name,checked:!!p.tasks[i+'-'+k]}))}))}
 if(hairInfo)doc.hairInfo=hairInfo
 if(hasGroom(p))doc.hairline=getHairline(p)
 const files={'project.json':strToU8(JSON.stringify(doc,null,2)),'workflow.txt':strToU8(doc.steps.map((s,i)=>[(s.complete?'[x] ':'[ ] ')+s.title,s.tutorial,s.instructions,...s.checklist.map(t=>(t.checked?'  [x] ':'  [ ] ')+t.name)].join('\n')).join('\n\n'))}
 const assets=new Map(p.files.map(f=>[f.key,f]))
 for(const item of p.wardrobeItems||[]){
  for(const f of item.piercingFiles||[])assets.set(f.key,f)
  for(const f of item.pieces||[])assets.set(f.key,f)
  if(item.charm)assets.set(item.charm.key,item.charm)
 }
 for(const f of assets.values()){
  const r=await fetch(asset(f));if(!r.ok)throw Error('Could not read '+f.name)
  files['assets/'+f.key]=new Uint8Array(await r.arrayBuffer())
 }
 download(new Blob([zipSync(files,{level:0})],{type:'application/zip'}),p.name+'-workflow.zip')
}
export function ExportDialog({p,open,job,onJob,notify,moves,library,assets}){
 const [busy,setBusy]=useState(false),[connected,status]=useState(null)
 useEffect(()=>{api('health').then(r=>status(r.blender)).catch(()=>status(false))},[])
 const base=p.source==='brandon',parts=exportParts(p),pending=['running','queued'].includes(job?.status)
 const cut=selectedHair(library,p),empty=!base&&!parts.length&&!cut
 const hairInfo=cut?{label:cut.label,tags:[...new Set([cut.family,cut.presentation,cut.length,...cut.types,...cut.tags])]}:undefined
 const hairName=cut?.label||(base?hairStyles.find(([id])=>id===p.hair)?.[1]:null)
 const beard=exportBeard(p)
 const {mustache,beardColor,sculpt}=faceSettings(p)
 const beardName=beardStyles.find(style=>style.id===beard)?.label
 const hairColor=hasGroom(p)?parseHairColor(p.hairColor):null
 const hairline=editedLine(p)?getHairline(p):null
 async function build(){
  onJob({status:'queued'})
  try{
   let next=await buildCharacter(p,{name:p.name,source:p.source,move:p.move,hair:p.hair,hairFit:p.hairFit,hairInfo,hairColor,hairline,beard,...faceSettings(p),shirt:p.shirt,parts})
   onJob(next)
   while(['queued','running'].includes(next.status)){
    await new Promise(r=>setTimeout(r,1100))
    next=await api('build/'+next.id);onJob(next)
   }
   notify(next.status==='done'?p.name+' saved to the exports folder.':'Blender export failed. Open Export for details.')
  }catch(e){onJob({status:'error',error:e.message})}
 }
 return <Modal title="Export character" open={open}>
  <div className="exportIntro"><Box/><span><strong>{p.name}</strong><small>{[base?'Brandon v48':'Custom assembly',hairName,beardName,base&&readable(moves.find(m=>m.id===p.move)?.name||'')].filter(Boolean).join(' · ')}<br/>{parts.length} visible imported parts</small></span></div>
  <div className="exportBlock"><h2>Blender scene</h2>
  {p.necklace?.enabled&&base&&<p>Curb chain{p.necklace.pendant?' and pendant':''} · Check clearance during movement in Blender.</p>}
  {piercingSummary(p)&&<p>{piercingSummary(p)} · Attached to the character</p>}
  {wristSummary(p)&&<p>{wristSummary(p)} · Fitted to the wrists</p>}
  {ringSummary(p)&&<p>{ringSummary(p)} · Fitted to the fingers</p>}
  {parts.filter(f=>f.hiddenLayers?.length).map(f=><small key={f.key}>{f.name} · {f.hiddenLayers[0]} hidden</small>)}
  {sculpt?.skinTone&&<div className="exportTone"><i style={{backgroundColor:sculpt.skinTone}}/>Skin tone · {skinName(sculpt.skinTone)} {sculpt.skinTone.toUpperCase()}</div>}
  {hairColor&&<div className="exportTone"><i style={{backgroundColor:hairColor}}/>Hair color · {colorName(hairColor)} {hairColor.toUpperCase()}</div>}
  {beardColor&&<div className="exportTone"><i style={{backgroundColor:beardColor}}/>Facial hair · {colorName(beardColor)} {beardColor.toUpperCase()}</div>}
  {beard&&beard!=='shaved'&&!mustache&&<p>Mustache off</p>}
  {hairline&&<p>Hairline (mm) · Height {hairline.height} · Left {hairline.left} · Right {hairline.right} · Peak {hairline.peak}</p>}
  <p>{base?'Save a new .blend with the selected hair, beard, shirt and action. Each full copy uses about 770 MB.':'Save a new .blend with your visible parts, transforms, lights and camera.'} Imported pieces remain separate and need rigging in Blender.</p>
  {cut&&<p>Includes editable hair curves. Check the hairline and shoulder clearance in Blender.</p>}
  {empty&&<p className="warning">{assets.hair?'Choose a library hairstyle or add':'Add'} a GLB or OBJ mesh to enable Blender export.</p>}
  {connected===false&&<p className="warning">Blender is unavailable. Check the local installation.</p>}
  {!supported(p)&&<p className="warning">Restore the saved head revision before exporting this character.</p>}
  <button className="primary full" onClick={build} disabled={!supported(p)||pending||!connected||empty}>{pending?<><LoaderCircle className="spin"/>{job.status==='queued'?'Queued…':'Building scene…'}</>:<><Box/>Save Blender copy</>}</button>
  {pending&&<small>You can close this panel while Blender works.</small>}
  {job?.status==='done'&&<div className="result"><strong><Check/>Saved Blender copy</strong><code>{job.path}</code><button className="textButton" onClick={async()=>{try{await navigator.clipboard.writeText(job.path);notify('Path copied.')}catch{notify('Select the path to copy it.')}}}><Copy/>Copy path</button></div>}
  {job?.status==='error'&&<p className="warning long">{job.error}</p>}</div>
  <div className="exportBlock"><h2>Workflow package</h2><p>Download the brief, settings, review notes, step prompts and uploaded files.{(assets.template||assets.hair)&&' Local templates and libraries stay in Forma.'}</p>
  <button className="outline full" disabled={busy} onClick={async()=>{setBusy(true);try{await saveArchive(p,hairInfo)}catch(e){notify(e.message)}finally{setBusy(false)}}}><FileArchive/>{busy?'Packing…':'Download ZIP'}</button></div>
 </Modal>
}
