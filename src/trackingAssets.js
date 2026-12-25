// Vite rewrites this module when only some (or none) of the models verify.
import pose from './pose_landmarker_lite.task?url'
import face from './face_landmarker.task?url'
import hand from './hand_landmarker.task?url'
export default {pose,face,hand}
export const bundledReport={enabled:true,missing:[],invalid:[]}
