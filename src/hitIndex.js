import {MeshBVH,acceleratedRaycast} from 'three-mesh-bvh'

// Testing every triangle costs 21 ms per brush move at 500,000 triangles, and
// ground contact under three walking actors cost 1.8 ms of each frame.
// The index leaves the geometry's own index untouched for saving. Use it with
// a Raycaster whose firstHitOnly is true.
export function indexMesh(node,least=20000){
 const g=node.geometry
 if(!node.isMesh||node.isSkinnedMesh||node.isInstancedMesh||node.isBatchedMesh||g.boundsTree||g.morphAttributes.position||
  (g.index?.count??g.attributes.position?.count??0)<least*3)return
 g.boundsTree=new MeshBVH(g,{indirect:true})
 node.raycast=acceleratedRaycast
}
export function indexHits(root,least){
 root.traverse(node=>indexMesh(node,least))
}
