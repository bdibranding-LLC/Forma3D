import React,{useEffect,useRef,useState} from 'react'
import {Download,X} from 'lucide-react'
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {disposeModel} from './sceneObjects.js'
import {api,asset,download} from './storage.js'
import {usePreferences} from './preferences.jsx'
import {attachRig,createHumanoidRig,initialGuides,readHumanoid,rigDefaults,rigGLB,rigGuides,testRigPose} from './humanoidRig.js'

const names={height:['Height','Estatura'],shoulder:['Shoulder level','Altura de hombros'],width:['Shoulder span','Distancia al hombro'],
 elbow:['Elbow along arm','Posición del codo'],wrist:['Wrist level','Altura de muñecas'],reach:['Wrist reach','Alcance de muñecas'],
 hips:['Hip level','Altura de caderas'],stance:['Leg spacing','Separación de piernas'],knee:['Knee level','Altura de rodillas'],
 depth:['Skeleton depth','Profundidad del esqueleto']}

function preview(canvas){
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
 renderer.setPixelRatio(Math.min(2,devicePixelRatio))
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,40)
 camera.position.set(0,1,5)
 const controls=new OrbitControls(camera,canvas)
 controls.target.set(0,1,0);controls.enablePan=false
 controls.update()
 const key=new T.DirectionalLight(0xffedde,2)
 key.position.set(2,4,4)
 scene.add(key,new T.HemisphereLight(0xffffff,0xb9c5da,1.65))
 let rig,guide,radius=1,whole=1,height=1,side=''
 function frame(id){
  side=id
  if(!rig)return
  const wrist=rig.bones[id+'Hand'],middle=rig.bones[id+'HandMiddle2']
  const target=new T.Vector3(0,height/2,0)
  if(wrist){
   wrist.getWorldPosition(target)
   if(middle)target.lerp(middle.getWorldPosition(new T.Vector3()),.65)
  }
  camera.position.sub(controls.target).add(target)
  controls.target.copy(target)
  radius=wrist ? .122*height : whole
  camera.zoom=1
  controls.update();resize()
 }
 const draw=()=>renderer.render(scene,camera)
 function resize(){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const r=radius*Math.max(1,h/w)
  camera.top=r;camera.bottom=-r;camera.left=-r*w/h;camera.right=r*w/h
  camera.updateProjectionMatrix()
  renderer.setSize(w,h,false)
  draw()
 }
 const observer=new ResizeObserver(resize)
 observer.observe(canvas)
 controls.addEventListener('change',draw)
 function clear(){
  if(!rig)return
  scene.remove(guide,rig.root);guide.dispose();rig.dispose()
  guide=rig=null
 }
 return {
  frame,
  show(source,opt,pose){
   clear()
   rig=createHumanoidRig(source,opt)
   testRigPose(rig,pose)
   guide=new T.SkeletonHelper(rig.root)
   guide.material.depthTest=false
   guide.material.transparent=true
   guide.material.vertexColors=false
   guide.material.color.set(0x7effdb)
   guide.renderOrder=1000
   scene.add(rig.root,guide)
   const box=new T.Box3().setFromObject(rig.root),size=box.getSize(new T.Vector3())
   height=opt.height/100
   whole=.61*Math.max(height,size.x,size.y)
   frame(side)
   return rig.skeleton.bones.length
  },
  dispose(){
   observer.disconnect();controls.dispose();clear()
   renderer.dispose();renderer.forceContextLoss()
  }
 }
}

