import {Box3,Vector3} from 'three'

export function measureAsset(root){
 const materials=new Set(),textures=new Set(),bones=new Set()
 let triangles=0,meshes=0,noNormals=0,longest=0,textureSize=null
 root.updateMatrixWorld(true)
 root.traverseVisible(node=>{
  if(!node.isMesh)return
  meshes++
  const g=node.geometry
  if(!g.attributes.normal)noNormals++
  triangles+=Math.floor((g.index?.count??g.attributes.position.count)/3)*(node.isInstancedMesh?node.count:1)
  for(const bone of node.skeleton?.bones??[])bones.add(bone)
  for(const mat of [node.material].flat()){
   materials.add(mat)
   for(const texture of Object.values(mat))if(texture?.isTexture){
    textures.add(texture)
    const {width,height}=texture.image??{}
    if(Math.max(width,height)>longest){
     longest=Math.max(width,height)
     textureSize=[width,height]
    }
   }
  }
 })
 const bounds=new Box3().setFromObject(root,true)
 const size=bounds.getSize(new Vector3()),center=bounds.getCenter(new Vector3())
 if(!triangles||bounds.isEmpty()||!Number.isFinite(size.length())||size.length()===0)
  throw Error('No measurable triangles in this model.')
 return {triangles,meshes,materials:materials.size,textures:textures.size,longest,textureSize,bones:bones.size,
  noNormals,clips:root.animations.length,size,center,bounds}
}

// Evaluate the exported geometry in metres. The import targets are advisory,
// and scale on a prop is applied after import, before generating LODs.
export function inspectLevels(stats,kind,profile={},scale=1){
 const {main,lod1,lod2,collision}=stats
 const target=kind==='prop'?profile.prop:kind==='environment'?null:profile.character
 const problems=[]
 const tolerance=Math.max(.0001,main.size.y*.005)
 if(target?.triangles&&main.triangles>target.triangles)problems.push('triangles')
 if(target?.height&&Math.abs(main.size.y-target.height*(kind==='prop'?scale:1))>tolerance)problems.push('height')
 if(target?.ground&&Math.abs(main.bounds.min.y)>tolerance)problems.push('floor')
 if(profile.texture&&main.longest>profile.texture)problems.push('texture')
 if(main.noNormals)problems.push('normals')
 if(['walk','take'].includes(kind)&&(!main.clips||!main.bones))problems.push('rig')
 if(kind==='prop'&&profile.collision&&!collision)problems.push('collision')
 if(kind==='prop'&&profile.lods&&(!lod1||!lod2))problems.push('lods')
 const aligned=level=>['min','max'].every(end=>['x','y','z'].every(axis=>
  Math.abs(level.bounds[end][axis]-main.bounds[end][axis])<=Math.max(.0001,main.size[axis]*.005)))
 if([lod1,lod2].some(level=>level&&!aligned(level)))problems.push('alignment')
 if(lod1&&lod1.triangles>=main.triangles||lod2&&lod2.triangles>=(lod1??main).triangles)problems.push('reduction')
 if(collision&&!aligned(collision))problems.push('box')
 return problems
}
