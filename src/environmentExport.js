import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {createEnvironment} from './environmentGeometry.js'

export async function environmentGLB(settings){
 const group=createEnvironment(settings)
 try{
  const bytes=await new GLTFExporter().parseAsync(group,{binary:true})
  return new Uint8Array(bytes)
 }finally{
  group.traverse(node=>{
   node.geometry?.dispose()
   for(const material of [node.material].flat())material?.dispose()
  })
 }
}
