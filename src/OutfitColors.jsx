import {useText} from './preferences.jsx'
import React from 'react'
import {Check,Pipette,RotateCcw} from 'lucide-react'
import {outfitChannels,withOutfitColor} from './outfitColors.js'
import './outfitColors.css'

const layers=['jacket','shirt','pants','shoes']
const palette=[
 ['Charcoal','#272831'],['Indigo','#405a92'],['Olive','#687553'],
 ['Rust','#b7513a'],['Sand','#d7b383'],['Ivory','#fff7e8']
]
// Whole phrases for each layer, so every language can order the words.
const channelText=(t,channel)=>({
 jacket:[t('Jacket'),t('Jacket color'),t('Custom jacket color'),t('Restore original jacket color')],
 shirt:[t('Shirt'),t('Shirt color'),t('Custom shirt color'),t('Restore original shirt color')],
 pants:[t('Pants'),t('Pants color'),t('Custom pants color'),t('Restore original pants color')],
 shoes:[t('Shoes'),t('Shoes color'),t('Custom shoes color'),t('Restore original shoes color')]
})[channel]

// Undoing a step reset should never revert a fit or remove a later upload.
export function resetOutfitColors(files,previous){
 return files.map(file=>{
  if(file.stage!==3)return file
  const original=previous?.find(f=>f.key===file.key)
  if(previous&&!original)return file
  if(original?.outfitColors)return {...file,outfitColors:original.outfitColors}
  if(!file.outfitColors)return file
  const {outfitColors,...rest}=file
  return rest
 })
}

export function ColorRow({channel,file,duplicate,choose}){
 const t=useText()
 const [label,group,picker,reset]=channelText(t,channel)
 const suffix=duplicate?' · '+file.name:''
 const value=file.outfitColors?.[channel]?.toLowerCase()
 const custom=value&&!palette.some(([,hex])=>hex===value)
 const current=value?.toUpperCase()||t('Original')
 return <div className="outfitRow" role="group" aria-label={group+suffix}>
  {duplicate&&<small title={file.name}>{file.name}</small>}
  <span className="outfitLabel" title={label+' · '+current}>{label}</span>
  {palette.map(([name,hex],index)=><button key={hex} type="button" className="outfitSwatch"
   title={t(name)+' · '+hex.toUpperCase()} aria-label={label+' · '+t(name)+suffix}
   aria-pressed={value===hex} onClick={()=>choose(hex)}>
   <span style={{backgroundColor:hex,color:index<4?'white':'#231a23'}}>{value===hex&&<Check/>}</span>
  </button>)}
  <label className={'outfitSwatch outfitPicker'+(custom?' chosen':'')} title={picker+' · '+current}>
   <span style={custom?{background:value}:undefined}><Pipette/></span>
   <input type="color" aria-label={picker+suffix} value={value||'#ffffff'} onChange={e=>choose(e.target.value)}/>
  </label>
  <button type="button" className="outfitReset" disabled={!value} title={reset} aria-label={reset+suffix}
   onClick={()=>choose(null)}><RotateCcw/></button>
 </div>
}

export default function OutfitColors({files,update,modeTo}){
 const t=useText()
 const items=files.map(file=>({file,channels:outfitChannels(file)}))
 if(!items.some(item=>item.channels.length))return null
 function change(key,channel,color){
  update(old=>{
   const file=old.files.find(f=>f.key===key)
   if(!file||(file.outfitColors?.[channel]??null)===color)return {}
   const next=withOutfitColor(file,channel,color)
   return {files:old.files.map(f=>f===file?next:f)}
  })
  modeTo('3D model')
 }
 return <section className="outfitColors" aria-label={t('Outfit colors')}>
  <strong>{t('Outfit colors')}</strong>
  {layers.map(channel=>{
   const matches=items.filter(item=>item.channels.includes(channel))
   return matches.map(({file})=><ColorRow key={file.key+channel} channel={channel} file={file}
    duplicate={matches.length>1} choose={value=>change(file.key,channel,value)}/>)
  })}
 </section>
}
