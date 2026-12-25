import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {cameraRatio,cameraRecord,validCameras,cameraBox,recallCamera} from '../src/sceneCameras.js'
import {sceneProject} from '../src/sceneModel.js'
import {portableContent} from '../src/portableProject.js'
import {snapshotCamera} from '../src/studioLighting.js'
import {renderSettings,defaultLighting} from '../src/renderSettings.js'

function frame(width=1280,height=720,fov=47){
 const camera=new PerspectiveCamera(fov,width/height)
 const target=new Vector3(2,3,-4)
 camera.position.set(1,2,4)
 camera.lookAt(target)
 return snapshotCamera(camera,target,width,height)
}
test('a saved camera restores aim, projection and render composition on a different viewport',()=>{
 const original=frame()
 const view=cameraRecord({...original,playback:{playing:true}},'  Close-up  ')
 assert.equal(view.name,'Close-up')
 assert.equal(cameraRatio(view),'16:9')
 assert.deepEqual(cameraBox(view,768,900),{width:768,height:432,aspect:16/9})
 assert.deepEqual(cameraBox(view,2000,900),{width:1600,height:900,aspect:16/9})
 const camera=new PerspectiveCamera(35,1)
 const orbit={target:new Vector3(),update(){camera.lookAt(this.target)}}
 recallCamera(view,camera,orbit)
 assert.equal(camera.aspect,16/9)
 const snapshot=snapshotCamera(camera,orbit.target,view.width,view.height)
 assert.deepEqual(snapshot,original)
 assert.deepEqual(renderSettings(snapshot,defaultLighting,'final'),renderSettings(original,defaultLighting,'final'))
})
test('portable scenes retain clean named views and validate malformed inputs',()=>{
 const wide=cameraRecord({...frame(),playback:{supported:true}},'Wide')
 const portrait=cameraRecord(frame(800,1200,25),'Detail')
 const scene={...sceneProject('Cameras'),cameraViews:[{...wide,private:'omit'},portrait]}
 assert.deepEqual(portableContent(scene).project.cameraViews,[wide,portrait])
 assert.equal('playback' in wide,false)
 assert.equal(cameraRatio(portrait),'2:3')
 assert.equal(validCameras([wide,wide]),false)
 for(const patch of [{width:0},{height:-2},{name:''},{id:null},{fov:160},{target:wide.position},
  {position:[-Infinity,1,2]},{quaternion:[0,0,0,0]}]){
  assert.throws(()=>portableContent({...scene,cameraViews:[{...wide,...patch}]}),/scene cameras/)
 }
})