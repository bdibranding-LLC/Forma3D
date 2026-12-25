"""Blender background check. Pass an upright fitted GLB after --."""
from collections import Counter
import json
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'worker'))
from cinematic_cage import write_cage
from cinematic_rig import FaceCoordinates, FaceRig, CONTROLS


def check(path, skin, rest, targets):
    rig = FaceCoordinates(rest)
    stats = write_cage(path, rig, skin, rest, targets)
    raw = path.read_bytes()
    tag, version, length, json_size, chunk = struct.unpack_from('<4sIII4s', raw)
    assert (tag,version,length,chunk) == (b'glTF',2,len(raw),b'JSON')
    assert length == stats['bytes']
    doc = json.loads(raw[20:20+json_size])
    model, = doc['meshes']
    part, = model['primitives']
    info = model['extras']
    assert info['targetNames'] == list(targets)
    assert len(part['targets']) == 12
    assert info['schema'] == 'Forma3D.FaceCage.1'

    def read(index):
        item = doc['accessors'][index]
        view = doc['bufferViews'][item['bufferView']]
        dtype = {5123:'<u2',5126:'<f4'}[item['componentType']]
        a = np.frombuffer(raw, dtype=dtype, count=view['byteLength']//np.dtype(dtype).itemsize,
                          offset=28+json_size+view['byteOffset'])
        return a if item['type']=='SCALAR' else a.reshape(item['count'],3)

    p = read(part['attributes']['POSITION'])
    triangles = read(part['indices']).reshape(-1,3)
    split = 'Lip lining' in rest
    assert p.shape==((974 if split else 953),3) and triangles.shape==(1726,3)
    if split:
        top = info['loops']['mouth upper contact']
        bottom = info['loops']['mouth lower contact']
        assert top[0]==bottom[0] and top[-1]==bottom[-1]
        assert set(top[1:-1]).isdisjoint(bottom)
        assert np.all(p[top[1:-1],1]>p[bottom[1:-1],1])
    else:
        assert 'mouth contact' in info['loops']
    a,b,c = p[triangles].transpose(1,0,2)
    assert (np.cross(b-a,c-a)[:,2]>0).all()
    edges = Counter(tuple(sorted((f[k-1],f[k]))) for f in triangles for k in range(3))
    assert max(edges.values())==2 and len(set(triangles.ravel()))==len(p)
    assert all(len(ids)==len(set(ids)) for ids in info['loops'].values())
    fit = info['binding']
    source = read(fit['source'])
    vertices = read(fit['vertices']).astype(int)
    weights = read(fit['weights'])
    assert weights.min()>=0 and np.allclose(weights.sum(1),1.)
    assert np.sum(np.all(weights>0,axis=1)) > len(p)//2

    def verify(points, coords):
        for i,name in enumerate(fit['sources']):
            mask = source == i
            expected = np.sum(coords[name][vertices[mask]]*weights[mask,:,None],axis=1)
            assert np.allclose(points[mask],expected,atol=2.e-7,rtol=0), name

    verify(p,rest)
    for name,item in zip(info['targetNames'],part['targets']):
        delta = read(item['POSITION'])
        assert np.isfinite(delta).all() and abs(delta).max()>1.e-4, name
        verify(p+delta,targets[name])
        if split and name=='jawOpen':
            gap = delta[top[len(top)//2],1]-delta[bottom[len(bottom)//2],1]
            assert gap>0.01*np.ptp(p[:,1])
    print(stats)
    return triangles,info['loops']


source = Path(sys.argv[sys.argv.index('--')+1]).resolve()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source), import_pack_images=True, merge_vertices=False)
face = FaceRig(list(bpy.context.scene.objects)).fit
rest = face.sample({})
skin = max(face.skin, key=lambda s:len(rest[s]))
targets = {key+('Neg' if sign<0 else ''):face.sample({key:sign}) for key in CONTROLS
           for sign in ((1,-1) if key.startswith('gaze') else (1,))}
with TemporaryDirectory() as directory:
    path = Path(directory)/'FaceCage.glb'
    tri,loops = check(path,skin,rest,targets)
    # A second fit with different cheek geometry, origin and model scale
    # must preserve both triangle order and every anatomical landmark ID.
    def variant(coords):
        result = {k:v*1.21+[.14,-.09,.11] for k,v in coords.items()}
        result[skin][:,2] += .01*np.sin(14*result[skin][:,0])
        return result

    new_tri,new_loops = check(Path(directory)/'Second.glb',skin,variant(rest),
                              {k:variant(v) for k,v in targets.items()})
    assert np.array_equal(tri,new_tri) and loops == new_loops
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path), merge_vertices=False)
    mesh, = [obj.data for obj in bpy.context.scene.objects if obj.type=='MESH']
    assert len(mesh.vertices)==(974 if face.split else 953) and len(mesh.polygons)==1726
    assert [key.name for key in mesh.shape_keys.key_blocks][1:]==list(targets)
    print('Face cage topology, correspondence and Blender reload passed.')
