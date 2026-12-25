import {bodyChoices} from './bodyOptions.js'

// Export a single saved A-pose. A walk has already combined the hair into
// a skinned mesh and no longer carries the editable ribbon layout.
export function portraitSource(project){
 if(project?.source!=='import'||(project.mode&&project.mode!=='character'))return
 const options=project.files?.filter(f=>f.enabled&&f.kind==='Body'&&f.type==='glb'&&
  f.generatedBy==='local'&&f.bodySettings?.detail==='portrait'&&Object.hasOwn(bodyChoices.hair,f.bodySettings.hair)&&
  !f.rigSource&&!f.walkCycle&&!f.videoMotion&&!f.cleanup)
 return options?.find(f=>f.key===project.active)??options?.[0]
}
