import {useText} from './preferences.jsx'
import React,{useSyncExternalStore} from 'react'
import {Check,Star} from 'lucide-react'
import {beardFavoritesKey,beardPicks,beardStyle,isBeardStyle} from './beardStyles.js'
import {facialHairColor,hasMustache,pickBeard,toggleMustache} from './facialHair.js'
import HairColor from './HairColor.jsx'
import {createFavoriteStore} from './hairFavorites.js'
import {lipMode,lipSettings,sculptFor,densityDefaults} from './sculpt.js'

const store=createFavoriteStore(globalThis.window,beardFavoritesKey,isBeardStyle)
const outlines={
 full:'M5 4C6 17 14 13 15 23Q16 28 21 26L22 24H26L27 26Q32 28 33 23C34 13 42 17 43 4L43 24Q42 38 29 42L24 45L19 42Q6 38 5 24Z',
 short:'M5 9Q7 16 14 19L15 23Q16 29 21 27L22 25H26L27 27Q32 29 33 23L34 19Q41 16 43 9L42 22Q41 30 31 35Q24 39 17 35Q7 30 6 22Z',
 goatee:'M13 19L16 19C15 26 17 28 21 26L22 24H26L27 26C31 28 33 26 32 19H35L33 31Q32 38 24 39Q16 38 15 31Z'
}
function BeardIcon({id,mustache}){
 return <svg className="beardIcon" viewBox="0 0 48 48" fill="currentColor" aria-hidden="true">
  <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity={id==='shaved'?1:.42}>
   <path d="M5 4L7 19Q8 26 18 32Q24 35 30 32Q40 26 41 19L43 4M21 5L19 9Q24 11 29 9L27 5M20 22Q24 23 28 22"/>
  </g>
  {outlines[id]&&<path d={outlines[id]}/>}
  {id==='shaved'&&<>
   <path d="M16 18Q20 17 24 18Q28 17 32 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
   <path d="M39 28Q40 34 46 35Q40 36 39 42Q38 36 32 35Q38 34 39 28Z"/>
  </>}
  {id==='stubble'&&<g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeDasharray=".2 3.7">
   <path d="M9 15Q13 20 14 24M39 15Q35 20 34 24M10 21Q19 38 33 26L38 20M19 26Q24 28 29 26"/>
   {mustache&&<path d="M16 15Q24 12 32 15M13 18Q24 15 35 18"/>}
  </g>}
  {mustache&&id!=='stubble'&&<path d="M24 14C18 10 13 16 10 20Q16 21 24 17Q32 21 38 20C35 16 30 10 24 14Z"/>}
 </svg>
}

export default function BeardStyles({p,update,modeTo}){
 const t=useText()
 const {keys,temporary}=useSyncExternalStore(store.subscribe,store.snapshot)
 const active=beardStyle(p)
 const sculpt=sculptFor(p), thickness=sculpt.mustacheThickness
 const changeThickness=mustacheThickness=>apply({sculpt:{...sculpt,mustacheThickness}})
 const linked=p.beardColor==='hair',color=facialHairColor(p)
 function apply(patch){
  update(patch)
  modeTo('3D model')
 }
 return <section className="beardStyles" aria-label={t('Facial hair')}>
  <div className="row beardHeading">
   <strong>{t('Facial hair')}</strong>
   <label className="beardOption">
    <input type="checkbox" checked={hasMustache(p)}
     onChange={e=>apply(toggleMustache(p,e.target.checked))}/>{t('Show mustache')}</label>
  </div>
  <div className="beardGrid">
   {beardPicks(keys).map(({id,label:english})=>{
    const saved=keys.includes(id),patch=pickBeard(p,id),label=t(english)
    return <div className="beardTile" key={id}>
     <button className="beardPick" type="button" aria-pressed={active===id} aria-label={label}
      onClick={()=>apply(patch)}>
      <BeardIcon id={id} mustache={hasMustache({...p,...patch})}/>{label}
      {active===id&&<Check className="beardCheck" aria-hidden="true"/>}
     </button>
     <button className="beardStar" type="button" aria-pressed={saved} aria-label={t('Favorite {name}',{name:label})}
      title={saved?t('Remove {name} from favorites',{name:label}):t('Add {name} to favorites',{name:label})} onClick={()=>store.toggle(id)}>
      <Star aria-hidden="true" fill={saved?'currentColor':'none'}/>
     </button>
    </div>
   })}
  </div>
  {hasMustache(p)&&<div className="lineRange beardWeight">
    <div className="row">
     <label htmlFor="mustache-thickness">{t('Mustache thickness')}</label>
     <output htmlFor="mustache-thickness">{thickness}%</output>
     <button type="button" className="textButton" aria-label={t('Reset mustache thickness')}
      disabled={thickness===densityDefaults.mustacheThickness}
      onClick={()=>changeThickness(densityDefaults.mustacheThickness)}>{t('Reset')}</button>
    </div>
    <input id="mustache-thickness" type="range" min="0" max="100" value={thickness}
     style={{'--zero':'0%','--value':thickness+'%'}}
     aria-valuetext={t('{percent}% thickness',{percent:thickness})} onChange={e=>changeThickness(Number(e.target.value))}/>
  </div>}
  <HairColor facial value={color} linked={linked} onChange={beardColor=>apply({beardColor})}/>
  <label className="beardOption" title={t('Follow the selected hair dye. With no dye, hair and facial hair keep their natural colors.')}>
   <input type="checkbox" checked={linked}
    onChange={e=>apply({beardColor:e.target.checked?'hair':color})}/>{t('Match hair color')}</label>
  {active==='shaved'?<small>{t('Color applies when you add facial hair.')}</small>:
   linked&&!color&&<small>{t('Facial hair stays natural until you choose a hair dye.')}</small>}
  <label className="lipControl">{t('Lip preset')}<select value={lipMode(p)} onChange={e=>apply(lipSettings(e.target.value))}>
    <option value="matched">{t('Photo match')}</option><option value="relaxed">{t('Relaxed')}</option><option value="previous">{t('Original shape')}</option>
   </select>
  </label>
  {temporary&&<small className="warning" role="status">{t('Browser storage is unavailable. Beard favorites will last until you reload.')}</small>}
 </section>
}
