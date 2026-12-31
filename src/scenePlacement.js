import {Box3, MathUtils, Matrix3, Matrix4, Plane, Raycaster, Vector2, Vector3} from 'three'
import {indexMesh} from './hitIndex.js'
import {objectDistance} from './objectPreview.js'
import {snapValue,translateSceneItems} from './sceneModel.js'

const {clamp, degToRad, radToDeg} = MathUtils
const floor = new Plane(new Vector3(0,1,0), 0)
const bounded = n => clamp(n, -10000, 10000)
const rounded = n => Number(n.toFixed(7))

export function place(root, placement) {
  root.position.fromArray(placement.position)
  root.rotation.set(...placement.rotation.map(degToRad), 'XYZ')
  root.scale.setScalar(placement.scale)
}

// Preview from the saved positions on every move. An invalid drag or
// cancellation restores all of them without accumulating rounding error.
export function previewSceneMove(scene,ids,entries,target,step){
  const patch=translateSceneItems(scene,ids,target,step)
  for(const item of patch?.instances??scene.instances){
    if(ids.includes(item.id))entries.get(item.id)?.root.position.fromArray(item.position)
  }
  return patch
}

// TransformControls also offers individual axis handles for scale. Preserve
// one scale factor regardless of which handle the user picks.
export function constrainTransform(root, axis, previous) {
  const scale = root.scale[axis?.[0]?.toLowerCase() ?? 'x']
  if (![scale,...root.position,...root.rotation.toArray().slice(0,3)].every(Number.isFinite)) {
    place(root, previous)
    return
  }
  root.position.clampScalar(-10000, 10000)
  root.scale.setScalar(clamp(scale, .00001, 10000))
}

export function readPlacement(root) {
  return {
    position: root.position.toArray().map(rounded),
    rotation: root.rotation.toArray().slice(0,3).map(n => rounded(bounded(radToDeg(n)))),
    scale: rounded(root.scale.x),
  }
}

function visibleMeshes(root, visit) {
  // A SkinnedMesh updates its inverse bind transform in updateMatrixWorld.
  // Calling only updateWorldMatrix would apply the placement twice at load.
  root.parent?.updateWorldMatrix(true,false)
  root.updateMatrixWorld(true)
  root.traverseVisible(mesh => {
    if (!mesh.isMesh || ![mesh.material].flat().some(m => m?.visible)) return
    const owner = mesh.isSkinnedMesh || mesh.isInstancedMesh ? mesh : mesh.geometry
    if (!owner.boundingBox) owner.computeBoundingBox()
    if (!owner.boundingBox.isEmpty()) visit(mesh, owner.boundingBox.clone().applyMatrix4(mesh.matrixWorld))
  })
}

export function visibleBounds(root) {
  const result = new Box3()
  visibleMeshes(root, (_, box) => result.union(box))
  return result
}

// Outlines, picking and surface previews all use the same visible mesh set.
// Keep it separate from lighting bounds, which include hidden geometry.
export function placementBounds(root) {
  let cached
  function read() {
    if (cached) return cached
    const bounds = new Box3(), meshes = []
    let skinned = false
    visibleMeshes(root, (mesh, box) => {
      bounds.union(box)
      meshes.push({mesh, box})
      if (mesh.isSkinnedMesh) skinned = true
    })
    return cached = {bounds, meshes, skinned}
  }
  return {
    read,
    invalidate() { cached = null }
  }
}

function rayCandidates(ray, entry, visit) {
  function test(mesh, box) {
    // A moving limb can extend beyond the original skin bounds.
    if (mesh.isSkinnedMesh || ray.ray.intersectsBox(box)) visit(mesh, box)
  }
  if (!entry.bounds) return visibleMeshes(entry.root, test)
  const {bounds, meshes, skinned} = entry.bounds.read()
  if (!skinned && (bounds.isEmpty() || !ray.ray.intersectsBox(bounds))) return
  for (const {mesh,box} of meshes) test(mesh, box)
}

