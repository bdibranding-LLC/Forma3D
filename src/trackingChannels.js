// The same allowlist is used when bundling, serving a folder and starting
// a worker. Never pass an unverified model to a landmarker.
export const modelDigests=Object.freeze({
 'pose_landmarker_lite.task':'59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
 'face_landmarker.task':'64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
 'hand_landmarker.task':'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
})
export const trackerFiles=Object.freeze({
 pose:'pose_landmarker_lite.task',face:'face_landmarker.task',hand:'hand_landmarker.task'
})

export function availableModels(report,urls){
 return Object.fromEntries(Object.entries(trackerFiles).filter(([key,name])=>
  urls?.[key]&&report?.enabled&&!report.missing.includes(name)&&!report.invalid.includes(name)
 ).map(([key])=>[key,urls[key]]))
}

export function trackerSupport(rig,models){
 if(!rig)return null
 const support={...rig}
 if(!models?.pose)support.body=false
 if(!models?.hand)support.fingers=false
 if(!models?.face)support.face=support.lipSync=support.tongue=support.useAudio=false
 return support
}

export async function verifiedModel(key,bytes){
 const hash=await crypto.subtle.digest('SHA-256',bytes)
 const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
 if(hex!==modelDigests[trackerFiles[key]])throw Error('Unverified tracking model.')
 return new Uint8Array(bytes)
}
