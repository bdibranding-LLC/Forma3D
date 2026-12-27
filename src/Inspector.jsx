import {PresetBar,attempt} from './Presets.jsx'
import {hairFrom,applyHair} from './assetPack.js'
import React,{useRef,useState} from 'react'
import {ArrowUpRight,Check,ChevronRight,CirclePlay,Copy,Eye,EyeOff,FileImage,RotateCcw,Upload,Box,Film,Undo2} from 'lucide-react'
import {steps,hairStyles,chapter,clock,isMesh,isPhoto,promptFor,isFootwear,isFittedShoe,shoeOffset,
 garmentSlot,isFittedGarment,garmentOffset,setPart} from './model'
import {asset,readable} from './storage'
import {defaultFit,selectedHair,styleName} from './hair'
import HairColor from './HairColor.jsx'
import PaintTool from './PaintTool.jsx'
import OutfitColors,{resetOutfitColors} from './OutfitColors.jsx'
import HairFavorite,{useFavorites} from './HairFavorite.jsx'
import {quickPicks} from './hairFavorites.js'
import {hiddenTop} from './wardrobe.js'
import BeardStyles from './BeardStyles.jsx'
import HeadSculpt from './HeadSculpt.jsx'
import {lipSettings,sculptFor} from './sculpt.js'
import {beardStyle} from './beardStyles.js'
import {hasGroom} from './hairColor'
import {HairlineButton} from './HairlineEditor'
import {editedLine} from './hairline'
import {Scissors,Layers} from 'lucide-react'
import {LockKeyhole} from 'lucide-react'

import {translator} from './locale.js'
import {usePreferences} from './preferences.jsx'
import GenerateModel from './GenerateModel.jsx'
import LocalBody from './LocalBody.jsx'
import TransformInput from './TransformInput.jsx'
import CleanupReport from './CleanupReport.jsx'
import {importKind,reducible} from './importCleanup.js'
import ReduceDetail from './ReduceDetail.jsx'
import RigWalk from './RigWalk.jsx'
import ScanMotion from './ScanMotion.jsx'
import ArmEditor from './ArmEditor.jsx'
import {scanFile} from './scanPerformance.js'
import {modelFiles} from './modelFormats.js'
const AutoRig=React.lazy(()=>import('./AutoRig.jsx'))

