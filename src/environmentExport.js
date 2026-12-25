import {Group} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {createEnvironment} from './environmentGeometry.js'

// Named groups also work in importers that discard glTF extras. Preserve
// wall-local transforms, especially the hinge and its two child meshes.
function groupSurfaces(root){
 const groups=new Map()
 for(const child of [...root.children]){
  const role=child.userData.role
  if(!role)continue
  if(!groups.has(role)){
   const group=new Group()
   group.name=role
   group.userData.role=role
   groups.set(role,group)
   root.add(group)
  }
  groups.get(role).add(child)
 }
 const glass=root.getObjectByName('Window glass')
 if(glass)glass.name='Window'
}

export async function environmentGLB(settings){
 const group=createEnvironment(settings)
 try{
  groupSurfaces(group)
  const bytes=await new GLTFExporter().parseAsync(group,{binary:true,trs:true})
  if(settings.filmSet)return (await import('./environmentScans.js')).scanGLB(bytes)
  return new Uint8Array(bytes)
 }finally{
  group.traverse(node=>{
   node.geometry?.dispose()
   for(const material of [node.material].flat())material?.dispose()
  })
 }
}
