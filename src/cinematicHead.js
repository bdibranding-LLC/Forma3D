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
 source:['Show one saved GLB in Head sculpt.','Muestra un solo GLB guardado en Esculpido facial.'],
 size:['Choose a local GLB up to 128 MB.','Elige un GLB local de hasta 128 MB.'],
 settings:['Check the cinematic head settings.','Revisa los ajustes de la cabeza cinematográfica.'],
 changed:['The workspace changed. Save and reopen Export.','El espacio de trabajo cambió. Guarda y vuelve a abrir Exportar.'],
 static:['Use a neutral, upright GLB with one scene, embedded textures and no rig or animation.',
  'Usa un GLB en posición vertical y expresión neutra, con una escena, texturas integradas y sin rig ni animación.'],
 eyes:['Fit both eyes first. Use “Replace eyes and lashes” in head cleanup and save the fitted copy.',
  'Ajusta ambos ojos primero. Usa «Reemplazar ojos y pestañas» en la limpieza de cabeza y guarda la copia ajustada.'],
 material:['Use one textured skin material with a base color map. The scalp can share that material.',
  'Usa un material de piel con un mapa de color base. El cuero cabelludo puede compartir ese material.'],
 blender:['Select Blender 5.2 in Settings.','Elige Blender 5.2 en Ajustes.'],
 busy:['Another cinematic head is being exported. Try again when it finishes.',
  'Ya se está exportando otra cabeza cinematográfica. Inténtalo cuando termine.'],
 failed:['Could not build the head. Check the fitted eyes, applied transforms, Blender 5.2 and free disk space.',
  'No se pudo preparar la cabeza. Revisa los ojos ajustados, las transformaciones aplicadas, Blender 5.2 y el espacio libre.']
}