export function ImportButton({label,accept,kind,add,loading}){
 const t=translator(usePreferences().language)
 const file=useRef()
 return <><button className="outline full" disabled={loading} onClick={()=>file.current.click()}><Upload/>{t(loading?'Adding files…':label)}</button><input hidden type="file" accept={accept} ref={file} multiple onChange={e=>{add([...e.target.files],kind);e.target.value=''}}/></>
}
export function FileList({p,update,files,focus}){
 const t=translator(usePreferences().language)
 function toggle(f){
  const patch=hiddenTop(f)?{enabled:true,hiddenLayers:undefined}:{enabled:!f.enabled}
  update({files:setPart(p,{...f,...patch})})
 }
 return <div className="fileList">{files.map(f=>['Pendant','Piercing'].includes(f.kind)?<div className="fileRow" key={f.key}>
  <span className="fileTitle"><Box/><span>{f.name}<small>{t(f.kind)} · {t('Edit in Wardrobe')}</small></span></span>
 </div>:<div key={f.key} className={'fileRow'+(p.active===f.key?' activeFile':'')}>
  <button className="fileTitle" onClick={()=>{if(isMesh(f)&&!f.enabled)toggle(f);focus(f)}} title={f.name}>
   {isPhoto(f)?<img src={asset(f)} alt=""/>:isMesh(f)?<Box/>:<Film/>}<span>{f.name}<small>{t(f.kind)} · {(f.size/1048576).toFixed(1)} MB{f.hiddenLayers?.length?' · '+t('Hidden')+' '+f.hiddenLayers.map(layer=>t(layer)).join(', '):''}</small></span>
  </button>{isMesh(f)&&<button className="icon" title={t(f.enabled&&!hiddenTop(f)?'Exclude from model and export':'Include in model and export')} aria-label={t(f.enabled&&!hiddenTop(f)?'Hide {name}':'Show {name}',{name:f.name})} onClick={()=>toggle(f)}>{f.enabled&&!hiddenTop(f)?<Eye/>:<EyeOff/>}</button>}
 </div>)}</div>
}
const partLabel=kind=>kind==='Top'?'Top (shirt)':kind==='Trousers'?'Trousers (pants)':kind
export function Transform({p,update,file,hair=false,title,reviewImport,loading}){
 const {language}=usePreferences(),t=translator(language)
 const [reducing,reduce]=useState(false)
 const shoes=!hair&&isFootwear(p,file)
 const slot=hair?null:garmentSlot(p,file)
 const fitted=shoes?isFittedShoe(p,file):Boolean(slot&&isFittedGarment(p,file))
 const settings=fitted?(shoes?shoeOffset(file):garmentOffset(file)):file
 const original=slot==='top'?'shirt':'pants'
 function edit(patch){update({files:setPart(p,{...file,...patch})})}
 function apply(patch){
  if(hair)update({hairFit:{...file,...patch}})
  else if(fitted)edit({[shoes?'shoeFit':'garmentFit']:{...settings,...patch}})
  else edit(patch)
 }
 function change(prop,value){apply({[prop]:value})}
 const report=file.cleanup&&<CleanupReport value={file.cleanup}/>
 return <div className="transform"><div className="row"><strong>{t(title||(hair?'Fit hairstyle':shoes||slot?partLabel(file.kind):'Fit part'))}</strong><button className="textButton" onClick={()=>apply(defaultFit)}>{t('Reset')}</button></div>
 {shoes&&<div className="checkList"><label><input type="checkbox" checked={fitted} onChange={e=>edit({fitFeet:e.target.checked})}/>{t('Fit to feet')}</label>
 <small>{t(fitted?'Adjust both shoes from their fitted positions. Hide this pair to restore the original shoes.':'Free placement keeps the original shoes visible.')}</small></div>}
 {slot&&<div className="checkList">
  <label><input type="checkbox" checked={fitted} onChange={e=>edit({fitBody:e.target.checked})}/>{t('Fit to body')}</label>
  <small>{t(fitted?'Fine-tune the fit below. Hide this file to restore the original '+original+'.':'Free placement keeps the original '+original+' visible.')}</small>
 </div>}
 {['position','rotation'].map(name=>{
  const label=t(name==='position'?(fitted?'Offset (m)':'Position (m)'):'Rotation (°)')
  return <div key={name}><small>{label}</small><div className="vector">{settings[name].map((n,i)=>
   <label key={i}>{'XYZ'[i]}<TransformInput aria-label={label+' '+'XYZ'[i]} step={name==='position'?(fitted?.001:.01):fitted?1:5}
    value={n} change={next=>change(name,settings[name].map((v,j)=>j===i?next:v))}/></label>)}</div></div>
 })}
 <label className="row">{t('Scale')}<TransformInput className="shortInput" step={fitted?.01:.05} min={.00001} max={10000} value={settings.scale} change={next=>change('scale',next)}/></label>
 {report}
 {reviewImport&&importKind(file)&&<button className="outline full" disabled={loading} onClick={()=>reviewImport(file)}>
  {translator(language)('Clean up model')}</button>}
 {reviewImport&&!hair&&!fitted&&reducible(file)&&<button className="outline full" disabled={loading} onClick={()=>reduce(true)}>
  {translator(language)('Reduce detail')}</button>}
 {reducing&&<ReduceDetail file={file} update={update} close={()=>reduce(false)}/>}
 </div>
}
function Hair({p,update,modeTo,mode,library,catalogError,open,assets}){
 const t=translator(usePreferences().language)
 const base=p.source==='brandon',current=selectedHair(library,p)
 const {keys,temporary}=useFavorites()
 const {favorites,defaults}=quickPicks(library,p.source,keys)
 const [expanded,expand]=useState(false)
 const preset=base&&hairStyles.find(([id])=>id===p.hair)
 const label=preset?t(preset[1]):current&&styleName(t,current)
 const currentKey=current?.root||(preset&&library.length?'preset:'+p.hair:null)
 function pick(hair){
  update({hair,active:null})
  if(mode!=='3D model')modeTo(typeof hair==='string'||beardStyle(p)!=='full'||p.mustache===false||p.beardColor||p.sculpt||p.pose||p.lighting||hair&&(p.hairColor||editedLine({...p,hair}))?'3D model':'Portrait')
 }
 function tile({hair,key,style,...item},saved){
  const catalog=typeof hair==='string',named=style&&styleName(t,style),label=item.preset?t(item.label):named||item.label,alias=item.preset&&named
  return <div className="pickTile" key={key}>
   <button aria-label={label} title={alias?label+' · '+alias:label} aria-pressed={hair===p.hair} onClick={()=>pick(hair)}>
    <div className={'thumb'+(catalog?' pickPortrait':'')}>
     <img loading="lazy" src={catalog?'/hair/portraits/'+hair+'.jpg':'/portraits/'+hair+'-37.png'} alt=""/>
     {p.hair===hair&&<i><Check size={13} strokeWidth={3}/></i>}
    </div>{label}
   </button>
   {saved&&<HairFavorite compact id={key} label={label} saved/>}
  </div>
 }
 return <div className="hair">
  {base&&<HairColor skin value={p.sculpt?.skinTone} onChange={skinTone=>{update({sculpt:{...sculptFor(p),skinTone},active:null});modeTo('3D model')}}/>}
  {assets.hair&&<button className="browseCuts" disabled={!library.length} onClick={()=>open('hair')}><Scissors/><span>{t('GTA6 hairstyles')}<small>{t(catalogError?'Library unavailable · reload Forma3D':library.length?'{count} styles · Browse library':'Loading styles…',{count:library.length})}</small></span><ChevronRight/></button>}
  {currentKey&&<div className="currentCut"><span><strong>{label}</strong>{current&&!preset&&<small>{[current.presentation,current.length,...current.types].map(x=>t(x)).join(' · ')}</small>}</span>
   <HairFavorite id={currentKey} label={label} saved={keys.includes(currentKey)}/>
   {!base&&<button className="textButton" onClick={()=>update({hair:0,hairFit:null})}>{t('Remove')}</button>}</div>}
  {temporary&&<small role="status" className="warning">{t('Browser storage is unavailable. Favorites will last until you reload.')}</small>}
  {hasGroom(p)&&<HairColor value={p.hairColor} onChange={hairColor=>{update({hairColor,active:null});modeTo('3D model')}}/>}
  {assets.hair&&<HairlineButton p={p} onClick={()=>open(hasGroom(p)?'hairline':'hair')} disabled={!hasGroom(p)&&!library.length}/>}
  {!base&&current&&<><Transform p={p} update={patch=>{update(patch);modeTo('3D model')}} hair file={p.hairFit||defaultFit}/><small>{t('Adjust placement to match your head mesh. Check the fit from each side before export.')}</small></>}
  {(base||favorites.length>0)&&<section className="quickPicks" aria-label={t('Quick picks')}>
   <div className="row"><strong>{t('Quick picks')}</strong>
    {favorites.length>6&&<button className="textButton" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{t(expanded?'Show fewer':'All {count} favorites',{count:favorites.length})}</button>}
   </div>
   <div className="hairGrid">
    {(expanded?favorites:favorites.slice(0,6)).map(s=>tile(s,true))}
    {defaults.map(s=>tile(s,false))}
   </div>
  </section>}
  {base&&<BeardStyles p={p} update={update} modeTo={modeTo}/>}
  <PresetBar kind="hair" label={t('Hair presets')} current={attempt(()=>hairFrom(p))}
   apply={data=>{update(applyHair(p,data,library.map(s=>s.root)));modeTo('3D model')}}/>
 </div>
}

