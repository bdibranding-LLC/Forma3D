import {say} from './locale.js'
import {translator} from './locale.js'
import VrmDownload from './VrmDownload.jsx'
import React,{useEffect,useRef,useState} from 'react'
import {Download,X} from 'lucide-react'
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {disposeModel} from './sceneObjects.js'
import {api,asset,download} from './storage.js'
import {usePreferences} from './preferences.jsx'
import {createRenderer} from './gpuRenderer.js'
import {attachRig,createHumanoidRig,initialGuides,readHumanoid,rigDefaults,rigGLB,rigGuides,testRigPose} from './humanoidRig.js'

const names={height:['Height##body'],shoulder:['Shoulder level'],width:['Shoulder span'],
 elbow:['Elbow along arm'],wrist:['Wrist level'],reach:['Wrist reach'],
 hips:['Hip level'],stance:['Leg spacing'],knee:['Knee level'],
 depth:['Skeleton depth']}

// Drawn with WebGPU when the setting is on and the computer supports it.
async function preview(canvas,webgpu){
 const {renderer}=await createRenderer({webgpu,canvas,alpha:true,antialias:true})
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
   renderer.dispose();renderer.forceContextLoss?.()
  }
 }
}

function RigDialog({file,update,modeTo,close,s}){
 const dialog=useRef(),canvas=useRef(),viewer=useRef(),alive=useRef()
 const [source,load]=useState(),[opt,change]=useState(rigDefaults),[pose,test]=useState(false)
 const [count,showCount]=useState(0)
 const [error,warn]=useState(''),[busy,wait]=useState(false),[ready,setReady]=useState(null)
 const {webgpu}=usePreferences()
 useEffect(()=>{
  const modal=dialog.current,controller=new AbortController()
  const {signal}=controller
  let model
  alive.current=true
  modal.showModal()
  async function fetchModel(){
   const response=await fetch(asset(file),{signal,redirect:'error'})
   if(!response.ok)throw Error(s('Cannot read this body.'))
   model=await readHumanoid(await response.arrayBuffer(),file.type)
   if(signal.aborted)return disposeModel(model)
   const view=await preview(canvas.current,webgpu)
   if(signal.aborted)return view.dispose()
   viewer.current=view
   change(initialGuides(model));load(model)
  }
  fetchModel().catch(e=>{if(!signal.aborted)warn(say(e.message))})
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
   catch(e){setReady(null);warn(say(e.message))}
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
  }catch(e){if(alive.current)warn(say(e.message))}
  finally{if(alive.current)wait(false)}
 }
 return <dialog className="bodyDialog" ref={dialog} aria-label={s('Auto-rig body')}
  onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <div className="modalInner">
   <div className="row"><h1>{s('Auto-rig body')}</h1>
    <button className="icon" aria-label={s('Close')} disabled={busy} onClick={close}><X/></button></div>
   <small>{file.name} · {s('Use one upright humanoid with arms spread. Match the joints, then check the bend. Fingers are fitted to open hands automatically.')}</small>
   <div className="bodyEditor rigEditor">
    <div className="bodySample">
     <canvas ref={canvas} aria-label={s('Rig preview')}/>
     <div className="bodyView row">
      <select aria-label={s('Rig view')} onChange={e=>viewer.current?.frame(e.target.value)} disabled={!source}>
       <option value="">{s('Full body')}</option>
       <option value="Right">{s('Right hand')}</option>
       <option value="Left">{s('Left hand')}</option>
      </select>
      <button aria-pressed={pose} onClick={()=>test(!pose)} disabled={!source||busy}>
       {pose?s('Rest pose'):s('Test bend')}</button>
     </div>
    </div>
    <fieldset disabled={busy||!source}>
     <label className="field">{s('Turn to face forward')}
      <select value={opt.yaw} onChange={e=>change({...opt,yaw:+e.target.value})}>
       {[0,90,180,270].map(a=><option key={a} value={a}>{a}°</option>)}</select></label>
     <div className="row">
      <button className="outline" onClick={()=>change({...opt,wrist:52,reach:86})}>{s('A pose')}</button>
      <button className="outline" onClick={()=>change({...opt,wrist:opt.shoulder,reach:82})}>{s('T pose')}</button>
      <button className="textButton" onClick={()=>change(rigDefaults)}>{s('Reset')}</button>
     </div>
     <div className="bodyDetail">
      <label className="filmSwitch">
       <input type="checkbox" checked={opt.newHands===true} onChange={e=>change({...opt,newHands:e.target.checked})}/>
       {s('Build new hands')}
      </label>
      {opt.newHands?<><small>{s('Replaces the mesh beyond both wrist guides on the rigged copy. Check each wrist before saving.')}</small>
       <label className="row">{s('Hand color')}
        <input type="color" value={opt.handColor??'#ba8368'} onChange={e=>change({...opt,handColor:e.target.value})}/>
       </label>
       <label className="bodySlider">
        <span className="row">{s('Hand size')}<output>{opt.handSize??100}%</output></span>
        <input type="range" min="65" max="140" value={opt.handSize??100} aria-label={s('Hand size')}
         onChange={e=>change({...opt,handSize:+e.target.value})}/>
       </label>
      </>:ready===opt&&<small>{count===52?s('Both hands fitted. Check the bend before saving.'):
       s('For missing or fused fingers, check wrist placement and build new hands.')}</small>}
     </div>
     {Object.entries(rigGuides).map(([key,[min,max]])=><label key={key} className="bodySlider">
      <span className="row">{s(...names[key])}<output>{opt[key]}{key==='height'?' cm':'%'}</output></span>
      <input type="range" min={min} max={max} aria-label={s(...names[key])} value={opt[key]}
       onChange={e=>change({...opt,[key]:+e.target.value})}/>
     </label>)}
    </fieldset>
   </div>
   {error?<small role="alert" className="warning">{error}</small>:<small role="status">
    {!source?s('Loading body…'):ready===opt?
     count+' '+s('bones')+' · '+s('Drag to rotate'):s('Fitting…')}
   </small>}
   <div className="actions">
    <button disabled={ready!==opt||busy} className="outline" onClick={()=>save(false)}><Download/>{s('Download rigged GLB')}</button>
    <button disabled={ready!==opt||busy} className="primary" onClick={()=>save(true)}>{busy?s('Saving…'):s('Add rigged copy')}</button>
   </div>
  </div>
 </dialog>
}

export default function AutoRig({p,loading,...props}){
 const {language}=usePreferences(),s=translator(language)
 const [open,setOpen]=useState(false)
 const available=p.files.filter(f=>f.enabled&&['glb','obj'].includes(f.type)&&!f.bodySettings&&!f.videoMotion&&!f.walkCycle)
 const file=available.find(f=>f.key===p.active&&['Body','Other part'].includes(f.kind))??available.find(f=>f.kind==='Body')
 if(!file)return null
 if(file.autoRig)return <div className="genJob"><strong>{s('Rigged body')} · {file.boneCount??22} {s('bones')}</strong>
  <a className="textButton" href={asset(file)} download={file.name}><Download/>{s('Download rigged GLB')}</a>
  <small>{s('Add this character to a scene to record a video take.')}</small>
  <VrmDownload file={file} name={p.name} disabled={loading} s={s}/></div>
 return <>
  <button className="outline full" disabled={loading} onClick={()=>setOpen(true)}>{s('Auto-rig body')}</button>
  {open&&<RigDialog key={file.key} {...props} file={file} s={s} close={()=>setOpen(false)}/>}
 </>
}
