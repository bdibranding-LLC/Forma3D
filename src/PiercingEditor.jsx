import {useText} from './preferences.jsx'
import React,{useId,useRef,useState} from 'react'
import {Box,Copy,Crosshair,Eye,EyeOff,Focus,RotateCcw,Trash2,Unlink2,Upload,X} from 'lucide-react'
import {centered,siteNames,styleNames,stylesFor,piercingLimits,sizeLimits,earring,earStud,earHoop,hasStone,dropLimits} from './piercings'
import EarringIcon from './EarringIcon'
import {metals,stones,Slider,Palette} from './NecklaceEditor'
import './piercing.css'

const finishes=[...metals.slice(0,2),['Black','#19191d'],...metals.slice(2)]
const gems=[['Clear##gem','#f7f9ff'],['Ice','#b9e5ff'],...stones.slice(0,4)]
const sizes={stud:'Stud diameter',hoop:'Hoop diameter',barbell:'Bar length',import:'Longest side'}
const details={round:'Round solitaire',princess:'Princess cut',pave:'Square pavé',disc:'Flat disc',
 bezel:'Bezel disc',slim:'Slim hoop',huggie:'Hinged huggie',cross:'Cross drop'}
const hair=['Show hair','Hide hair']
const cover={navel:['Show clothing','Hide clothing'],lip:['Show beard','Hide beard'],lobe:hair,helix:hair}
const sides={left:'Left',right:'Right',both:'Both'}
const regions={Ear:['lobe','helix'],Face:['nostril','septum','brow','lip'],Body:['navel']}

// Use the actual finish for both the style selector and the compact Worn row.
export function PiercingIcon({piece,shape=piece.style}){
 const uid=useId()
 if(shape==='import')return <Box aria-hidden="true"/>
 const metal='url(#'+uid+'m)',wire='url(#'+uid+'w)'
 function tip(x,y,r,gem=piece.gem){
  return <g transform={'translate('+x+' '+y+') scale('+r+')'}>
   <circle r="1" fill={metal}/>
   {gem&&<>
    <path d="M0 -.76 .54 -.54 .76 0 .54 .54 0 .76 -.54 .54 -.76 0 -.54 -.54Z" fill={piece.stone}/>
    <path d="M-.76 0 -.54 -.54 0 -.76 .54 -.54 .29 -.25 -.25 -.25Z" fill="white" opacity=".7"/>
    <path d="M-.54 .54 -.29 .25 .29 .25 .54 -.54 .76 0 .54 .54 0 .76Z" fill="#190e30" opacity=".38"/>
    <path d="M-.29 -.25 .29 -.25 .29 .25 -.29 .25Z" fill="white" opacity=".22"/>
   </>}
  </g>
 }
 return <svg className="piercingIcon" viewBox="0 0 56 44" aria-hidden="true">
  <defs>
   <radialGradient id={uid+'m'} cx=".32" cy=".24" r=".82">
    <stop stopColor="white"/><stop offset=".4" stopColor={piece.metal}/>
    <stop offset=".74" stopColor={piece.metal}/><stop offset=".9" stopColor="#24172c"/>
    <stop offset="1" stopColor={piece.metal}/>
   </radialGradient>
   <linearGradient id={uid+'w'} x1="0" x2=".9" y1="0" y2=".55">
    <stop stopColor={piece.metal}/><stop offset=".32" stopColor="white"/>
    <stop offset=".5" stopColor={piece.metal}/><stop offset=".72" stopColor="#463342"/>
    <stop offset=".95" stopColor={piece.metal}/>
   </linearGradient>
  </defs>
  {earring(shape)?<EarringIcon {...{shape,metal,wire,piece}}/>:shape==='stud'?<>
   <path d="M26 23 45 9" stroke={wire} strokeWidth="4" strokeLinecap="round"/>
   {tip(22,25,13)}
  </>:shape==='hoop'?<>
   <circle cx="28" cy="21" r="15" fill="none" stroke={wire} strokeWidth="4.5"/>
   {piece.gem&&tip(38,32,7)}
  </>:<>
   <path d="M16 33 40 11" stroke={wire} strokeWidth="4.5"/>
   {tip(16,33,9)}{tip(40,11,7.5,false)}
  </>}
 </svg>
}

