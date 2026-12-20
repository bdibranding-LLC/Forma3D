import React,{lazy,Suspense,useMemo,useState,useEffect,useRef} from 'react'
import {Search,ChevronLeft,ChevronRight,X,Check,Focus,Tag,RotateCcw,Box,Images,Star} from 'lucide-react'
import {matchStyle,hairValue,selectedHair,families,types,lengths,presentations} from './hair'
import HairColor from './HairColor.jsx'
import HairFavorite,{useFavorites} from './HairFavorite.jsx'
import HairlineEditor,{HairlineButton} from './HairlineEditor'
import {hairlinePatch,getHairline} from './hairline'
const Scene=lazy(()=>import('./Scene'))
const perPage=36
const initial={presentation:'',type:'',q:'',length:'',family:'',shape:'',favorites:false}
function Select({name,options,value,set,all}){
 return <select value={value} aria-label={name} onChange={e=>set(e.target.value)}>
  {all&&<option value="">{all}</option>}{options.map(x=><option key={x}>{x}</option>)}
 </select>
}
function TagEditor({item,save,close}){
 const [draft,set]=useState({...item,tags:item.tags.join(', ')})
 const patch=(name,value)=>set(prev=>({...prev,[name]:value}))
 const toggle=x=>patch('types',draft.types.includes(x)?draft.types.filter(t=>t!==x):[...draft.types,x])
 const tags=[...new Set(draft.tags.split(',').map(t=>t.trim()).filter(Boolean))]
 const invalid=tags.length>18||tags.some(t=>t.length>44)
 function submit(e){
  e.preventDefault()
  if(invalid||!draft.types.length)return
  const {family,presentation,length,types}=draft
  save(item.root,{family,presentation,length,types,tags})
 }
 return <form className="cutEditor" onSubmit={submit}>
  <div className="row"><h2>Edit tags</h2><button className="icon" type="button" onClick={close} aria-label="Cancel tag edits"><X/></button></div>
  <p>{item.label} · Tag changes apply to this style across all your characters.</p>
  <div className="editGroups">
   {[['presentation','Category',presentations],['length','Length',lengths],['family','Family',families]].map(([key,label,options])=>
    <label className="field" key={key}>{label}<Select name={'Edit '+label} value={draft[key]} options={options} set={v=>patch(key,v)}/></label>)}
  </div>
  <div><strong>Type and texture</strong><div className="tagChoices">{types.map(x=><button type="button" key={x} aria-pressed={draft.types.includes(x)} onClick={()=>toggle(x)}>{x}</button>)}</div>
  {!draft.types.length&&<small className="warning">Choose at least one type.</small>}</div>
  <label className="field">Shape and custom tags<input placeholder="Add tags separated by commas" value={draft.tags} maxLength={800} onChange={e=>patch('tags',e.target.value)}/><small>{invalid?'Use up to 18 tags, each 44 characters or fewer.':'Separate tags with commas. Search for them or use the Shape filter.'}</small></label>
  <div className="row"><button type="button" className="textButton" onClick={()=>set({...item.base,tags:item.base.tags.join(', ')})}><RotateCcw/>Restore Forma3D tags</button>
  <button className="primary" disabled={invalid||!draft.types.length}>Save tags</button></div>
 </form>
}

