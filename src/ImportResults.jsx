import React,{useEffect,useRef} from 'react'
import {AlertCircle,CheckCircle2,RefreshCw,Upload} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'
import './importResults.css'
import {converted,modelFiles} from './modelFormats.js'

function formatHint(mode,name){
 if(mode==='object')return modelFiles+',.png,.jpg,.jpeg,.webp'
 if(/\.(obj|glb)$/i.test(name)||converted(name))return modelFiles
 if(/\.(mp4|webm)$/i.test(name))return '.mp4,.webm'
 if(/\.(png|jpe?g|webp)$/i.test(name))return '.png,.jpg,.jpeg,.webp'
}

function Replacement({batch,row,index,retry,s}){
 const picker=useRef()
 return <>
  <button className="textButton" aria-label={s('Choose replacement for ')+row.name}
   onClick={()=>picker.current.click()}><Upload/>{s('Choose replacement')}</button>
  <input ref={picker} type="file" hidden accept={formatHint(batch.mode,row.name)} onChange={e=>{
   const file=e.target.files[0]
   if(file)retry(batch,{index,file})
  }}/>
 </>
}

export default function ImportResults({batch,project,retry,close}){
 const {language}=usePreferences(),s=translator(language),t=translator(language)
 const dialog=useRef()
 const added=batch.rows.filter(row=>row.added).length,failed=batch.rows.length-added
 useEffect(()=>{
  const element=dialog.current
  element.showModal()
  return ()=>element.close()
 },[])
 return <dialog className="importResults" ref={dialog} aria-labelledby="importResultsTitle"
  onCancel={e=>{e.preventDefault();close()}}>
  <div className="modalInner">
   <div><h1 id="importResultsTitle">{s('Import results')}</h1>
    <small>{project?.name??batch.name} · {added} {s('added')} · {failed} {s('failed')}</small>
   </div>
   <ul>{batch.rows.map((row,index)=><li key={index}>
    {row.added?<CheckCircle2 className="completed"/>:<AlertCircle className="warning"/>}
    <div><strong>{row.name}</strong>
     {row.added?<small>{s('Added')}</small>:<>
      <small className="warning">{t(row.error)}</small>
      {project&&<Replacement {...{batch,row,index,retry,s}}/>}
     </>}
    </div>
   </li>)}</ul>
   {!project&&<small className="warning">{s('The original project is no longer available.')}</small>}
   <div className="actions">
    <button className={failed?'outline':'primary'} onClick={close}>{s('Done')}</button>
    {failed>0&&project&&<button className="primary" onClick={()=>retry(batch)}><RefreshCw/>{s('Retry failed files')}</button>}
   </div>
  </div>
 </dialog>
}
