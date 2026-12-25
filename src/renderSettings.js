export const lightPresets={studio:'Studio',daylight:'Daylight',dramatic:'Dramatic',photo:'Photo'}
export const renderSizes={preview:960,final:2400}
export const defaultLighting=Object.freeze({preset:'studio',exposure:0})
export function validLighting(value){
 return typeof value?.preset==='string'&&Object.hasOwn(lightPresets,value.preset)&&
  Number.isFinite(value.exposure)&&Math.abs(value.exposure)<=2
}
export function lightingFor(p){return validLighting(p.lighting)?p.lighting:defaultLighting}
export function outputSize(frame,quality){
 const size=renderSizes[quality],scale=size/Math.max(frame.width,frame.height)
 return {width:Math.round(frame.width*scale),height:Math.round(frame.height*scale)}
}
// A 1.1 s Forma walk, 3.3 s Brandon walk and 6 s spin all repeat after 66 s.
export const mixedLoopDuration=66
export const validSceneTime=seconds=>Number.isFinite(seconds)&&seconds>=0&&seconds<=mixedLoopDuration
export function renderSettings(frame,lighting,quality,currentFrame=false){
 if(!frame)throw Error('Wait for the model to finish loading.')
 const {position,quaternion,target,fov,playback}=frame
 const spec={...lighting,quality,...outputSize(frame,quality),camera:{position,quaternion,target,fov}}
 if(currentFrame){
  if(!playback?.supported||playback.playing||!validSceneTime(playback.seconds))
   throw Error('Pause the scene on a supported frame before rendering.')
  spec.sceneTime=playback.seconds
 }
 return spec
}
