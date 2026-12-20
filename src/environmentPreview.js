import {Group} from 'three'
import {createEnvironment} from './environmentGeometry.js'

export function environmentAssembly(studio,draw){
 const models=new Group()
 let current
 function dispose(){
  models.traverse(node=>{
   node.geometry?.dispose()
   for(const material of [node.material].flat())material?.dispose()
  })
  models.clear()
 }
 function update({project,wire}){
  if(current!==project.environment){
   dispose()
   current=project.environment
   models.add(createEnvironment(current))
  }
  models.traverse(node=>{
   if(node.isMesh)for(const mat of [node.material].flat()){
    if(mat.wireframe!==wire){mat.wireframe=wire;mat.needsUpdate=true}
   }
  })
  studio.invalidate()
  draw()
 }
 return {models,update,dispose,loaded:()=>!!current,prepare(){},animate:()=>false,expandMotionBounds(){}}
}
