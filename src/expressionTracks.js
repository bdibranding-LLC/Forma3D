import {NumberKeyframeTrack} from 'three'
import {lipAperture} from './mouthMotion.js'
import {speechKey} from './speechSync.js'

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

export function expressionTracks(root,faces,times,json,bound){
 if(!faces?.some(Boolean))return []
 const available=new Map()
 for(const face of faces)if(face)for(const k of Object.keys(face))available.set(normalize(k),k)
 // A saved Forma GLB can itself be imported as the next source rig.
 // Only supply the automatic lining control on a Forma mouth.
 const automatic=!!root.getObjectByName('OralInterior')
 if(automatic&&available.has('jawopen'))available.set('lipaperture','lipAperture')
 const tracks=[]
 function add(id,names,weights,count){
  if(!Array.isArray(names)||names.length!==count||!count||count>1024)return
  const mapping=Array.from(names,name=>typeof name==='string'?channels(name,available):[])
  // Rigs with both ARKit controls and vowel presets should articulate once.
  if(mapping.some(keys=>keys.includes('jawOpen'))){
   for(let i=0;i<count;i++)if(mapping[i][0]?.startsWith('viseme_'))mapping[i]=[]
  }
  if(!mapping.some(m=>m.length))return
  if(bound)for(const [key] of mapping)if(key&&key!=='lipAperture'){
   bound.add(key.startsWith('tongue')?'tongue':speechKey.test(key)?'lips':'face')
  }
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