// Rotated boxes can extend beyond the mesh. Scan real vertices once on an
// explicit placement action, using decoded bounds for GPU-generated strands.
function vertexBounds(root, onlyBottom) {
  const vertex = new Vector3(), instance = new Matrix4()
  const bounds = new Box3()
  visibleMeshes(root, (mesh, box) => {
    if (onlyBottom && box.min.y >= bounds.min.y && !mesh.isSkinnedMesh) return
    const {attributes, index, groups} = mesh.geometry
    if (attributes.strandArc) {
      bounds.union(box)
      return
    }
    const count = index?.count ?? attributes.position.count
    const ranges = Array.isArray(mesh.material) ? groups.filter(g => mesh.material[g.materialIndex]?.visible)
      : [{start:0, count}]
    for (let i=0; i<(mesh.isInstancedMesh ? mesh.count : 1); ++i) {
      if (mesh.isInstancedMesh) {
        mesh.getMatrixAt(i, instance)
        instance.premultiply(mesh.matrixWorld)
      } else instance.copy(mesh.matrixWorld)
      for (const range of ranges) {
        const end = Math.min(count, range.start + range.count)
        for (let j=range.start; j<end; ++j) {
          mesh.getVertexPosition(index ? index.getX(j) : j, vertex)
          vertex.applyMatrix4(instance)
          if (onlyBottom) bounds.min.y = Math.min(bounds.min.y, vertex.y)
          else bounds.expandByPoint(vertex)
        }
      }
    }
  })
  return bounds
}

export const geometryBounds = root => vertexBounds(root, false)
export const bottomY = root => vertexBounds(root, true).min.y

function validPosition(point) {
  return point.toArray().every(n=>Number.isFinite(n)&&Math.abs(n)<=10000) ? point.toArray().map(rounded) : null
}

// Scene instance roots share the world coordinate system. Align just one
// axis, preserving the other two coordinates as well as scale and rotation.
export function alignedPosition(root, reference, axis, edge) {
  if (!['x','y','z'].includes(axis) || !['min','center','max'].includes(edge)) return null
  const bounds = geometryBounds(root), target = geometryBounds(reference)
  if (bounds.isEmpty() || target.isEmpty()) return null
  const anchor = box => edge==='center' ? box.getCenter(new Vector3())[axis] : box[edge][axis]
  const point = root.position.clone()
  point[axis] += anchor(target) - anchor(bounds)
  return validPosition(point)
}

// Only accept an upward-facing visible surface of another object. Keep the
// selected item upright, placing the centre of its footprint on the hit.
export function surfacePoint(ray, entries, selected) {
  const targets = []
  for (const [id,entry] of entries) {
    const {item} = entry
    if (id===selected || item.project.mode!=='object' || item.enabled===false) continue
    rayCandidates(ray, entry, mesh => {
      if (!mesh.geometry.attributes.strandArc) targets.push(mesh)
    })
  }
  const hit = ray.intersectObjects(targets,false).find(({object,face}) =>
    face && (!Array.isArray(object.material) || object.material[face.materialIndex]?.visible))
  if (!hit) return null
  const {object,instanceId,face,point} = hit
  const world = new Matrix4()
  if (instanceId != null) object.getMatrixAt(instanceId,world)
  world.premultiply(object.matrixWorld)
  const normal = face.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(world))
  return normal.y>=.7 && normal.dot(ray.ray.direction)<0 ? point : null
}

export function surfacePosition(root, bounds, hit) {
  if (!hit || bounds.isEmpty()) return null
  const base = bounds.getCenter(new Vector3())
  base.y = bounds.min.y
  return validPosition(root.position.clone().add(hit).sub(base))
}

export function frameScene(camera, controls, bounds, view) {
  if (bounds.isEmpty()) bounds = new Box3(new Vector3(-2,0,-2), new Vector3(2,2,2))
  const yaw = degToRad(({Fit:23, Overview:34, 'Three-quarter':37, Profile:90, Back:180})[view] || 0)
  const tilt = view === 'Top' ? 1e6 : view === 'Overview' ? .76 : view === 'Fit' || view === 'Three-quarter' ? .38 : 0
  const direction = new Vector3(Math.sin(yaw), tilt, Math.cos(yaw)).normalize()
  const distance = objectDistance(bounds.getSize(new Vector3()), direction, camera.aspect, Math.tan(degToRad(camera.fov/2)))
  bounds.getCenter(controls.target)
  positionCamera(camera, controls, direction, distance)
}

