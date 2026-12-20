import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight,CheckCircle2,KeyRound,LoaderCircle,Trash2} from 'lucide-react'
import {api} from './storage.js'
import './generation.css'

export const services={
 meshy:{name:'Meshy',url:'https://www.meshy.ai/developers/keys'},
 tripo:{name:'Tripo3D',url:'https://developers.tripo3d.ai/en/keys'}
}
export const generation=(action,data={})=>api('generation/'+action,'POST',data)

function Credential({provider,mode,rememberAvailable,localOnly,s,refresh}){
 const {name,url}=services[provider]
 const field=useRef(null)
 const [editing,setEditing]=useState(false)
 const [remember,persist]=useState(mode==='saved')
 const [pending,wait]=useState(''),[notice,inform]=useState(''),[error,warn]=useState('')
 const [remove,confirm]=useState(false)
 async function run(action){
  if(pending)return
  wait(action);inform('');warn('');confirm(false)
  try{
   const input={provider}
   if(action==='save'){
    input.key=field.current.value.trim()
    if(!input.key)throw Error(s('Enter a key first.','Introduce una clave.'))
    field.current.value='';setEditing(false)
    input.remember=remember
   }
   const status=await generation(action,input)
   if(action==='check')inform(s('Key verified','Clave verificada'))
   else{
    refresh(status)
    persist(status.keys[provider]==='saved')
    inform(action==='save'?s('Key updated','Clave actualizada'):s('Key removed','Clave eliminada'))
   }
  }catch(e){warn(e.message)}finally{wait('')}
 }
 const label={environment:s('Environment variable','Variable de entorno'),saved:s('Saved on Windows','Guardada en Windows'),
  session:s('This server session','Esta sesión del servidor')}[mode]
 return <section className="providerKey" aria-label={name}>
  <div className="row"><b>{name}</b><small>{label||s('No key','Sin clave')}</small></div>
  {mode!=='environment'&&<>
   <input ref={field} type="password" aria-label={name+' API key'} maxLength={512} autoComplete="new-password" spellCheck={false}
    disabled={!!pending} placeholder={mode?s('Enter replacement key','Introduce la nueva clave'):s('Paste API key','Pega la clave API')}
    onChange={e=>{setEditing(!!e.target.value);inform('');warn('');confirm(false)}}/>
   {rememberAvailable&&<label className="genCheck"><input type="checkbox" checked={remember} onChange={e=>persist(e.target.checked)}/>
    {s('Remember with my Windows account','Recordar con mi cuenta de Windows')}</label>}
   {editing&&mode==='saved'&&!remember&&<small className="warning">{s('Using a session key will remove the saved key from this computer.',
    'Usar una clave de sesión eliminará la clave guardada en este equipo.')}</small>}
  </>}
  <div className="providerButtons">
   {mode!=='environment'&&<button className="outline" disabled={!!pending} onClick={()=>run('save')}><KeyRound/>
    {remember?s('Save key','Guardar clave'):s('Use for session','Usar en esta sesión')}</button>}
   {mode&&<button className="subtle" disabled={localOnly||editing||!!pending} onClick={()=>run('check')}>{s('Test key','Probar clave')}</button>}
   {mode&&mode!=='environment'&&<button className="textButton" disabled={editing||!!pending} onClick={()=>remove?run('remove'):confirm(true)}><Trash2/>
    {remove?s('Confirm removal','Confirmar eliminación'):s('Remove','Eliminar')}</button>}
   {!localOnly&&<a className="textButton" href={url} rel="noreferrer" target="_blank">{s('Get key','Obtener clave')}<ArrowUpRight/></a>}
  </div>
  {pending&&<LoaderCircle className="spin"/>}
  {notice&&<small className="positive" role="status"><CheckCircle2/>{notice}</small>}
  {error&&<small role="alert" className="warning">{error}</small>}
 </section>
}
export default function ProviderKeys({s,localOnly}){
 const [status,refresh]=useState(null),[error,warn]=useState('')
 useEffect(()=>{
  let live=true
  generation('providers').then(info=>{if(live)refresh(info)}).catch(e=>{if(live)warn(e.message)})
  return ()=>{live=false}
 },[])
 if(!status)return error?<small role="alert" className="warning">{error}</small>:<LoaderCircle className="spin"/>
 return <>
  <p>{s('Key changes take effect immediately across all projects. Session keys expire when the Forma3D server stops.',
   'Los cambios de clave se aplican inmediatamente a todos los proyectos. Las claves de sesión caducan al cerrar el servidor.')}</p>
  {(localOnly||status.localOnly)&&<small>{s('Turn off local-only mode and save changes to test keys or generate models.',
   'Desactiva el modo local y guarda los cambios para probar claves o generar modelos.')}</small>}
  {Object.keys(services).map(provider=><Credential key={provider} provider={provider} mode={status.keys[provider]}
    rememberAvailable={status.remember} localOnly={localOnly||status.localOnly} s={s} refresh={refresh}/>)}
  <small>{s('Test key checks account access. Generation only starts when you confirm an image upload in the editor.',
   'Probar clave verifica el acceso a la cuenta. La generación solo empieza al confirmar el envío de una imagen en el editor.')}</small>
 </>
}
