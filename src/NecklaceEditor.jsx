import {useText} from './preferences.jsx'
import React,{useRef,useState} from 'react'
import {ChevronRight,Check,Upload,RotateCcw,Pipette,Focus,Move} from 'lucide-react'
import {dimensions,necklaceDefaults,surfaces} from './wardrobe'

export const metals=[['Gold','#e6b660'],['Silver','#e4e6eb'],['Rose gold','#da9884'],['Gunmetal','#565868'],['Bronze','#bd804a']]
export const stones=[['Onyx','#181822'],['Jade','#25846d'],['Sapphire','#274997'],['Garnet','#9e243c'],['Pearl','#fff6e0']]
const labels={skin:'Skin',jacket:'Outer layer',shirt:'Shirt'}

export function PendantHandle({handle,n,preview,commit}){
 const t=useText()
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
 return <button ref={handle} className="pendantHandle" aria-label={t('Move pendant')}
  title={t('Drag sideways to position the pendant or vertically to adjust length. Arrow keys also work.')}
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
 const t=useText()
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
  <div><input type="number" aria-label={t('{name} value',{name:title})} value={draft??value} {...{min,max,step}}
   onChange={e=>type(e.target.value)} onBlur={finish} onFocus={e=>e.target.select()}
   onKeyDown={e=>{if(e.key==='Enter')e.target.blur()
    if(e.key==='Escape'){type(null);e.preventDefault();e.stopPropagation()}}}/>{unit}</div>
 </div>
}

export function Palette({title,palette,field,n,change}){
 const t=useText()
 const active=palette.find(([,hex])=>hex===n[field])
 return <div>
  <div className="row"><strong>{title}</strong><span className="muted">{active?t(active[0]):n[field]}</span></div>
  <div className="chainPalette">{palette.map(([label,color])=>
    <button key={color} title={t(label)} aria-label={title+' · '+t(label)} aria-pressed={color===n[field]}
     style={{backgroundColor:color}} onClick={()=>change({[field]:color})}>{color===n[field]&&<Check/>}</button>)}
   <label title={t('Custom {name}',{name:title})} className={'chainCustom'+(!active?' picked':'')} style={{backgroundColor:active?'':n[field]}}>
    <Pipette/><input type="color" value={n[field]} aria-label={t('Custom {name}',{name:title})} onChange={e=>change({[field]:e.target.value})}/>
   </label>
  </div>
 </div>
}

export default function NecklaceEditor({p,n,change,tab,select,importCharm,busy,focus}){
 const s=useText()
 const input=useRef()
 const available=surfaces(p)
 const imported=p.files.filter(f=>f.kind==='Pendant')
 const custom=n.shape==='import'
 const slider=(name,title,unit)=><Slider {...{n,change,name,title,unit}}/>
 return <>
  <div className="row">
   <h1>{tab==='Pendant'?s('Pendant'):s('Curb chain')}</h1>
   <div className="row">
    <button className="icon" title={s('Frame chest')} aria-label={s('Frame chest')} onClick={focus}><Focus/></button>
    <button className="icon" title={s('Reset necklace')} aria-label={s('Reset necklace')} onClick={()=>change({...necklaceDefaults,pendantKey:undefined})}><RotateCcw/></button>
   </div>
  </div>
  <div className="wardTabs">{['Placement','Finish','Pendant'].map(t=>
   <button key={t} aria-pressed={t===tab} onClick={()=>select(t)}>{s(t==='Finish'?'Finish##surface':t)}</button>)}</div>
  {!n.enabled&&<div className="wardNotice">{s('Necklace hidden')}<button className="textButton" onClick={()=>change({enabled:true})}>{s('Show chain')}</button></div>}
  <div className="chainForm">
   {tab==='Placement'?<>
    <div className="row"><strong>{s('Anchor')}</strong><span>{s('Neck')}</span></div>
    <label className="row"><strong>{s('Rest on')}</strong><select aria-label={s('Rest on')} value={n.surface} onChange={e=>change({surface:e.target.value})}>
     {['shirt','jacket','skin'].map(k=><option key={k} disabled={!available.includes(k)} value={k}>{available.includes(k)?s(labels[k]):s('{layer} · hidden',{layer:s(labels[k])})}</option>)}
    </select></label>
    {!available.includes(n.surface)&&<p className="warning">{s('Resting on skin until the selected layer is visible again.')}</p>}
    {n.surface==='skin'&&available.includes('shirt')&&<small>{s('Clothing may cover a chain worn against skin.')}</small>}
    {slider('length',s('Length'),'cm')}
    {slider('width',s('Link width'))}
    {slider('clearance',s('Clearance'))}
    <button className="linkRow wardPendantLink" onClick={()=>select('Pendant')}><strong>{s('Pendant')}</strong><span>{!n.pendant?s('Off##masculine'):custom?s('Imported'):s({disc:'Disc',oval:'Oval',bar:'Bar'}[n.shape])}</span><ChevronRight/></button>
    <small>{n.pendant?s('In Chest view, drag the handle up or down for length and sideways for position.')+' ':''}{s('Switch poses to check the collar and zipper.')}</small>
   </>:tab==='Finish'?<>
    <Palette title={s('Chain metal')} field="metal" palette={metals} {...{n,change}}/>
    {slider('roughness',s('Roughness'),'')}
    <div className="wardTabs compact">{[['Polished',.16],['Satin##finish',.36],['Brushed',.58]].map(([label,value])=>
     <button key={label} aria-pressed={n.roughness===value} onClick={()=>change({roughness:value})}>{s(label)}</button>)}</div>
    <Palette title={custom?s('Loop metal'):s('Bezel metal')} field="bezel" palette={metals} {...{n,change}}/>
    <button className="textButton" onClick={()=>change({bezel:n.metal})}>{s('Match chain metal')}</button>
    {custom?<small>{s('The imported charm keeps its own materials.')}</small>:<Palette title={s('Stone')} field="stone" palette={stones} {...{n,change}}/>}
   </>:<>
    <label className="row"><strong>{s('Show pendant')}</strong><input type="checkbox" checked={n.pendant} onChange={e=>change({pendant:e.target.checked})}/></label>
    <label className="row"><strong>{s('Shape')}</strong><select aria-label={s('Shape')} value={custom?n.pendantKey:n.shape} onChange={e=>{
     const key=e.target.value
     change(imported.some(f=>f.key===key)?{shape:'import',pendantKey:key,pendant:true}:{shape:key,pendant:true})
    }}>
     <option value="disc">{s('Disc')}</option><option value="oval">{s('Oval')}</option><option value="bar">{s('Bar')}</option>
     {imported.map(f=><option value={f.key} key={f.key}>{f.name}</option>)}
    </select></label>
    {slider('size',s('Height'))}
    {slider('position',s('Position'))}
    <button className="textButton" onClick={()=>change({position:0})}>{s('Center pendant')}</button>
    {custom&&<>
     {slider('loopX',s('Loop across'),'%')}{slider('loopY',s('Loop down'),'%')}{slider('turn',s('Turn'),'°')}
     <small>{s('Place the attachment point relative to the top center of the model.')}</small>
    </>}
    <button disabled={busy} className="outline full" onClick={()=>input.current.click()}><Upload/>{busy?s('Importing…'):s('Import pendant')}</button>
    <input hidden type="file" aria-label={s('Pendant file')} accept=".glb,.obj" ref={input} onChange={e=>{
     const file=e.target.files[0];if(file)importCharm(file);e.target.value=''
    }}/>
    <small>{s('Self-contained GLB or plain OBJ · 200 MB max. Use an upright model facing forward.')}</small>
   </>}
  </div>
 </>
}
