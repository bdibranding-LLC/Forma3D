import {editorHeaders} from './editorSession.js'
import {modelBytes} from './modelBytes.js'
import {scanPeople} from './scanPortrait.js'

// No models are fetched until an import or a performance edit is confirmed.
const models=import.meta.glob('./scans/{HSR0015-Body-023,HSR0042-Body-018}.glb',{query:'?url',import:'default',eager:true})
const lids=import.meta.glob('./scans/{Juniper,Slate}-lids.jpg',{query:'?url',import:'default',eager:true})

// The scans are optional local files. A clean checkout builds without them.
export const scansInstalled=Object.entries(scanPeople).every(([name,id])=>
 models['./scans/'+id+'.glb']&&lids['./scans/'+name+'-lids.jpg'])

export async function scanAsset(name,motion,s,signal){
 const unavailable=scansInstalled?s('Could not load this scan. Reopen the local editor.','No se pudo cargar el escaneo. Vuelve a abrir el editor local.'):
  s('The scanned people are not installed in this copy of Forma3D.','Las personas escaneadas no están instaladas en esta copia de Forma3D.')
 async function read(url){
  if(!url)throw Error(unavailable)
  return modelBytes(url,{headers:editorHeaders(),signal}).catch(error=>{throw error.status?Error(unavailable):error})
 }
 const [source,atlas]=await Promise.all([read(models['./scans/'+scanPeople[name]+'.glb']),
  motion?read(lids['./scans/'+name+'-lids.jpg']):null])
 if(!motion)return source
 signal?.throwIfAborted()
 const worker=new Worker(new URL('./scanRigWorker.js',import.meta.url),{type:'module'})
 let cancel
 try{
  return await new Promise((resolve,reject)=>{
   cancel=()=>reject(signal.reason)
   signal?.addEventListener('abort',cancel,{once:true})
   worker.onerror=()=>reject(Error(s('Could not animate the scan. Reopen the local editor and try again.',
    'No se pudo animar el escaneo. Vuelve a abrir el editor local e inténtalo de nuevo.')))
   worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.bytes)
   // The scan may be shared with another import, so the worker gets a copy.
   worker.postMessage({name,motion,source,lids:atlas})
  })
 }finally{
  if(cancel)signal?.removeEventListener('abort',cancel)
  worker.terminate()
 }
}
