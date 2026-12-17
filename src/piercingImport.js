import * as THREE from 'three'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const bytesLimit=10*1024**2, vertexLimit=40000*3
const tooLarge='Choose a piercing mesh with up to 40,000 triangles.'

// No external resources or textures. Both the Node bridge and WebGL build
// a single normalized piece from the same static, front-facing geometry.
async function loadGLB(data){
  const loader=new GLTFLoader(new THREE.LoadingManager().setURLModifier(()=>{
    throw Error('Embed the piercing in a single GLB file.')
  }))
  loader.register(parser=>({
    name:'FormaPiercing',
    beforeRoot(){
      const json=parser.json
      if(json.buffers?.length!==1||json.buffers[0].uri||json.skins?.length)
        throw Error('Use a static GLB with embedded geometry.')
      json.animations=[]
      for(const {primitives} of json.meshes){
        for(const part of primitives){
          if(part.extensions?.KHR_draco_mesh_compression||part.targets?.length)
            throw Error('Export an uncompressed piercing without shape keys.')
          delete part.material
          const count=json.accessors[part.indices??part.attributes.POSITION].count
          if(count>vertexLimit)throw Error(tooLarge)
        }
      }
    }
  }))
  return (await loader.parseAsync(data,'')).scene
}

export async function parsePiercingMesh(data,ext){
  if(data.byteLength>bytesLimit)throw Error('Choose a piercing mesh up to 10 MB.')
  if(!['glb','obj'].includes(ext))throw Error('Choose a GLB or OBJ piercing.')
  const root=ext==='glb'?await loadGLB(data):new OBJLoader().parse(new TextDecoder().decode(data))
  const meshes=[]
  let count=0
  root.updateMatrixWorld(true)
  root.traverseVisible(node=>{
    if(!node.isMesh)return
    const geo=node.geometry
    count+=(geo.index||geo.attributes.position).count
    meshes.push(node)
  })
  if(!count||count%3)throw Error('Choose a piercing with a triangle surface.')
  if(count>vertexLimit)throw Error(tooLarge)
  const vertices=new Float32Array(3*count), normals=new Float32Array(3*count)
  const v=new THREE.Vector3()
  let at=0
  for(const node of meshes){
    if(node.isInstancedMesh||node.isSkinnedMesh)throw Error('Apply instances and armatures before importing.')
    const geo=node.geometry
    if(!geo.attributes.normal)geo.computeVertexNormals()
    const {position,normal}=geo.attributes
    const transform=new THREE.Matrix3().getNormalMatrix(node.matrixWorld)
    const reverse=node.matrixWorld.determinant()<0
    for(let i=0;i<(geo.index||position).count;i++){
      const j=reverse?i+2-2*(i%3):i
      const id=geo.index?geo.index.getX(j):j
      v.fromBufferAttribute(position,id).applyMatrix4(node.matrixWorld).toArray(vertices,at)
      v.fromBufferAttribute(normal,id).applyNormalMatrix(transform).toArray(normals,at)
      at+=3
    }
    geo.dispose()
    for(const material of [node.material].flat())material?.dispose()
  }
  if(!vertices.every(Number.isFinite)||!normals.every(Number.isFinite))throw Error('The piercing has invalid vertices.')
  const geo=new THREE.BufferGeometry()
  geo.setAttribute('position',new THREE.BufferAttribute(vertices,3))
  geo.setAttribute('normal',new THREE.BufferAttribute(normals,3))
  geo.computeBoundingBox()
  const box=geo.boundingBox, center=box.getCenter(v)
  const scale=1/Math.max(...box.getSize(new THREE.Vector3()).toArray())
  if(!Number.isFinite(scale))throw Error('The piercing must have a measurable size.')
  geo.translate(-center.x,-center.y,-box.min.z)
  geo.scale(scale,scale,scale)
  return geo
}

export async function validatePiercingUpload(file){
  if(file.size>bytesLimit)throw Error('Choose a piercing mesh up to 10 MB.')
  const mesh=await parsePiercingMesh(await file.arrayBuffer(),file.name.split('.').pop().toLowerCase())
  mesh.dispose()
}

export function mountImportedPiece(group,recipe,geometry){
  const material=new THREE.MeshStandardMaterial({color:recipe.metal,metalness:.82,
    roughness:recipe.roughness, side:THREE.DoubleSide})
  const size=recipe.size*.001
  const geo=geometry.clone().scale(size,size,size)
  for(const mount of group.children){
    const mesh=new THREE.Mesh(geo,material)
    mesh.name='Custom piercing'
    mesh.castShadow=mesh.receiveShadow=true
    mount.add(mesh)
  }
  return group
}