function RigDialog({file,update,modeTo,close,s}){
 const dialog=useRef(),canvas=useRef(),viewer=useRef(),alive=useRef()
 const [source,load]=useState(),[opt,change]=useState(rigDefaults),[pose,test]=useState(false)
 const [count,showCount]=useState(0)
 const [error,warn]=useState(''),[busy,wait]=useState(false),[ready,setReady]=useState(null)
 useEffect(()=>{
  const modal=dialog.current,controller=new AbortController()
  const {signal}=controller
  let model
  alive.current=true
  modal.showModal()
  async function fetchModel(){
   const response=await fetch(asset(file),{signal,redirect:'error'})
   if(!response.ok)throw Error(s('Cannot read this body.','No se puede leer este cuerpo.'))
   model=await readHumanoid(await response.arrayBuffer(),file.type)
   if(signal.aborted)return disposeModel(model)
   viewer.current=preview(canvas.current)
   change(initialGuides(model));load(model)
  }
  fetchModel().catch(e=>{if(!signal.aborted)warn(e.message)})
  return ()=>{
   alive.current=false;controller.abort();viewer.current?.dispose()
   if(model)disposeModel(model)
   modal.close()
  }
 },[])
 useEffect(()=>{
  if(!source)return
  const timer=setTimeout(()=>{
   try{showCount(viewer.current.show(source,opt,pose));setReady(opt);warn('')}
   catch(e){setReady(null);warn(e.message)}
  },90)
  return ()=>clearTimeout(timer)
 },[opt,source,pose])
 async function save(add){
  wait(true);warn('')
  try{
   let boneCount
   const bytes=await rigGLB(source,opt,n=>{boneCount=n})
   if(!alive.current)return
   const blob=new Blob([bytes],{type:'model/gltf-binary'})
   if(!add)return download(blob,file.name.replace(/\.[^.]+$/,'')+' rigged.glb')
   const {key}=await api('assets/glb','POST',blob)
   if(!alive.current)return
   update(p=>attachRig(p,file,{key,size:blob.size,boneCount}))
   modeTo('3D model');close()
  }catch(e){if(alive.current)warn(e.message)}
  finally{if(alive.current)wait(false)}
 }
 return <dialog className="bodyDialog" ref={dialog} aria-label={s('Auto-rig body','Rig automático')}
  onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <div className="modalInner">
   <div className="row"><h1>{s('Auto-rig body','Rig automático')}</h1>
    <button className="icon" aria-label={s('Close','Cerrar')} disabled={busy} onClick={close}><X/></button></div>
   <small>{file.name} · {s('Use one upright humanoid with arms spread. Match the joints, then check the bend. Fingers are fitted to open hands automatically.',
    'Usa un humanoide de pie con brazos separados. Alinea las articulaciones y comprueba la flexión. Los dedos se adaptan automáticamente a las manos abiertas.')}</small>
   <div className="bodyEditor rigEditor">
    <div className="bodySample">
     <canvas ref={canvas} aria-label={s('Rig preview','Vista del rig')}/>
     <div className="bodyView row">
      <select aria-label={s('Rig view','Vista del rig')} onChange={e=>viewer.current?.frame(e.target.value)} disabled={!source}>
       <option value="">{s('Full body','Cuerpo entero')}</option>
       <option value="Right">{s('Right hand','Mano derecha')}</option>
       <option value="Left">{s('Left hand','Mano izquierda')}</option>
      </select>
      <button aria-pressed={pose} onClick={()=>test(!pose)} disabled={!source||busy}>
       {pose?s('Rest pose','Pose de reposo'):s('Test bend','Probar flexión')}</button>
     </div>
    </div>
    <fieldset disabled={busy||!source}>
     <label className="field">{s('Turn to face forward','Girar hacia delante')}
      <select value={opt.yaw} onChange={e=>change({...opt,yaw:+e.target.value})}>
       {[0,90,180,270].map(a=><option key={a} value={a}>{a}°</option>)}</select></label>
     <div className="row">
      <button className="outline" onClick={()=>change({...opt,wrist:52,reach:86})}>{s('A pose','Pose A')}</button>
      <button className="outline" onClick={()=>change({...opt,wrist:opt.shoulder,reach:82})}>{s('T pose','Pose T')}</button>
      <button className="textButton" onClick={()=>change(rigDefaults)}>{s('Reset','Restablecer')}</button>
     </div>
     <div className="bodyDetail">
      <label className="filmSwitch">
       <input type="checkbox" checked={opt.newHands===true} onChange={e=>change({...opt,newHands:e.target.checked})}/>
       {s('Build new hands','Crear manos nuevas')}
      </label>
      {opt.newHands?<><small>{s('Replaces the mesh beyond both wrist guides on the rigged copy. Check each wrist before saving.',
       'Reemplaza la malla a partir de las muñecas en la copia con rig. Comprueba ambas antes de guardar.')}</small>
       <label className="row">{s('Hand color','Color de manos')}
        <input type="color" value={opt.handColor??'#ba8368'} onChange={e=>change({...opt,handColor:e.target.value})}/>
       </label>
       <label className="bodySlider">
        <span className="row">{s('Hand size','Tamaño de manos')}<output>{opt.handSize??100}%</output></span>
        <input type="range" min="65" max="140" value={opt.handSize??100} aria-label={s('Hand size','Tamaño de manos')}
         onChange={e=>change({...opt,handSize:+e.target.value})}/>
       </label>
      </>:ready===opt&&<small>{count===52?s('Both hands fitted. Check the bend before saving.','Ambas manos ajustadas. Comprueba la flexión antes de guardar.'):
       s('For missing or fused fingers, check wrist placement and build new hands.','Si faltan dedos o están unidos, ajusta las muñecas y crea manos nuevas.')}</small>}
     </div>
     {Object.entries(rigGuides).map(([key,[min,max]])=><label key={key} className="bodySlider">
      <span className="row">{s(...names[key])}<output>{opt[key]}{key==='height'?' cm':'%'}</output></span>
      <input type="range" min={min} max={max} aria-label={s(...names[key])} value={opt[key]}
       onChange={e=>change({...opt,[key]:+e.target.value})}/>
     </label>)}
    </fieldset>
   </div>
   {error?<small role="alert" className="warning">{error}</small>:<small role="status">
    {!source?s('Loading body…','Cargando cuerpo…'):ready===opt?
     count+' '+s('bones','huesos')+' · '+s('Drag to rotate','Arrastra para girar'):s('Fitting…','Ajustando…')}
   </small>}
   <div className="actions">
    <button disabled={ready!==opt||busy} className="outline" onClick={()=>save(false)}><Download/>{s('Download rigged GLB','Descargar GLB con rig')}</button>
    <button disabled={ready!==opt||busy} className="primary" onClick={()=>save(true)}>{busy?s('Saving…','Guardando…'):s('Add rigged copy','Añadir copia con rig')}</button>
   </div>
  </div>
 </dialog>
}

export default function AutoRig({p,loading,...props}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const [open,setOpen]=useState(false)
 const available=p.files.filter(f=>f.enabled&&['glb','obj'].includes(f.type)&&!f.bodySettings&&!f.videoMotion&&!f.walkCycle)
 const file=available.find(f=>f.key===p.active&&['Body','Other part'].includes(f.kind))??available.find(f=>f.kind==='Body')
 if(!file)return null
 if(file.autoRig)return <div className="genJob"><strong>{s('Rigged body','Cuerpo con rig')} · {file.boneCount??22} {s('bones','huesos')}</strong>
  <a className="textButton" href={asset(file)} download={file.name}><Download/>{s('Download rigged GLB','Descargar GLB con rig')}</a>
  <small>{s('Add this character to a scene to record a video take.','Añade este personaje a una escena para grabar una toma.')}</small></div>
 return <>
  <button className="outline full" disabled={loading} onClick={()=>setOpen(true)}>{s('Auto-rig body','Rig automático')}</button>
  {open&&<RigDialog key={file.key} {...props} file={file} s={s} close={()=>setOpen(false)}/>}
 </>
}
