import React,{useRef,useState} from 'react'
import {ChevronRight,Check,Upload,RotateCcw,Pipette,Focus,Move} from 'lucide-react'
import {dimensions,necklaceDefaults,surfaces} from './wardrobe'

export const metals=[['Gold','#e6b660'],['Silver','#e4e6eb'],['Rose gold','#da9884'],['Gunmetal','#565868'],['Bronze','#bd804a']]
export const stones=[['Onyx','#181822'],['Jade','#25846d'],['Sapphire','#274997'],['Garnet','#9e243c'],['Pearl','#fff6e0']]
const labels={skin:'Skin',jacket:'Outer layer',shirt:'Shirt'}

export function PendantHandle({handle,n,preview,commit}){
 const origin=useRef(null)
 function adjust(key,value){
  const [low,high,step]=dimensions[key]
  return Math.max(low,Math.min(high,Math.round(value/step)*step))
 }
 function motion(e){
  const start=origin.current
  if(!start||e.pointerId!==start.id)return
  const {x,y,px,length,position}=start
  const patch={position:adjust('position',position+(e.clientX-x)/px),
   length:adjust('length',length+(e.clientY-y)/(px*5))}
  if(e.type==='pointerup'){
   origin.current=null;preview(null)
   if(patch.position!==position||patch.length!==length)commit(patch)
  }else preview(patch)
 }
 function cancel(){if(origin.current){origin.current=null;preview(null)}}
 return <button ref={handle} className="pendantHandle" aria-label="Move pendant"
  title="Drag sideways to position the pendant or vertically to adjust length. Arrow keys also work."
  onPointerDown={e=>{
   if(e.button!==0||origin.current)return
   origin.current={id:e.pointerId,x:e.clientX,y:e.clientY,px:Math.max(.1,Number(e.currentTarget.dataset.px)||1),length:n.length,position:n.position}
   e.currentTarget.setPointerCapture(e.pointerId)
  }} onPointerMove={motion} onPointerUp={motion} onLostPointerCapture={cancel} onPointerCancel={cancel}
  onKeyDown={e=>{
   if(e.key==='Escape'){cancel();return}
   if(!['ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.key))return
   e.preventDefault()
   const key=['ArrowUp','ArrowDown'].includes(e.key)?'length':'position'
   const dir=['ArrowUp','ArrowLeft'].includes(e.key)?-1:1
   commit({[key]:adjust(key,n[key]+dir*dimensions[key][2])})
  }}><Move/></button>
}
export function Slider({name,title,unit='mm',n,change,limits=dimensions[name]}){
 const [min,max,step]=limits
 const [draft,type]=useState(null)
 const value=n[name]
 function finish(e){
  const entered=e.target.valueAsNumber
  const next=Math.min(max,Math.max(min,entered))
  if(Number.isFinite(next)&&next!==value)change({[name]:next})
  type(null)
 }
 return <div className="chainSlider">
  <label htmlFor={'n-'+name}>{title}</label>
  <input type="range" id={'n-'+name} {...{min,max,step}} value={value}
   aria-valuetext={value+' '+unit} onChange={e=>change({[name]:e.target.valueAsNumber})}/>
  <div><input type="number" aria-label={title+' value'} value={draft??value} {...{min,max,step}}
   onChange={e=>type(e.target.value)} onBlur={finish} onFocus={e=>e.target.select()}
   onKeyDown={e=>{if(e.key==='Enter')e.target.blur()
    if(e.key==='Escape'){type(null);e.preventDefault();e.stopPropagation()}}}/>{unit}</div>
 </div>
}

export function Palette({title,palette,field,n,change}){
 const active=palette.find(([,hex])=>hex===n[field])
 return <div>
  <div className="row"><strong>{title}</strong><span className="muted">{active?.[0]||n[field]}</span></div>
  <div className="chainPalette">{palette.map(([label,color])=>
    <button key={color} title={label} aria-label={title+' · '+label} aria-pressed={color===n[field]}
     style={{backgroundColor:color}} onClick={()=>change({[field]:color})}>{color===n[field]&&<Check/>}</button>)}
   <label title={'Custom '+title} className={'chainCustom'+(!active?' picked':'')} style={{backgroundColor:active?'':n[field]}}>
    <Pipette/><input type="color" value={n[field]} aria-label={'Custom '+title} onChange={e=>change({[field]:e.target.value})}/>
   </label>
  </div>
 </div>
}

export default function NecklaceEditor({p,n,change,tab,select,importCharm,busy,focus}){
 const input=useRef()
 const available=surfaces(p)
 const imported=p.files.filter(f=>f.kind==='Pendant')
 const custom=n.shape==='import'
 const slider=(name,title,unit)=><Slider {...{n,change,name,title,unit}}/>
 return <>
  <div className="row">
   <h1>{tab==='Pendant'?'Pendant':'Curb chain'}</h1>
   <div className="row">
    <button className="icon" title="Frame chest" aria-label="Frame chest" onClick={focus}><Focus/></button>
    <button className="icon" title="Reset necklace" aria-label="Reset necklace" onClick={()=>change({...necklaceDefaults,pendantKey:undefined})}><RotateCcw/></button>
   </div>
  </div>
  <div className="wardTabs">{['Placement','Finish','Pendant'].map(t=>
   <button key={t} aria-pressed={t===tab} onClick={()=>select(t)}>{t}</button>)}</div>
  {!n.enabled&&<div className="wardNotice">Necklace hidden<button className="textButton" onClick={()=>change({enabled:true})}>Show chain</button></div>}
  <div className="chainForm">
   {tab==='Placement'?<>
    <div className="row"><strong>Anchor</strong><span>Neck</span></div>
    <label className="row"><strong>Rest on</strong><select aria-label="Rest on" value={n.surface} onChange={e=>change({surface:e.target.value})}>
     {['shirt','jacket','skin'].map(k=><option key={k} disabled={!available.includes(k)} value={k}>{labels[k]}{available.includes(k)?'':' · hidden'}</option>)}
    </select></label>
    {!available.includes(n.surface)&&<p className="warning">Resting on skin until the selected layer is visible again.</p>}
    {n.surface==='skin'&&available.includes('shirt')&&<small>Clothing may cover a chain worn against skin.</small>}
    {slider('length','Length','cm')}
    {slider('width','Link width')}
    {slider('clearance','Clearance')}
    <button className="linkRow wardPendantLink" onClick={()=>select('Pendant')}><strong>Pendant</strong><span>{!n.pendant?'Off':custom?'Imported':n.shape}</span><ChevronRight/></button>
    <small>{n.pendant?'In Chest view, drag the handle up or down for length and sideways for position. ':''}Switch poses to check the collar and zipper.</small>
   </>:tab==='Finish'?<>
    <Palette title="Chain metal" field="metal" palette={metals} {...{n,change}}/>
    {slider('roughness','Roughness','')}
    <div className="wardTabs compact">{[['Polished',.16],['Satin',.36],['Brushed',.58]].map(([label,value])=>
     <button key={label} aria-pressed={n.roughness===value} onClick={()=>change({roughness:value})}>{label}</button>)}</div>
    <Palette title={custom?'Loop metal':'Bezel metal'} field="bezel" palette={metals} {...{n,change}}/>
    <button className="textButton" onClick={()=>change({bezel:n.metal})}>Match chain metal</button>
    {custom?<small>The imported charm keeps its own materials.</small>:<Palette title="Stone" field="stone" palette={stones} {...{n,change}}/>}
   </>:<>
    <label className="row"><strong>Show pendant</strong><input type="checkbox" checked={n.pendant} onChange={e=>change({pendant:e.target.checked})}/></label>
    <label className="row"><strong>Shape</strong><select aria-label="Shape" value={custom?n.pendantKey:n.shape} onChange={e=>{
     const key=e.target.value
     change(imported.some(f=>f.key===key)?{shape:'import',pendantKey:key,pendant:true}:{shape:key,pendant:true})
    }}>
     <option value="disc">Disc</option><option value="oval">Oval</option><option value="bar">Bar</option>
     {imported.map(f=><option value={f.key} key={f.key}>{f.name}</option>)}
    </select></label>
    {slider('size','Height')}
    {slider('position','Position')}
    <button className="textButton" onClick={()=>change({position:0})}>Center pendant</button>
    {custom&&<>
     {slider('loopX','Loop across','%')}{slider('loopY','Loop down','%')}{slider('turn','Turn','°')}
     <small>Place the attachment point relative to the top center of the model.</small>
    </>}
    <button disabled={busy} className="outline full" onClick={()=>input.current.click()}><Upload/>{busy?'Importing…':'Import pendant'}</button>
    <input hidden type="file" aria-label="Pendant file" accept=".glb,.obj" ref={input} onChange={e=>{
     const file=e.target.files[0];if(file)importCharm(file);e.target.value=''
    }}/>
    <small>Self-contained GLB or plain OBJ · 200 MB max. Use an upright model facing forward.</small>
   </>}
  </div>
 </>
}
