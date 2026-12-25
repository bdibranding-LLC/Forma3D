import {Color,Group} from 'three'
import {createEnvironment} from './environmentGeometry.js'
import {normalizeEnvironment} from './environmentSettings.js'
import {previewScans,disposeScans} from './environmentScans.js'

export function environmentAssembly(studio,draw){
 const models=new Group(),palette=new Map()
 let current,pending,serial=0
 function dispose(){
  serial++
  pending=false
  disposeScans(models)
  palette.clear()
  current=null
  models.traverse(node=>{
   node.geometry?.dispose()
   for(const material of [node.material].flat())material?.dispose()
  })
  models.clear()
 }
 function update({project,wire}){
  const next=normalizeEnvironment(project.environment)
  const changed=Object.keys({...current,...next}).filter(key=>current?.[key]!==next[key])
  if(!current||changed.some(key=>!key.endsWith('Color')&&key!=='doorAngle')){
   dispose()
   models.add(createEnvironment(next,palette))
   if(next.filmSet&&typeof createImageBitmap==='function'){
    const token=serial
    pending=true
    previewScans(models,()=>serial===token).catch(e=>console.warn(e.message)).finally(()=>{
     if(serial===token){pending=false;studio.invalidate();draw()}
    })
   }
  }else{
   for(const key of changed){
    if(key==='doorAngle'){
     models.traverse(door=>{
      if(door.name==='Door'){
      door.rotation.y=-next.doorAngle*Math.PI/180
      door.userData.openingDegrees=next.doorAngle
      }
     })
    }else{
     const color=new Color(next[key])
     for(const apply of palette.get(key)??[])apply(color)
    }
   }
  }
  current=next
  models.traverse(node=>{
   if(node.isMesh)for(const mat of [node.material].flat()){
    if(mat.wireframe!==wire){mat.wireframe=wire;mat.needsUpdate=true}
   }
  })
  studio.invalidate()
  draw()
 }
 return {models,update,dispose,loaded:()=>!!current&&!pending,prepare(){},animate:()=>false,expandMotionBounds(){}}
}
