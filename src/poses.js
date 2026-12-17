// Static editing poses are independent of exported motion clips.
export const poseOptions=[['a','A-pose'],['t','T-pose'],['relaxed','Relaxed']]
export const validPose=value=>poseOptions.some(([id])=>id===value)
export const displayPose=project=>project?.source==='brandon'?(validPose(project.pose)?project.pose:'a'):null
export function bodyFile(pose,relaxedLips=false,matched=false){
 if(!validPose(pose))throw Error('Unknown studio pose.')
 return '/studio/'+(matched?'photo-lips/':relaxedLips?'relaxed-lips/':'')+'brandon'+(pose==='a'?'':'-'+pose)+'.glb'
}
