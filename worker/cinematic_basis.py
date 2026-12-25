"""Repair only the corner bases lost in Blender's conversion of tiny geometry."""
import numpy as np
from io_scene_fbx import parse_fbx, encode_bin

def ensure_valid_basis(path, seed):
    tree,ver=parse_fbx.parse(str(path))
    def child(node,name):
        return next(el for el in node.elems if el.id==name.encode())
    objects=child(tree,"Objects")
    geom=child(objects,"Geometry")
    # Blender emits a mesh-only BindPose for shape keys and a complete
    # second pose for skinning. Supply the missing parents on the first
    # record as well. Keep both object IDs and the rig's original transforms.
    poses=[e for e in objects.elems if e.id==b'Pose' and e.props[-1]==b'BindPose']
    if len(poses)==2:
        short,full=sorted(poses,key=lambda p:child(p,'NbPoseNodes').props[0])
        if child(short,'NbPoseNodes').props[0]==1 and child(full,'NbPoseNodes').props[0]==3:
            assert child(short,'PoseNode')==child(full,'PoseNode')
            short.elems[:]=full.elems
    layer=child(geom,"LayerElementNormal")
    normals=child(layer,"Normals")
    indices=child(layer,"NormalsIndex")
    tangent=child(child(geom,"LayerElementTangent"),"Tangents")
    binormal=child(child(geom,"LayerElementBinormal"),"Binormals")
    n=np.asarray(normals.props[0]).reshape(-1,3)[np.asarray(indices.props[0])].copy()
    t=np.asarray(tangent.props[0]).reshape(-1,3).copy()
    b=np.asarray(binormal.props[0]).reshape(-1,3).copy()
    assert n.shape == t.shape == b.shape == seed.shape
    def norm(x):
        return np.linalg.norm(x,axis=1)
    def unit(x):
        return x/norm(x)[:,None]
    def dot(a,b):
        return np.sum(a*b,axis=1)
    nn=norm(n)<1e-4
    bad=nn|(norm(t)<1e-4)|(norm(b)<1e-4)
    agreement=np.median(dot(n[~bad],seed[~bad]))
    print("REFERENCE_ALIGNMENT",agreement,flush=True)
    assert agreement>.98 and np.all(norm(seed[nn])>.01)
    n[nn]=unit(seed[nn].astype("f8"))
    x=n[bad]
    # Project the existing tangent first, then a stable least parallel axis.
    y=t[bad]-x*dot(t[bad],x)[:,None]
    fail=norm(y)<1e-4
    axis=np.eye(3)[np.argmin(np.abs(x[fail]),axis=1)]
    y[fail]=np.cross(axis,x[fail])
    t[bad]=unit(y)
    b[bad]=unit(np.cross(x,t[bad]))
    assert all(np.min(norm(v))>.99 for v in (n,t,b))
    assert not bad.any() or np.max(abs(dot(t[bad],n[bad])))<1e-4
    values={id(normals):n.ravel(), id(indices):np.arange(len(n),dtype=np.int32),
            id(tangent):t.ravel(),id(binormal):b.ravel()}
    kinds=dict(zip("BCZYILFDRSilfdbc",["bool","char","int8","int16","int32","int64",
          "float32","float64","bytes","string","int32_array","int64_array","float32_array",
          "float64_array","bool_array","byte_array"]))
    def convert(el):
        dst=encode_bin.FBXElem(el.id)
        for kind,v in zip(el.props_type,el.props):
            getattr(dst,"add_"+kinds[chr(kind)])(values.get(id(el),v))
        dst.elems.extend(convert(c) for c in el.elems)
        return dst
    with encode_bin.FBXElem.enable_multithreading_cm():
        out=convert(tree)
    encode_bin.write(str(path),out,ver)
    checked,_=parse_fbx.parse(str(path))
    newgeom=child(child(checked,"Objects"),"Geometry")
    for key in ("Vertices","PolygonVertexIndex","LayerElementColor","LayerElementMaterial"):
        assert child(geom,key) == child(newgeom,key)
    for key in ("Normal","Tangent","Binormal"):
        layer=child(newgeom,"LayerElement"+key)
        values=np.asarray(child(layer,key+"s").props[0]).reshape(-1,3)
        assert len(values)==len(seed) and norm(values).min()>.99
    stats={"correctedCorners":int(bad.sum()),"restoredNormals":int(nn.sum()),"sourceDot":float(agreement)}
    print("BASIS_OK",stats,flush=True)
    return stats
