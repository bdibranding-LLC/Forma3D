// Only same-origin media URLs are sent to the worker. The configured
// filesystem path stays out of model requests and saved takes.
export const folderModels=Object.freeze({
 pose:'/studio/tracking/pose_landmarker_lite.task',
 face:'/studio/tracking/face_landmarker.task',
 hand:'/studio/tracking/hand_landmarker.task'
})

export function createTrackingWorker(){
 return new Worker(new URL('./poseTracker.js',import.meta.url),{type:'module'})
}