function Direction({p,notify}){
 const t=translator(usePreferences().language)
 const [show,toggle]=useState(false)
 return <div className="direction"><button className="linkRow" onClick={()=>toggle(!show)} aria-expanded={show}>{t('Step prompt')}<ChevronRight className={show?'turned':''}/></button>
 {show&&<><p>{promptFor(p)}</p><button className="subtle full" onClick={async()=>{try{await navigator.clipboard.writeText(promptFor(p));notify(t('Prompt copied.'))}catch{notify(t('Select the prompt text to copy it.'))}}}><Copy/>{t('Copy prompt')}</button></>}
 </div>
}
const kinds=[['Body sheet','Head sheet','Reference'],['Meshy','Tripo','Other head'],['Hair','Groom reference','Texture'],['Body','Top','Trousers','Footwear','Left arm','Right arm','Accessory','Other part'],['Cloth','Prop','Collision reference'],['Motion reference'],['Lighting reference','Environment'],['Review capture']]
function StageTools(props){
 const {language,localOnly}=usePreferences()
 const t=translator(language)
 const {p,update,modeTo,moves,assets}=props,i=p.stage,brandon=p.source==='brandon'
 const [kind,setKind]=useState(i===3&&kinds[i].includes(p.partLabel)?p.partLabel:kinds[i][0])
 const files=p.files.filter(f=>f.stage===i),selected=files.find(f=>f.key===p.active&&isMesh(f))
 const scan=!brandon&&[3,4,5].includes(i)&&scanFile(p)
 if(i===2&&brandon)return <Hair {...props}/>
 const accept=i===0?'.jpg,.jpeg,.webp,.png':i===5?'.mp4,.webm':i===7?'.webm,.mp4,.jpg,.png,.jpeg,.webp':i===1?modelFiles:modelFiles+',.png,.jpg,.jpeg,.webp'
 const mesh=accept.includes('.glb')
 return <div className="stageTools">
 {scan&&<ScanMotion key={scan.key} file={scan} {...{update,modeTo}} mode={props.mode} loading={props.loading}/>}
 {!scan&&[3,4,5].includes(i)&&<ArmEditor {...props}/>}
 {i===3&&<LocalBody {...props}/>}
 {!brandon&&[1,2].includes(i)&&<LocalBody {...props} initialSection={i===1?'head':'hair'}/>}
 {!brandon&&[3,4,5].includes(i)&&<RigWalk {...props}/>}
 {!brandon&&[3,4].includes(i)&&<React.Suspense fallback={null}><AutoRig {...props}/></React.Suspense>}
 {[1,3].includes(i)&&<GenerateModel {...props}/>}
 {i===1&&brandon&&<button className="sourceLock" onClick={()=>props.compare()}><LockKeyhole/><span><strong>{t('Original Meshy')}</strong><small>{t('Locked reference · Compare in 3D')}</small></span><ChevronRight/></button>}
 {i===1&&brandon&&<HeadSculpt p={p} update={update} modeTo={modeTo} hideBeard={props.hideBeard} setHideBeard={props.setHideBeard}/>}
 {i===2&&assets.hair&&<Hair {...props}/>}
 {i===0&&<label className="field">{t('Character brief')}<textarea rows={3} placeholder={t('Describe the silhouette, face and clothing…')} value={p.brief} onChange={e=>update({brief:e.target.value})}/></label>}
 {i===3&&<><button className="outline full wardrobeLaunch" onClick={props.wardrobe}><Layers/>{t('Open wardrobe')}<ChevronRight/></button>
 <OutfitColors files={files} update={update} modeTo={modeTo}/></>}
 {i===3&&brandon&&!files.some(f=>f.enabled&&!hiddenTop(f)&&f.kind==='Top'&&isFittedGarment(p,f))&&<div><div className="row"><strong>{t('Shirt color')}</strong><button className="textButton" onClick={()=>update({shirt:null})}>{t('Original')}</button></div>
 <div className="swatches">{['#21505a','#272735','#80433f','#546c48','#ccc2ad'].map(c=><button key={c} aria-label={t('Shirt')+' '+c} aria-pressed={(p.shirt||'#21505a')===c} style={{background:c}} onClick={()=>{update({shirt:c});modeTo('3D model')}}/>)}<input type="color" aria-label={t('Custom shirt color')} value={p.shirt||'#21505a'} onChange={e=>{update({shirt:e.target.value});modeTo('3D model')}}/></div><small>{t('Color changes appear in 3D and Blender.')}</small></div>}
 {i===5&&brandon&&moves.length>0&&<label className="field">{t('Blender action')}<select aria-label={t('Blender action')} value={p.move} onChange={e=>{update({move:+e.target.value,active:null});modeTo('Motion')}}>{moves.map(m=><option key={m.id} value={m.id}>{m.id}. {readable(m.name)}</option>)}</select><small>30 fps · {moves.find(m=>m.id===p.move)?.frames} {t('frames. The rig preview shows joint motion.')}{assets.reel&&' '+t('The studio reel is a separate recording.')}</small></label>}
 {kinds[i].length>1&&<label className="field">{t(i===1?'Head source':'Part or reference')}<select value={kind} onChange={e=>{setKind(e.target.value);if(i===3)update({partLabel:e.target.value})}}>{kinds[i].map(k=><option key={k} value={k}>{t(partLabel(k))}</option>)}</select></label>}
 <div><ImportButton {...props} label={i===0?t('Add concept images'):i===5?t('Add motion video'):i===1?t('Import head mesh'):i===7?t('Add review capture'):t('Import files')} accept={accept} kind={kind}/>
 <small>{mesh?t('GLB, OBJ, VRM or USD')+(i===1?'':' · '+t('images for reference')):t(i===5?'MP4 or WebM':i===7?'Images or video':'PNG, JPEG or WebP')}</small></div>
 {i===5&&<small>{translator(language)('Videos added here are references. To capture motion, add a rigged character in Scene mode and create a video take. Set up tracking in Settings → Assets.')}</small>}
 {files.length>0&&<FileList {...props} files={files}/>}
 {selected&&<Transform {...props} file={selected}/>}
 {selected&&<PaintTool file={selected} update={update}/>}
 {!localOnly&&i===1&&<div className="external"><a target="_blank" rel="noreferrer" href="https://fal.ai/models/meshy/v7.5/image-to-3d">Meshy <ArrowUpRight/></a><a target="_blank" rel="noreferrer" href="https://fal.ai/tripo-h3.5">Tripo <ArrowUpRight/></a></div>}
 {!localOnly&&i===4&&<a className="external" href="https://dev.epicgames.com/documentation/metahuman/from-mesh" target="_blank" rel="noreferrer">{t('Mesh to MetaHuman guide')}<ArrowUpRight/></a>}
 {i===7&&<Budget {...props}/>}
 <Direction {...props}/>
 <div className="checkList"><strong>{t('Review checklist')}</strong>{steps[i].tasks.map((task,k)=><label key={task}><input type="checkbox" checked={!!p.tasks[i+'-'+k]} onChange={e=>update({tasks:{...p.tasks,[i+'-'+k]:e.target.checked}})}/>{t(task)}</label>)}</div>
 </div>
}

