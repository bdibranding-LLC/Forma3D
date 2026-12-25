// Workspace media persists on disk. Render jobs live only in one server
// process and are cleared whenever that server switches workspaces.
export let activeScope
export let hasGlbMetadata=false
let jobSession

export function bindWorkspace(health){
 activeScope=health.scope
 hasGlbMetadata=!!(activeScope&&health.glbMetadata)
 jobSession=health.jobSession
}
export const renderKey=id=>'forma-image-'+jobSession+'-'+id
export function assetURL(key){
 const file=/^[a-f0-9-]{36}\.(jpg|jpeg|png|webp|mp4|webm|obj|glb)$/.test(key)?key:'missing'
 return '/api/assets/'+file+(activeScope?'?scope='+encodeURIComponent(activeScope):'')
}