// Use the rigid upper dental arch as a reference. Hair, raised hands and a
// moving tongue can change mesh bounds substantially between speech frames.
export function frameFace(camera, controls, root) {
  root.updateMatrixWorld(true)
  const mouth = root.getObjectByName('OralInterior')
  if (!mouth?.isSkinnedMesh || !mouth.geometry.attributes.position) return false
  const box = new Box3().setFromBufferAttribute(mouth.geometry.attributes.position)
  const unit = (box.max.x-box.min.x)/56
  if (!(unit>0)) return false
  const point = (y,z) => {
    const p = box.getCenter(new Vector3())
    p.y += y*unit
    p.z += z*unit
    // Vertex zero belongs to a rigid upper incisor on the generated rig.
    return mouth.applyBoneTransform(0,p).applyMatrix4(mouth.matrixWorld)
  }
  controls.target.copy(point(56,-36))
  const forward = point(56,64).sub(controls.target)
  const scale = forward.length()/100
  const distance = scale*(60 + Math.max(182,124/camera.aspect)/Math.tan(degToRad(camera.fov/2)))
  if (!(distance>0)) return false
  positionCamera(camera,controls,forward.normalize(),distance)
  return true
}

// Follow an animated scan without locking the orbit controls. The head
// anchor follows nods while the body view stays steady through each step.
export function frameScan(camera,controls,root,close,fov=camera.fov){
 const face=root.getObjectByName('Eyelids')
 const head=face?.skeleton?.bones.find(b=>b.name==='Head')
 if(!face?.isSkinnedMesh||!head)return
 const point=()=>{
  if(close)return head.localToWorld(new Vector3(0,.053,.051))
  const origin=face.getWorldPosition(new Vector3())
  return origin.lerp(head.getWorldPosition(new Vector3()),.55)
 }
 const anchor=point()
 const scale=face.getWorldScale(new Vector3()).y
 const direction=new Vector3(.14,close?.009:.045,1).transformDirection(face.matrixWorld)
 const extent=close?Math.max(.268,.2/camera.aspect):Math.max(1.12,.46/camera.aspect)
 controls.target.copy(anchor)
 positionCamera(camera,controls,direction,scale*(.085+extent/Math.tan(degToRad(fov/2))))
 return {anchor,point}
}

function positionCamera(camera, controls, direction, distance) {
  camera.position.copy(controls.target).addScaledVector(direction, distance)
  camera.near = distance * .0002
  camera.far = distance * 100
  controls.minDistance = distance * .003
  controls.maxDistance = distance * 40
  camera.updateProjectionMatrix()
  controls.update()
}

export function pointerRay(camera, rect, x, y) {
  const ray = new Raycaster()
  camera.updateMatrixWorld()
  ray.setFromCamera(new Vector2(2*(x-rect.left)/rect.width-1, 1-2*(y-rect.top)/rect.height), camera)
  return ray
}

export function floorPoint(ray) {
  if (Math.abs(ray.direction.y) < 1e-7) return null
  const point = ray.intersectPlane(floor, new Vector3())
  return point && Math.max(Math.abs(point.x), Math.abs(point.z)) <= 10000 ? [rounded(point.x),0,rounded(point.z)] : null
}

// Only floors and terrain receive placements. A canopy or ceiling above the
// pointer should never trap a character on top of the environment.
export function groundHit(ray, entries) {
  const targets=[]
  for(const entry of entries.values()){
    if(entry.item.project.mode!=='environment')continue
    rayCandidates(ray,entry,mesh=>{
      if(!mesh.userData.ground)return
      indexMesh(mesh,500)
      targets.push(mesh)
    })
  }
  const all=ray.firstHitOnly
  ray.firstHitOnly=true
  const hit=ray.intersectObjects(targets,false)[0]?.point
  ray.firstHitOnly=all
  return hit
}
const down=new Raycaster(new Vector3(),new Vector3(0,-1,0))
export function groundHeight([x,,z],entries){
  down.ray.origin.set(x,10001,z)
  return rounded(groundHit(down,entries)?.y??0)
}

export function dropPosition(ray, entries, flat, step) {
  const point = (!flat && groundHit(ray,entries)?.toArray()) || floorPoint(ray.ray)
  if (!point || !step) return point
  point[0] = snapValue(point[0],step)
  point[2] = snapValue(point[2],step)
  if (!flat) point[1] = groundHeight(point,entries)
  return point
}

export function pickInstance(ray, entries) {
  let selected = null, distance = Infinity
  const hit = new Vector3()
  for (const [id, entry] of entries) {
    rayCandidates(ray, entry, (mesh, box) => {
      // Dense strand positions are decoded in the vertex shader.
      const near = mesh.geometry.attributes.strandArc ?
        ray.ray.intersectBox(box, hit)?.distanceTo(ray.ray.origin) :
        ray.intersectObject(mesh, false).find(({face}) => !Array.isArray(mesh.material) || mesh.material[face.materialIndex]?.visible)?.distance
      if (near < distance) {
        selected = id
        distance = near
      }
    })
  }
  return selected
}