export function Budget({p,update}){
 const t=translator(usePreferences().language)
 const total=Object.values(p.costs).reduce((n,v)=>n+(Number(v)||0),0)
 return <div className="budget"><div className="row"><strong>{t('Project cost')}</strong><strong className={+p.budget>0&&total>+p.budget?'warning':''}>${total.toFixed(2)}</strong></div>
 {['Budget','Generation','Agent time','Other'].map(key=><label key={key} className="row">{t(key)} ($)<input className="shortInput" placeholder="0.00" type="number" min="0" step=".01" value={key==='Budget'?p.budget:p.costs[key]||''} onChange={e=>{const v=e.target.value;if(+v>=0)update(key==='Budget'?{budget:v}:{costs:{...p.costs,[key]:v}})}}/></label>)}
 {p.budget&&<small>{t(total>+p.budget?'Over budget by $':'Remaining $')}{Math.abs(+p.budget-total).toFixed(2)}</small>}</div>
}
export default function Inspector(props){
 const {language,localOnly}=usePreferences()
 const t=translator(language)
 const {p,update,complete,notify}=props,i=p.stage,s=steps[i],done=p.done.includes(i)
 const [before,setBefore]=useState(null)
 function resetStage(){
  if(i===1&&p.source==='brandon')props.modeTo('3D model')
  if(before){
   update(old=>before.files?{...before,files:resetOutfitColors(old.files,before.files)}:before)
   setBefore(null);return
  }
  const patch={notes:{...p.notes,[i]:''},tasks:Object.fromEntries(Object.entries(p.tasks).filter(([k])=>!k.startsWith(i+'-')))}
  if(i===1&&p.source==='brandon')Object.assign(patch,lipSettings('matched'),{sculpt:sculptFor({sculpt:{skinTone:p.sculpt?.skinTone,mustacheThickness:p.sculpt?.mustacheThickness}})})
  if(i===2){
   Object.assign(patch,{hair:p.source==='brandon'?2:0,hairFit:null,hairColor:null,hairlines:{}})
   if(p.source==='brandon')Object.assign(patch,{beard:'full',mustache:true,beardColor:null,sculpt:{...sculptFor(p),skinTone:null,mustacheThickness:sculptFor().mustacheThickness}})
  }
  if(i===3){
   patch.shirt=null
   if(p.files.some(f=>f.stage===3&&f.outfitColors))patch.files=resetOutfitColors(p.files)
  }
  if(i===5)patch.move=2
  setBefore(Object.fromEntries(Object.keys(patch).map(k=>[k,p[k]])));update(patch);notify(t('Step settings reset. Use Undo to restore them.'))
 }
 return <aside className="inspector">
  <div className="scroll">
   <div className="row"><h1>{t(s.title)}</h1><button className="icon reset" aria-label={t(before?'Undo reset':'Reset step settings')} title={t(before?'Undo reset':'Reset step settings')} onClick={resetStage}>{before?<Undo2/>:<RotateCcw/>}</button></div>
   <p className="hint">{t(i===2&&p.source==='import'?'Fit separate hair meshes or add a reference for the groom.':
    i===5&&p.files.some(f=>f.walkCycle&&f.enabled)?(translator(language)('Drag to rotate. Scrub the timeline to inspect each step.')):
    i===5&&(p.source==='import'||!props.assets.moves)?'Add a video to review motion and timing.':
    i===1&&p.source==='brandon'?'Adjust Brandon’s features in 3D.':
    i===3&&p.source==='brandon'?'Choose the clothing type before importing. Forma3D automatically fits shirts, pants and shoes to Brandon.':s.hint)}</p>
   <StageTools {...props}/>
   <div className="notes"><label className="field">{t('Review notes')}<textarea rows={3} value={p.notes[i]||''} onChange={e=>update({notes:{...p.notes,[i]:e.target.value}})} placeholder={t('Add a note…')}/></label></div>
   {!localOnly&&<a className="watch" href={chapter(s.time)} target="_blank" rel="noreferrer"><CirclePlay/>{t('Watch this step')}<span>{clock(s.time)}</span></a>}
   {!localOnly&&i===5&&<a className="watch" href={chapter(1311)} target="_blank" rel="noreferrer"><CirclePlay/>{t('Video to motion')}<span>21:51</span></a>}
  </div>
  <div className="action"><button className={done?'outline full':'primary full'} onClick={complete}>{done?<Undo2/>:<Check/>}{t(done?'Reopen step':'Complete step')}</button></div>
 </aside>
}
