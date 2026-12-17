export const lightPresets={studio:'Studio',daylight:'Daylight',dramatic:'Dramatic'}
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
export function renderSettings(frame,lighting,quality){
 if(!frame)throw Error('Wait for the model to finish loading.')
 const {position,quaternion,target,fov}=frame
 return {...lighting,quality,...outputSize(frame,quality),camera:{position,quaternion,target,fov}}
}
