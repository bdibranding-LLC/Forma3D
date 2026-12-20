import {LoadingManager} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {rigBody} from './bodyRig.js'
import {walkClip} from './bodyWalk.js'

export async function walkingBody(bytes,settings){
 // Rig the saved geometry. A change to the body generator must not silently
 // change the face, proportions or clothing of a previously saved model.
 const manager=new LoadingManager()
 manager.setURLModifier(()=>{throw Error('Use a self-contained local Forma3D body.')})
 const {scene}=await new GLTFLoader(manager).parseAsync(bytes,'')
 const {root,bones}=rigBody(scene,settings)
 const clip=walkClip(bones,settings.height)
 return new GLTFExporter().parseAsync(root,{binary:true,animations:[clip]})
}
