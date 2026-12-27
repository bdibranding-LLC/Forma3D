import React from 'react'
import {Check,UsersRound} from 'lucide-react'
import {portableContent,portableBlob} from './portableProject.js'
import {scanPeople,scanProjects} from './scanPeople.js'
import {scanDefaults} from './scanPerformance.js'
import {meetingMotion,scanMeeting} from './scanMeeting.js'
import {scanAsset,scansInstalled} from './scanLoader.js'
import {ScanInputs} from './ScanMotion.jsx'

// Vite resolves local URLs only. The full mesh is read on explicit import.
const portraits=import.meta.glob('./scans/{Juniper,Slate}.jpg',{query:'?url',import:'default',eager:true})

export async function scanPackage({name,part,motion=scanDefaults,walkTogether=false,conversation=false},s){
 if(name==='pair'){
  // Build sequentially so only one worker holds a source scan and its
  // temporary skinning buffers at a time.
  const settings=meetingMotion(conversation)
  const june=await scanAsset('Juniper',settings,s)
  const slate=await scanAsset('Slate',settings,s)
  const pair=scanMeeting(june.byteLength,slate.byteLength,walkTogether,conversation)
  const actors=new Map([[pair.juniper.active,june],[pair.slate.active,slate]])
  return portableBlob(portableContent(pair.scene),file=>actors.get(file.key))
 }
 const bytes=await scanAsset(name,motion,s)
 const project=scanProjects(name,bytes.byteLength,motion)[part]
 return portableBlob(portableContent(project),async()=>bytes)
}

export default function ScannedPeople({scan,busy,s,choose}){
 const {motion=scanDefaults}=scan
 const pair=scan.name==='pair'
 if(!scansInstalled)return <p role="status">{s(
  'The scanned people are not installed in this copy of Forma3D. They are optional local files and are not part of the download.')}</p>
 return <>
  <p>{s('Choose a person or open a scene with both.')}</p>
  <div className="scanPortraits" role="group" aria-label={s('Scanned characters')}>
   {Object.keys(scanPeople).map(name=><button key={name} disabled={busy} aria-pressed={name===scan.name}
    onClick={()=>choose({...scan,name})}>
    <img src={portraits['./scans/'+name+'.jpg']} alt=""/>
    <strong>{name}</strong>{(pair||name===scan.name)&&<Check aria-hidden="true"/>}
   </button>)}
   <button className="scanPair" disabled={busy} aria-pressed={pair} onClick={()=>choose({...scan,name:'pair'})}>
    <UsersRound aria-hidden="true"/>{s('Juniper and Slate together')}
   </button>
  </div>
  {pair?<>
  <div className="portableChoices" role="group" aria-label={s('Scene action')}>
   <button disabled={busy} aria-pressed={!scan.walkTogether} onClick={()=>choose({...scan,walkTogether:false})}>{s('Meet on trail')}</button>
   <button disabled={busy} aria-pressed={!!scan.walkTogether} onClick={()=>choose({...scan,walkTogether:true})}>{s('Walk together')}</button>
  </div>
  <div className="scanLayers">
   <label><input type="checkbox" disabled={busy} checked={!!scan.conversation}
    onChange={e=>choose({...scan,conversation:e.target.checked})}/>{s('Take turns speaking (silent)')}</label>
  </div>
  <small aria-live="polite">{scan.walkTogether?s(
   'The camera follows both walkers for 8 s. Edit each person’s expression or record a new route after import. About 225 MB.'):s(
   'An 8 s scene with shared glances, close-ups and a full-body view. Edit each person separately after import. About 225 MB.')}</small>
  </>:<>
  <div className="portableChoices" role="group" aria-label={s('Import as')}>
   {Object.entries({scene:s('Portrait scene'),actor:s('Character only')}).map(([part,label])=>
    <button key={part} disabled={busy} aria-pressed={part===scan.part} onClick={()=>choose({...scan,part})}>{label}</button>)}
  </div>
  <ScanInputs name={scan.name} {...{busy,s}} trail={scan.part==='scene'} value={motion} change={motion=>choose({...scan,motion})}/>
  <small aria-live="polite">{scan.part==='scene'?
   motion?s('An 8 s Director sequence with close-ups and a full-body view. Also creates separate character and forest projects.'):
   s('Opens the original portrait with camera movement only.'):
   motion?s('Opens an 8 s loop in Motion. You can place the character in your own scenes.'):
   s('Creates a character in the captured pose.')}</small>
  </>}
  <small className="scanCredit">{s('Adapted from')}{' '}
   <a href="https://huggingface.co/datasets/digitalrealitylab/HSRD-100" target="_blank" rel="noreferrer">HSRD-100</a>
   {' '+s('· Digital Reality Lab ·')+' '}<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
  </small>
 </>
}
