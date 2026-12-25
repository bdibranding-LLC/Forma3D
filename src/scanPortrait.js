import {validCameras} from './sceneCameras.js'

// Keep the catalog and opening view independent of the 3D renderer.
export const scanPeople=Object.freeze({Juniper:'HSR0015-Body-023',Slate:'HSR0042-Body-018'})

export function isScanPortrait(scene){
 const first=scene.director?.shots?.[0]
 if(!first||!validCameras(scene.cameraViews)||
    !scene.cameraViews.some(camera=>camera.id===first.cameraId&&camera.name==='Portrait'))return false
 // Import may rename duplicate projects. The source GLB name survives copying.
 return scene.instances.some(item=>item.enabled&&item.project.files?.some(file=>
  file.enabled&&file.kind==='Body'&&Object.values(scanPeople).some(id=>file.name===id+'.glb')))
}
