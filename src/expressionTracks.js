import {NumberKeyframeTrack} from 'three'
import {lipAperture} from './mouthMotion.js'
import {speechKey,syncPerformance} from './speechSync.js'
import {lidArc} from './scanPerformance.js'
import {roundSeal} from './scanLips.js'

// Shape keys are often prefixed (e.g. "Face.eyeBlink_L") or use underscores.
// Match named channels only. Never assume a fixed order for an imported face.
function normalize(name){
 return name.replace(/[._ -]([lr])$/i,(_,s)=>s.toLowerCase()==='l'?'Left':'Right').replace(/^.*[.:|]/,'')
  .toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^(arkit|blendshape|face)(?=[a-z])/,'')
}
const aliases=new Map([
 ['mouthopen','jawopen'],['smile','mouthsmile'],['frown','mouthfrown'],['blink','eyeblink'],
 ['browup','browinnerup'],['pucker','mouthpucker']
])
function channels(name,available){
 const key=normalize(name)
 const viseme=key.match(/^v(aa|pp|ss|sil|o|u|e)$/)
 if(viseme&&available.has('viseme'+viseme[1]))return [available.get('viseme'+viseme[1])]
 const side=key.match(/(left|right)$/)?.[0]??''
 const base=key.slice(0,key.length-side.length)
 const target=(aliases.get(base)??base)+side
 if(available.has(target))return [available.get(target)]
 const pair=[available.get(target+'left'),available.get(target+'right')].filter(Boolean)
 return pair.length===2?pair:[]
}

// Use the face tracker's categories plus the controls produced by speech
// sync. The same matcher handles aliases, paired shapes and visemes for
// preflight and export. No video, tracking models or mesh data are needed.
export function expressionSupport(root,json){
 const paired=['browDown','browOuterUp','cheekSquint','eyeBlink','eyeLookDown','eyeLookIn','eyeLookOut','eyeLookUp',
  'eyeSquint','eyeWide','jaw','mouth','mouthDimple','mouthFrown','mouthLowerDown','mouthPress','mouthSmile',
  'mouthStretch','mouthUpperUp','noseSneer']
 const names=['browInnerUp','cheekPuff','jawForward','jawOpen','mouthClose','mouthFunnel','mouthPucker',
  'mouthRollLower','mouthRollUpper','mouthShrugLower','mouthShrugUpper',...paired.flatMap(k=>[k+'Left',k+'Right'])]
 const face=Object.fromEntries(names.map(k=>[k,0]))
 const samples=syncPerformance([{face}],null,{face:true,lipSync:true,tongue:true})
 const bound=new Set()
 expressionTracks(root,samples,null,json,bound)
 return bound
}

export function expressionTracks(root,faces,times,json,bound){
 if(!faces?.some(Boolean))return []
 const available=new Map()
 for(const face of faces)if(face)for(const k of Object.keys(face))available.set(normalize(k),k)
 // A saved Forma GLB can itself be imported as the next source rig.
 // Only supply the automatic lining control on a Forma mouth.
 const automatic=!!root.getObjectByName('OralInterior')
 if(automatic&&['jawopen','mouthupperupleft','mouthupperupright','mouthlowerdownleft','mouthlowerdownright']
  .some(name=>available.has(name)))available.set('lipaperture','lipAperture')
 const tracks=[]
 function add(id,names,weights,count){
  if(!Array.isArray(names)||names.length!==count||!count||count>1024)return
  const mapping=Array.from(names,name=>typeof name==='string'?channels(name,available):[])
  const round=names.indexOf('roundSeal')
  const corrections=[]
  for(const side of ['Left','Right']){
   const blink=names.indexOf('eyeBlink'+side),arc=names.indexOf('lidArc'+side)
   if(arc>=0&&mapping[blink]?.length&&!mapping[arc].length)corrections.push({blink,arc})
  }
  // Rigs with both ARKit controls and vowel presets should articulate once.
  if(mapping.some(keys=>keys.includes('jawOpen'))){
   for(let i=0;i<count;i++)if(mapping[i][0]?.startsWith('viseme_'))mapping[i]=[]
  }
  if(!mapping.some(m=>m.length))return
  if(bound)for(const [key] of mapping)if(key&&key!=='lipAperture'){
   bound.add(key.startsWith('tongue')?'tongue':speechKey.test(key)?'lips':'face')
  }
  if(!times)return // Inspect bindings without allocating animation tracks.
  // glTF stores all the weights for a node interleaved, including untracked
  // shape keys. Preserve those at the character's authored default values.
  const values=new Float32Array(times.length*count)
  for(let i=0;i<times.length;i++){
   const face=faces[Math.min(i,faces.length-1)]
   for(let j=0;j<count;j++){
    const keys=mapping[j]
    let v=weights?.[j]??0
    if(keys.length&&face){
     const score=automatic&&keys[0]==='lipAperture'?lipAperture(face):
      keys.reduce((a,k)=>a+(face[k]??0),0)/keys.length
     v=Math.max(0,Math.min(1,score))
    }
    values[i*count+j]=v
   }
   for(const {blink,arc} of corrections)values[i*count+arc]=lidArc(values[i*count+blink])
   if(face&&round>=0&&!mapping[round].length)values[i*count+round]=roundSeal(face)
  }
  tracks.push(new NumberKeyframeTrack(id+'.morphTargetInfluences',times,values))
 }
 root.traverse(node=>{
  if(json){
   const index=node.userData.index,part=json.nodes[index]
   if(part?.mesh==null)return
   const mesh=json.meshes[part.mesh]
   const names=mesh?.extras?.targetNames??part.extras?.targetNames
   const count=mesh?.primitives?.[0]?.targets?.length
   if(count&&mesh.primitives.every(p=>p.targets?.length===count))
    add(index,names,part.weights??mesh.weights,count)
  }else if(node.isMesh&&node.morphTargetDictionary){
   const names=[]
   for(const [name,index] of Object.entries(node.morphTargetDictionary))names[index]=name
   add(node.uuid,names,node.morphTargetInfluences,node.morphTargetInfluences.length)
  }
 })
 return tracks
}
