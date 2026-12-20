// Vite provides null in place of this module for model-free builds.
import pose from './pose_landmarker_lite.task?url'
import face from './face_landmarker.task?url'
import hand from './hand_landmarker.task?url'
export default {pose,face,hand}
