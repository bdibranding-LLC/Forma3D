import * as THREE from 'three'
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js'
import {fitStandaloneShirt,fitHoodFold} from './standaloneShirt.js'
import {liftSleeve} from './wristPreview.js'

// Each upload is bound once. Orbiting, changing the pose and editing offsets
// then reuse the fitted geometry without another trip to Blender.
function calculate(positions,slot,signal) {
  signal.throwIfAborted()
  const worker=new Worker(new URL('./garmentWorker.js',import.meta.url),{type:'module'})
  return new Promise((resolve,reject)=>{
    const cancel=()=>reject(signal.reason)
    signal.addEventListener('abort',cancel,{once:true})
    worker.onmessage=({data})=>{
      signal.removeEventListener('abort',cancel)
      if (data.error) reject(Error(data.error))
      else resolve(data)
    }
    worker.onerror=()=>reject(Error('Unable to fit the clothing. Try manual placement.'))
    worker.postMessage({positions,slot},[positions.buffer])
  }).finally(()=>worker.terminate())
}

const bindings=new WeakMap()
const poseNames={t:'Forma_T',relaxed:'Forma_Relaxed',rest:'Forma_Rest'}

function hasPoseSet(node) {
  const names=node.morphTargetDictionary
  return !!names && Object.keys(names).length===3 &&
    Object.values(poseNames).every(name=>Object.hasOwn(names,name))
}

// glTF POSITION morphs are offsets in mesh space. Transform the sum once,
// including the node's translation only once, and leave the source untouched.
function authoredFit(pieces,size) {
  const fit={a:new Float32Array(size)}
  for(const pose of Object.keys(poseNames))fit[pose]=new Float32Array(size)
  const base=new THREE.Vector3(), v=new THREE.Vector3()
  for(const {node,source,block:{pos,matrix,start}} of pieces) {
    const deltas=source.morphAttributes.position
    const targets=Object.entries(poseNames).map(([pose,name])=>[pose,deltas?.[node.morphTargetDictionary[name]]])
    if (!source.morphTargetsRelative || deltas?.length!==3 || pos.itemSize!==3 || !pos.count ||
        targets.some(([,attr])=>!attr || attr===pos || attr.itemSize!==3 || attr.count!==pos.count))
      throw Error('Invalid Forma garment pose geometry.')
    for(let i=0;i<pos.count;i++) {
      const index=start+3*i
      base.fromBufferAttribute(pos,i)
      v.copy(base).applyMatrix4(matrix).toArray(fit.a,index)
      for(const [pose,attr] of targets)
        v.fromBufferAttribute(attr,i).add(base).applyMatrix4(matrix).toArray(fit[pose],index)
    }
  }
  if (Object.values(fit).some(a=>!a.every(Number.isFinite)))
    throw Error('Invalid Forma garment pose coordinates.')
  return fit
}