export default function PiercingEditor({piece,p,change,focus,reset,duplicate,split,remove,full,
 showSkin,setSkin,picking,setPicking,importPiece,busy}){
 const tr=useText()
 const [tab,setTab]=useState('Design')
 const input=useRef()
 const {site,style,side}=piece
 const imported=style==='import',paired=side==='both'
 const ear=site==='lobe'||site==='helix'
 const models=p.files.filter(f=>f.kind==='Piercing')
 const controls={n:piece,change}
 const slider=(name,title,unit)=><Slider {...controls} name={name} title={title} unit={unit}
  limits={name==='size'?sizeLimits(style):name==='drop'?dropLimits:piercingLimits[name]}/>
 return <div className="piercingEditor">
  <div className="row">
   <h1>{tr('Piercing')}</h1>
   <div className="row">
    <button className="icon" title={tr('Frame piercing')} aria-label={tr('Frame piercing')} onClick={focus}><Focus/></button>
    <button className="icon" title={tr('Reset piercing')} aria-label={tr('Reset piercing')} onClick={reset}><RotateCcw/></button>
   </div>
  </div>
  {!piece.enabled&&<div className="wardNotice">{tr('Piercing hidden')}<button className="textButton" onClick={()=>change({enabled:true})}>{tr('Show piercing')}</button></div>}
  <div className="chainForm piercingForms">
   <label className="row"><strong>{tr('Site')}</strong>
    <select aria-label={tr('Piercing site')} value={site} onChange={e=>change({site:e.target.value})}>
     {Object.entries(regions).map(([group,sites])=><optgroup label={tr(group)} key={group}>
      {sites.map(key=><option value={key} key={key}>{tr(siteNames[key])}</option>)}
     </optgroup>)}
    </select>
   </label>
   {!centered(site)&&<div className="row">
    <strong>{tr('Side')}</strong>
    <div className="wardTabs piercingSide" role="group" aria-label={tr('Character side')} title={tr('The character’s left and right')}>
     {Object.entries(sides).map(([key,label])=><button key={key} aria-pressed={side===key} onClick={()=>change({side:key})}>{tr(label)}</button>)}
    </div>
   </div>}
   {paired&&<div className="row piercingPair"><span>{tr('Mirrored pair')}</span>
    <button className="textButton" disabled={full} title={tr('Edit each side separately')} onClick={split}><Unlink2/>{tr('Split pair')}</button>
   </div>}
   {cover[site]&&<button className="piercingCover" aria-pressed={showSkin} onClick={()=>setSkin(!showSkin)}
    aria-label={tr(cover[site][showSkin?0:1])} aria-description={tr('Preview only')}>
    {showSkin?<EyeOff/>:<Eye/>}{tr(cover[site][showSkin?0:1])}<small>{tr('Preview only')}</small>
   </button>}
   <button className="outline full piercingPick" aria-pressed={picking} disabled={!piece.enabled}
    onClick={()=>setPicking(!picking)}>
    {picking?<><X/>{tr('Cancel placement')}</>:<><Crosshair/>{tr('Place on model')}</>}
   </button>
   {picking&&<small className="piercingHelp">{paired?tr('Click the {site} in the 3D view to move both pieces.',{site:tr(siteNames[site]).toLowerCase()}):tr('Click the {site} in the 3D view to move this piece.',{site:tr(siteNames[site]).toLowerCase()})}</small>}
  </div>
  <div className="wardTabs" role="group" aria-label={tr('Piercing controls')}>
   {['Design','Position','Finish'].map(t=><button key={t} aria-pressed={t===tab} onClick={()=>setTab(t)}>{tr(t==='Finish'?'Finish##surface':t)}</button>)}
  </div>
  <div className="chainForm piercingForms">
   {tab==='Design'?<>
    <div className="piercingStyles" role="group" aria-label={tr('Piercing style')}>
     {stylesFor(site).map(shape=>shape==='import'?
      <button key={shape} className="piercingUpload" aria-label={tr('Import piercing')} disabled={busy}
       title={tr('Import a GLB or OBJ')} onClick={()=>input.current.click()}><Upload/>{busy?tr('Loading…'):tr('Import')}</button>:
      <button key={shape} title={tr(details[shape]||styleNames[shape])} aria-pressed={shape===style} onClick={()=>change({style:shape})}>
       <PiercingIcon piece={piece} shape={shape}/>{tr(styleNames[shape])}
      </button>)}
    </div>
    {models.length>0&&<label className="row"><strong>{tr('Imported')}</strong>
     <select aria-label={tr('Imported piercing')} value={piece.piercingKey||''} disabled={busy}
      onChange={e=>change({style:'import',piercingKey:e.target.value})}>
      <option value="" disabled>{tr('Choose a model')}</option>
      {models.map(f=><option key={f.key} value={f.key}>{f.name}</option>)}
     </select>
    </label>}
    {slider('size',earStud(style)?tr('Stud width'):earHoop(style)?tr('Hoop diameter'):tr(sizes[style]))}
    {style==='cross'&&slider('drop',tr('Cross length'))}
    {!imported&&slider('gauge',earStud(style)?tr('Post gauge'):tr('Gauge'))}
    {site==='lobe'&&earHoop(style)&&piece.size<14&&<small>{tr('For a snug hoop, lower Height in Position or place the post closer to the edge of the lobe.')}</small>}
    {ear&&<div className="piercingQuick" role="group" aria-label={tr('Quick metal finish')}>
     {finishes.slice(0,3).map(([label,metal])=><button key={metal} aria-pressed={piece.metal===metal}
      onClick={()=>change({metal})}><i style={{backgroundColor:metal}}/>{tr(label)}</button>)}
    </div>}
    <div>
     <input hidden type="file" aria-label={tr('Piercing file')} accept=".glb,.obj" ref={input} onChange={e=>{
      const file=e.target.files[0];e.target.value=''
      if(file)importPiece(file)
     }}/>
     <small>{tr('Import GLB or OBJ · Up to 10 MB and 40,000 triangles. Orient the front toward +Z. The back center rests on skin.')}</small>
    </div>
   </>:tab==='Position'?<>
    <div className="row"><strong>{piece.anchor?tr('Custom point'):tr('Preset point')}</strong>
     <button className="textButton" onClick={()=>change({anchor:undefined,x:0,y:0,angle:0,clearance:0})}>{tr('Reset position')}</button>
    </div>
    {slider('x',centered(site)?tr('Across'):tr('Outward'))}
    {slider('y',tr('Height'))}
    {slider('angle',tr('Angle'),'°')}
    {slider('clearance',tr('Lift'))}
    <small>{tr('Lift moves the jewelry away from the skin. Use a negative value to seat it deeper.')}</small>
   </>:<>
    <Palette title={tr('Metal')} field="metal" palette={finishes} {...controls}/>
    {slider('roughness',tr('Roughness'),'')}
    <div className="wardTabs compact">{[['Polished',.16],['Satin##finish',.36],['Brushed',.58]].map(([label,value])=>
     <button key={label} aria-pressed={piece.roughness===value} onClick={()=>change({roughness:value})}>{tr(label)}</button>)}</div>
    {imported?<small>{tr('A single metal finish covers the entire imported piece.')}</small>:<>
     {!earring(style)&&<label className="row"><strong>{tr('Gemstone')}</strong><input type="checkbox" checked={piece.gem} onChange={e=>change({gem:e.target.checked})}/></label>}
     {hasStone(piece)&&<Palette title={tr('Stone')} field="stone" palette={gems} {...controls}/>}
    </>}
   </>}
   <div className="row piercingActions">
    <button className="textButton" aria-label={tr('Duplicate piercing')} disabled={full} onClick={duplicate}><Copy/>{tr('Duplicate')}</button>
    <button className="textButton" aria-label={tr('Remove piercing')} onClick={remove}><Trash2/>{tr('Remove')}</button>
   </div>
  </div>
 </div>
}
