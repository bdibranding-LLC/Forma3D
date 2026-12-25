// Only same-origin media URLs are sent to the worker. The configured
// filesystem path stays out of model requests and saved takes.
import {trackerFiles} from './trackingChannels.js'
export const folderModels=Object.freeze(Object.fromEntries(
 Object.entries(trackerFiles).map(([key,file])=>[key,'/studio/tracking/'+file])
))

export function createTrackingWorker(){
 return new Worker(new URL('./poseTracker.js',import.meta.url),{type:'module'})
}