export async function bindGarment(group,slot,signal) {
  signal.throwIfAborted()
  const original=group.children[0], pieces=[], blocks=[], meshes=[]
  let size=0
  original.updateMatrixWorld(true)
  original.traverse(node=>{if(node.isMesh)meshes.push(node)})
  // Treat all primitives as one garment. A partial set uses normal fitting.
  const authored=meshes.length>0 && meshes.every(hasPoseSet)
  for(const node of meshes) {
    // OBJLoader expands every face. Restore shared, smooth vertices when
    // attributes match, keeping separate UVs and authored hard edges.
    const geometry=!authored && !node.geometry.index && !node.isSkinnedMesh
      ? mergeVertices(node.geometry,1e-7) : node.geometry
    const pos=geometry.attributes.position
    if (node.isInstancedMesh || !pos) throw Error('Flatten mesh instances or turn off Fit to body.')
    // Two primitives may share their base positions but have different deltas.
    let block=!authored && blocks.find(b=>b.pos===pos && b.matrix.equals(node.matrixWorld))
    if (!block) {
      block={pos,matrix:node.matrixWorld.clone(),start:size}
      blocks.push(block)
      size+=pos.count*3
    }
    pieces.push({node,block,source:geometry})
  }
  let fit
  if (authored) fit=authoredFit(pieces,size)
  else {
    const positions=new Float32Array(size)
    const v=new THREE.Vector3()
    for (const {pos,matrix,start} of blocks) for(let i=0;i<pos.count;i++)
      v.fromBufferAttribute(pos,i).applyMatrix4(matrix).toArray(positions,start+3*i)
    fit=await calculate(positions,slot,signal)
  }
  signal.throwIfAborted()
  original.visible=false
  // Retain the actual uploaded faces, UVs, textures, material groups and
  // colours. A fitted item follows Brandon instead of its imported skeleton.
  for(const piece of pieces) {
    const {node,block,source}=piece
    const g=piece.geometry=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(block.pos.count*3),3))
    for(const [key,attr] of Object.entries(source.attributes))
      if (!['position','normal','tangent','skinIndex','skinWeight'].includes(key))g.setAttribute(key,attr)
    if (block.matrix.determinant()<0) {
      const index=source.index
      const ids=Array.from({length:index?.count??block.pos.count},(_,i)=>index?index.getX(i):i)
      for(let i=0;i<ids.length;i+=3)[ids[i],ids[i+1]]=[ids[i+1],ids[i]]
      g.setIndex(ids)
    } else g.setIndex(source.index)
    for(const part of source.groups)g.addGroup(part.start,part.count,part.materialIndex)
    const mesh=new THREE.Mesh(g,node.material)
    mesh.name=node.name
    group.add(mesh)
  }
  const pairedShirt=authored && slot==='top' && pieces.some(p=>p.node.name==='Jacket_Fleece')
    ? pieces.find(p=>p.node.name==='shirt01_Shirt_M_0') : null
  // Brandon's refitted Top has extra clearance under the open zip. Give
  // its shirt the same room around the skin and waistband in both modes.
  const easedPair=pairedShirt?.block.pos.count===23013 &&
    pieces.some(p=>p.node.name==='Jacket_Fleece' && p.block.pos.count===42712)
  if (easedPair) {
    const hood=pieces.find(p=>p.node.name==='Jacket_Hood')?.block
    const seams=pieces.find(p=>p.node.name==='Jacket_Seams')?.block
    if (hood && seams) for(const points of Object.values(fit)) {
      const slice=b=>points.subarray(b.start,b.start+b.pos.count*3)
      fitHoodFold(slice(hood),slice(seams))
    }
  }
  bindings.set(group,{pieces,fit,slot,pairedShirt,easedPair})
  return group
}

export function displayGarment(group,pose,offset,hiddenLayers,push={left:0,right:0}) {
  const binding=bindings.get(group)
  if (!binding) return
  const eased=Boolean(binding.pairedShirt && (binding.easedPair || hiddenLayers?.includes('jacket')))
  const lift=binding.easedPair ? push.left+','+push.right : ''
  if (binding.pose!==pose || binding.eased!==eased || binding.lift!==lift) {
    for(const piece of binding.pieces) {
      const sleeve=binding.easedPair && ['Jacket_Fleece','Jacket_Seams','Jacket_Rib'].includes(piece.node.name)
      if (binding.pose===pose && piece!==binding.pairedShirt && !(sleeve&&binding.lift!==lift)) continue
      const {geometry:g,block}=piece
      const attr=g.attributes.position
      attr.array.set(binding.fit[pose].subarray(block.start,block.start+attr.array.length))
      if (eased && piece===binding.pairedShirt) fitStandaloneShirt(attr.array)
      if (sleeve) liftSleeve(attr.array,pose,push,piece.node.name)
      attr.needsUpdate=true
      g.computeVertexNormals()
      g.computeBoundingBox()
      g.computeBoundingSphere()
    }
    binding.pose=pose
    binding.lift=lift
    binding.eased=eased
  }
  // Apply the user transform around the chest or waistband, not the floor.
  const pivot=binding.slot==='top'?new THREE.Vector3(0,1.25,.015):new THREE.Vector3(0,.995,.02)
  group.rotation.set(...offset.rotation.map(THREE.MathUtils.degToRad),'XYZ')
  group.scale.setScalar(offset.scale)
  group.position.fromArray(offset.position).add(pivot)
  group.position.sub(pivot.applyQuaternion(group.quaternion).multiplyScalar(offset.scale))
}
