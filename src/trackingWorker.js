// Vite substitutes a null factory when the optional models are unavailable.
// Keeping the worker entry here lets a portable build omit the SDK and models.
export function createTrackingWorker(){
 return new Worker(new URL('./poseTracker.js',import.meta.url),{type:'module'})
}
