import {prepareLighting} from './studioLighting.js'
import {displayPose} from './poses.js'

export function createJewelryPreview({canvas,models,studio,disposeModel},field,build,updateBody){
 const worn=new Map()
 function remove(id){
  const {group}=worn.get(id)
  group.removeFromParent()
  disposeModel(group)
  worn.delete(id)
  studio.invalidate()
 }
 return {
  sync(state,body){
   const pieces=body?.group?state[field]:[]
   if(body?.group)updateBody?.(body.group,pieces)
   for(const id of worn.keys())if(!pieces.some(piece=>piece.id===id))remove(id)
   for(const piece of pieces){
    const pose=displayPose(state.project)
    const key=JSON.stringify([piece,pose,state.wire])
    if(worn.get(piece.id)?.key===key)continue
    if(worn.has(piece.id))remove(piece.id)
    const group=build(piece,pose)
    group.matrixAutoUpdate=false
    prepareLighting(group,false,studio.uniforms)
    for(const mesh of group.children)mesh.material.wireframe=!!state.wire
    models.add(group)
    group.updateMatrixWorld(true)
    worn.set(piece.id,{key,group})
    studio.invalidate()
   }
   canvas.dataset[field]=pieces.length?'ready':'none'
  },
  dispose(){for(const id of worn.keys())remove(id)}
 }
}
