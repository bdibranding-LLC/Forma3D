import {cameraCuts,directorFPS} from './director.js'
import {scenePlayback} from './sceneBuild.js'
import {cameraRecord} from './sceneCameras.js'
import {packageLimit} from './portableProject.js'

export const cyclesHeader='F3DFILM\n'
export const hdrLimit=64*1024**2
export const movieMetadataLimit=48*1024**2
export const qualitySamples={draft:8,standard:48,final:128}
export const movieEdges=[320,640,1280,1920,3840]
export const defaultMovie={quality:'draft',edge:640,shutter:180,first:0,last:null}
export function movieFrames(project){
 const a=project.atmosphere
 const standalone=a?.enabled&&(a.animate||a.weather!=='clear'||a.lights?.some(l=>l.moving))?a.seconds:0
 const duration=Math.max(scenePlayback(project).duration,cameraCuts(project).at(-1)?.endSeconds??0)||standalone
 return Math.max(1,Math.ceil(duration*directorFPS(project)-1e-8))
}
export function movieCamera(project){
 const id=project.director?.shots?.[0]?.cameraId??project.cameraCuts?.[0]?.cameraId
 return id?project.cameraViews?.find(view=>view.id===id):project.cameraViews?.[0]
}
export function movieSettings(options,camera,frames){
 if(!camera||!cameraRecord(camera,camera.name,camera.id))throw Error('Save a camera view first.')
 const {quality,edge,shutter,first,last:end}=options??{}
 const last=end===null?frames-1:end
 if(!movieEdges.includes(edge)||typeof quality!=='string'||!Object.hasOwn(qualitySamples,quality)||
    !Number.isInteger(shutter)||shutter<0||shutter>360)
  throw Error('Check Cycles quality, resolution and shutter angle.')
 if(![frames,first,last].every(Number.isSafeInteger)||frames>216000||first<0||last<first||last>=frames)
  throw Error('Choose a valid first and last frame within the timeline.')
 const scale=edge/Math.max(camera.width,camera.height)
 const width=Math.round(camera.width*scale),height=Math.round(camera.height*scale)
 return {edge,width,height,quality,samples:qualitySamples[quality],first,last,shutter}
}

// The local renderer accepts only a JSON scene description and length-delimited
// GLBs. No Python, filenames to execute, or compressed ZIP input goes to Blender.
export function movieUpload(manifest,models,options){
 const render=movieSettings(options,movieCamera(manifest),manifest.baked?.frames)
 const hdr=options.hdr
 if(hdr&&(!(hdr instanceof Blob)||!hdr.size||hdr.size>hdrLimit))throw Error('Choose a Radiance .hdr up to 64 MiB.')
 const metadata=new TextEncoder().encode(JSON.stringify({manifest,render,hdrBytes:hdr?.size??0}))
 if(metadata.byteLength>movieMetadataLimit)throw Error('The Cycles animation data exceeds 48 MiB. Shorten the scene or lower its frame rate.')
 const prefix=new Uint8Array(12)
 prefix.set(new TextEncoder().encode(cyclesHeader))
 new DataView(prefix.buffer).setUint32(8,metadata.length,true)
 const blob=new Blob([prefix,metadata,...models,...(hdr?[hdr]:[])],{type:'application/vnd.forma3d.cycles'})
 if(blob.size>packageLimit)throw Error('The Cycles package exceeds 256 MiB. Hide some items or use the Blender scene ZIP.')
 return {blob,manifest,render}
}
