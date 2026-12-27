// Each slider and the server use the same bounds and neutral export settings.
// [minimum, maximum, step, default]
export const cinematicControls={
 spacing:[48,80,.1,62.3],roughnessOffset:[-.12,.12,.01,0],scatterStrength:[0,1.5,.01,1],
 fuzz:[0,2,.01,1],stubble:[0,2,.01,.25],brows:[0,2,.01,1],clump:[0,1,.01,.43]
}
export const cinematicDefaults=Object.fromEntries(Object.entries(cinematicControls).map(([k,v])=>[k,v[3]]))

export function cinematicSource(project){
 if(project?.source!=='import'||(project.mode&&project.mode!=='character')||!Array.isArray(project.files))return
 const heads=project.files.filter(f=>f?.stage===1&&f.enabled===true&&['glb','obj'].includes(f.type))
 if(heads.length!==1)return
 const [file]=heads
 if(file.type==='glb'&&['Meshy','Tripo','Other head','3D model'].includes(file.kind)&&
  !file.rigSource&&!file.walkCycle&&!file.videoMotion&&!file.bodySettings)return file
}

export const cinematicErrors={
 source:['Show one saved GLB in Head sculpt.'],
 size:['Choose a local GLB up to 128 MB.'],
 settings:['Check the cinematic head settings.'],
 changed:['The workspace changed. Save and reopen Export.'],
 static:['Use a neutral, upright GLB with one scene, embedded textures and no rig or animation.'],
 eyes:['Fit both eyes first. Use “Replace eyes and lashes” in head cleanup and save the fitted copy.'],
 material:['Use one textured skin material with a base color map. The scalp can share that material.'],
 blender:['Select Blender 5.2 in Settings.'],
 busy:['Another cinematic head is being exported. Try again when it finishes.'],
 failed:['Could not build the head. Check the fitted eyes, applied transforms, Blender 5.2 and free disk space.']
}