function CutPreview({item,p,edit,color,setColor,adjust}){
 const [reset,bump]=useState(0),[error,report]=useState(''),[photos,show]=useState(false)
 const [angle,choose]=useState(1)
 const project=useMemo(()=>({...p,hair:hairValue(item,p.source),hairColor:color,active:null}),[p,item,color])
 return <div className="cutPreview">
  <div className="liveGroom">
   {photos?<div className="groomPlate"><img src={'/hair/portraits/'+item.root+'.jpg'} style={{transform:'translateX('+(-100*angle/3)+'%)'}} alt={item.label+' on Brandon, original color'}/></div>:
    <Suspense fallback={<div>Opening preview…</div>}><Scene project={project} view={p.source==='brandon'?'Portrait':'Fit'} zoom={100} wire={false} resetKey={reset} onIssue={report}/></Suspense>}
   <div className="cutViewSwitch float">
    <button aria-pressed={!photos} onClick={()=>show(false)}><Box/>3D</button>
    <button aria-pressed={photos} onClick={()=>show(true)}><Images/>Reference</button>
   </div>
   {!photos&&<button className="float icon cutRecenter" onClick={()=>bump(n=>n+1)} title="Recenter preview" aria-label="Recenter hairstyle"><Focus/></button>}
   {!photos&&error&&<div role="alert" className="problem">{error}</div>}
   {photos?<div className="refAngles float">{['Front','Three-quarter','Profile'].map((name,i)=><button key={name} aria-pressed={angle===i} onClick={()=>choose(i)}>{name}</button>)}</div>:
    <span className="cutHint">Drag to rotate · Scroll to zoom</span>}
  </div>
  <div className="cutInfo">
   <div className="row cutSheet"><h2>{item.label}</h2><HairlineButton compact p={project} onClick={adjust}/><button onClick={edit} className="textButton"><Tag/>Edit tags</button></div>
   <div className="cutTags">{[...new Set([item.presentation,item.length,...item.types,...item.tags])].map(t=><span key={t}>{t}</span>)}</div>
   <small>{item.strands.toLocaleString()} strands{item.approx?' · Some widths estimated':''}{item.incomplete?' · Hair pieces only':''}{item.unverified?' · Check attachment':''}</small>
  </div>
  <HairColor value={color} onChange={next=>{show(false);setColor(next)}}/>
 </div>
}
export default function HairLibrary({p,library,open,update,modeTo,tagHair}){
 const dialog=useRef(null),grid=useRef(null)
 const active=selectedHair(library,p)
 const [color,setColor]=useState(p.hairColor||null)
 const [adjusting,adjust]=useState(false),[lines,setLines]=useState(p.hairlines)
 const preview=useMemo(()=>({...p,hairlines:lines}),[p,lines])
 const [root,select]=useState(active?.root||library[0].root)
 const [filters,filter]=useState(initial),[page,go]=useState(0),[editing,edit]=useState(false)
 const {keys,temporary}=useFavorites()
 const favorites=useMemo(()=>new Set(keys),[keys])
 const matches=useMemo(()=>library.filter(s=>(!filters.favorites||favorites.has(s.root))&&matchStyle(s,filters)),[library,filters,favorites])
 const shapes=useMemo(()=>Array.from(new Set(library.flatMap(x=>x.tags))).sort(),[library])
 const pages=Math.max(1,Math.ceil(matches.length/perPage))
 const current=Math.min(page,pages-1),rows=matches.slice(current*perPage,(current+1)*perPage)
 const filtered=Object.values(filters).some(Boolean)
 const item=matches.find(s=>s.root===root)||rows[0]||library.find(s=>s.root===root)||library[0]
 const draft={...preview,hair:hairValue(item,p.source),hairColor:color,active:null}
 useEffect(()=>{const d=dialog.current;d.showModal();return()=>d.close()},[])
 useEffect(()=>{if(grid.current)grid.current.scrollTop=0},[current,filters])
 function close(){open(null)}
 function apply(){
  update({hair:draft.hair,hairColor:color,active:null,...hairlinePatch({...p,hair:draft.hair},getHairline(draft))})
  modeTo('3D model');close();window.scrollTo(0,0)
 }
 function set(k,v){filter({...filters,[k]:v});go(0)}
 function clear(){filter(initial);go(0)}
 function save(key,value){
  tagHair(key,JSON.stringify(value)===JSON.stringify(item.base)?null:value)
  select(key);edit(false);clear()
 }
 return <><dialog className="cutDialog" ref={dialog} aria-label="GTA6 hairstyles" onCancel={e=>{e.preventDefault();if(editing)edit(false);else close()}}
  onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();if(editing)edit(false);else close()}}}>
  <div className="cutFrame">
   <div className="cutTitle"><h1>GTA6 hairstyles</h1><span>{library.length} styles</span><div className="spacer"/><button className="icon" onClick={close} aria-label="Close hairstyle library"><X/></button></div>
   <div className={'cutBody'+(editing?' editing':'')}>
    {adjusting?<div/>:<CutPreview p={preview} item={item} edit={()=>edit(true)} color={color} setColor={setColor} adjust={()=>adjust(true)}/>}
    {editing?<TagEditor item={item} save={save} close={()=>edit(false)}/>:
    <div className="cutBrowser">
     <div className="cutFilters">
      <label className="cutSearch"><Search/><input type="search" aria-label="Search hairstyles" placeholder="Search styles and tags" value={filters.q} onChange={e=>set('q',e.target.value)}/></label>
      <div className="cutSegment" aria-label="Style category">{['',...presentations].map(cat=><button key={cat} aria-pressed={cat===filters.presentation} onClick={()=>set('presentation',cat)}>{cat||'All'}</button>)}</div>
      <div className="cutSelects">
       {[['length','Length',lengths,'All lengths'],['type','Type',types,'All types'],['family','Family',families,'All families'],['shape','Shape',shapes,'Shape & tags']].map(([k,title,options,all])=>
        <Select key={k} name={title} value={filters[k]} options={options} all={all} set={v=>set(k,v)}/>)}
      </div>
     </div>
     <div className="cutPager">
      <button className="favoritesOnly" aria-label="Favorites only" title="Only show favorites in this library" aria-pressed={filters.favorites} onClick={()=>set('favorites',!filters.favorites)}>
       <Star aria-hidden="true" fill={filters.favorites?'currentColor':'none'}/><span>Favorites</span>
      </button>
      <span aria-live="polite">{matches.length} {matches.length===1?'style':'styles'}</span>
      {filtered&&<button className="textButton" onClick={clear}>Clear filters</button>}<div className="spacer"/>
      <button className="icon" aria-label="Previous styles" disabled={!current} onClick={()=>go(current-1)}><ChevronLeft/></button>
      <span>{current+1} / {pages}</span>
      <button className="icon" aria-label="Next styles" disabled={current>=pages-1} onClick={()=>go(current+1)}><ChevronRight/></button>
     </div>
     <div className="cutGrid" ref={grid}>
      {rows.map(s=><div className="cutTile" key={s.root}>
       <button className="cutCard" aria-label={s.label} aria-pressed={item.root===s.root} onClick={()=>select(s.root)}>
        <span className="cutImage"><img loading="lazy" src={'/hair/portraits/'+s.root+'.jpg'} alt=""/>{item.root===s.root&&<i><Check/></i>}</span>
        <span className="cutName">{s.label}</span><small>{s.length} · {s.types[0]}</small>
       </button>
       <HairFavorite compact id={s.root} label={s.label} saved={favorites.has(s.root)}/>
      </div>)}
      {!rows.length&&<div className="cutNone"><Search/><h2>{filters.favorites?'No matching favorites':'No matching styles'}</h2><p>{filters.favorites?'Star a style to add it to Quick picks, or clear the filters.':'Try a different combination of tags.'}</p><button className="outline" onClick={clear}>Show all styles</button></div>}
     </div>
    </div>}
   </div>
   <div className="cutActions"><span>{editing?'Editing tags for ':''}<b>{item.label}</b>{!editing&&' · '+p.name}</span>
    {!editing&&matches.length>0&&<HairFavorite id={item.root} label={item.label} saved={favorites.has(item.root)}/>}
    {temporary&&<small className="warning" role="status">Favorites only last until reload.</small>}
    <div className="spacer"/>
    <button className="subtle" onClick={()=>editing?edit(false):close()}>Cancel</button>
    {!editing&&<button className="primary" disabled={!matches.length} onClick={apply}><Check/>Apply style</button>}
   </div>
  </div>
 </dialog>
 {adjusting&&<HairlineEditor p={draft} label={item.label} onCancel={()=>adjust(false)} onApply={line=>{
  setLines(hairlinePatch(draft,line).hairlines);adjust(false)
 }}/>}</>
}
